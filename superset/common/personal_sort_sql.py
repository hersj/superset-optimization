# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.
"""Compile only validated original columns and bound category values."""

from datetime import date, datetime, timedelta
from typing import Any

import numpy as np
import pandas as pd
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from superset.common.personal_sort import column_label
from superset.exceptions import QueryObjectValidationError

POSTGRES_TUPLE_UNNEST_THRESHOLD = 32
_INT32_MAX = 2**31 - 1


class _PgArrayLiteralType(sa.types.TypeDecorator):
    """Render PostgreSQL ARRAY[...] literals without per-element bindparam bloat."""

    impl = postgresql.ARRAY(sa.Text())
    cache_ok = True

    def __init__(self, element_type: Any) -> None:
        super().__init__()
        self.element_type = element_type
        self.impl = postgresql.ARRAY(element_type)

    def literal_processor(self, dialect: Any) -> Any:
        processor = self.element_type.literal_processor(dialect)
        if processor is None:
            return None

        def render(values: list[Any]) -> str:
            return "ARRAY[" + ", ".join(processor(value) for value in values) + "]"

        return render


def _pg_array_element_type(col_type: Any, values: list[Any]) -> Any | None:
    if all(type(value) is str for value in values) and isinstance(
        col_type, (sa.String, sa.types.NullType)
    ):
        return sa.Text()
    if all(type(value) is bool for value in values) and isinstance(
        col_type, (sa.Boolean, sa.types.NullType)
    ):
        return sa.Boolean()
    if all(type(value) is int for value in values) and isinstance(
        col_type, (sa.Integer, sa.types.NullType)
    ):
        return (
            sa.BigInteger()
            if any(abs(value) > _INT32_MAX for value in values)
            else sa.Integer()
        )
    if isinstance(col_type, _CohortTemporalType):
        if isinstance(col_type.sqltype, sa.DateTime) and all(
            isinstance(value, datetime) for value in values
        ):
            return col_type
        if (
            isinstance(col_type.sqltype, sa.Date)
            and not isinstance(col_type.sqltype, sa.DateTime)
            and all(type(value) is date for value in values)
        ):
            return col_type
    return None


def _tuple_in_predicate(
    cols: list[Any], rows: list[tuple[Any, ...]], *, engine: str
) -> Any:
    # Large multi-column tuple IN lists expand into N-way OR / BitmapOr in
    # PostgreSQL and collapse row estimates to ~1, triggering Nested Loop joins.
    if (
        engine == "postgresql"
        and len(cols) > 1
        and len(rows) >= POSTGRES_TUPLE_UNNEST_THRESHOLD
    ):
        arrays = []
        for index, col in enumerate(cols):
            col_values = [row[index] for row in rows]
            element_type = _pg_array_element_type(col.type, col_values)
            if element_type is None:
                return sa.tuple_(*cols).in_(rows)
            arrays.append(sa.literal(col_values, _PgArrayLiteralType(element_type)))
        col_names = [f"c{index}" for index in range(len(cols))]
        unnest_src = (
            sa.func.unnest(*arrays)
            .table_valued(*col_names)
            .render_derived(name="_cohort")
        )
        return sa.tuple_(*cols).in_(
            sa.select([unnest_src.c[name] for name in col_names])
        )
    return sa.tuple_(*cols).in_(rows)


def _nullable_row_predicates(
    cols: list[Any], nullable: list[list[Any]], *, engine: str
) -> list[Any]:
    if engine == "postgresql" and len(nullable) >= POSTGRES_TUPLE_UNNEST_THRESHOLD:
        by_mask: dict[tuple[bool, ...], list[list[Any]]] = {}
        for row in nullable:
            by_mask.setdefault(tuple(value is None for value in row), []).append(row)
        grouped = []
        for mask, group in by_mask.items():
            null_clauses = [
                col.is_(None)
                for col, is_null in zip(cols, mask, strict=True)
                if is_null
            ]
            non_null_cols = [
                col for col, is_null in zip(cols, mask, strict=True) if not is_null
            ]
            if not non_null_cols:
                grouped.append(sa.and_(*null_clauses))
                continue
            non_null_rows = [
                tuple(
                    val for val, is_null in zip(row, mask, strict=True) if not is_null
                )
                for row in group
            ]
            value_clause = (
                non_null_cols[0].in_([row[0] for row in non_null_rows])
                if len(non_null_cols) == 1
                else _tuple_in_predicate(non_null_cols, non_null_rows, engine=engine)
            )
            grouped.append(sa.and_(*null_clauses, value_clause))
        return grouped
    return [
        sa.and_(
            *(
                col.is_(None) if value is None else col == value
                for col, value in zip(cols, row, strict=True)
            )
        )
        for row in nullable
    ]


class _CohortTemporalType(sa.types.TypeDecorator):
    """Preserve native driver binds, filling SQLAlchemy 1.4's literal-only gap."""

    impl = sa.DateTime
    cache_ok = True

    def __init__(self, sqltype: Any, sqlite_bucket: bool = False) -> None:
        super().__init__()
        self.sqlite_bucket = sqlite_bucket
        self.sqltype = sqltype
        self.impl = sqltype

    def coerce_compared_value(self, op: Any, value: Any) -> Any:
        if isinstance(value, date):
            return self
        return self.impl.coerce_compared_value(op, value)

    def literal_processor(self, dialect: Any) -> Any:
        processor = self.impl.literal_processor(dialect)
        if processor is not None:
            if self.sqlite_bucket and dialect.name == "sqlite":
                # Chart SQL uses literal_binds. SQLite's DATETIME grain expression
                # returns seconds text even when its declared source type is DATE.
                return lambda value: f"DATETIME({processor(value)})"
            return processor
        quote = sa.String().literal_processor(dialect)
        sqltype = self.impl.compile(dialect=dialect)

        def render(value: Any) -> str:
            text = (
                value.isoformat(" ")
                if isinstance(value, datetime)
                else value.isoformat()
            )
            return f"CAST({quote(text)} AS {sqltype})"

        return render


def _native_cohort_value(value: Any, sqltype: Any) -> Any:
    if isinstance(value, np.datetime64):
        value = pd.Timestamp(value)
    elif isinstance(value, np.generic):
        value = value.item()
    if isinstance(value, pd.Timestamp):
        value = value.to_pydatetime(warn=False)
    if (
        isinstance(sqltype, sa.Date)
        and not isinstance(sqltype, sa.DateTime)
        and isinstance(value, datetime)
    ):
        # A DATE is a business calendar date, not its UTC-converted instant.
        return value.date()
    return value


def _cohort_column_type(sqltype: Any, values: list[Any]) -> Any:
    if not isinstance(sqltype, sa.types.NullType):
        return sqltype
    for value in values:
        value = _native_cohort_value(value, sqltype)
        if isinstance(value, datetime):
            return sa.DateTime(timezone=value.utcoffset() is not None)
        if isinstance(value, date):
            return sa.Date()
    return sqltype


def _cohort_category_predicate(
    cols: list[Any], rows: list[tuple[Any, ...]], *, engine: str
) -> Any:
    ordinary = [row for row in rows if all(val is not None for val in row)]
    nullable = [list(row) for row in rows if any(val is None for val in row)]
    predicates = []
    if ordinary:
        predicates.append(
            cols[0].in_([row[0] for row in ordinary])
            if len(cols) == 1
            else _tuple_in_predicate(cols, ordinary, engine=engine)
        )
    predicates.extend(_nullable_row_predicates(cols, nullable, engine=engine))
    if not predicates:
        return sa.false()
    return predicates[0] if len(predicates) == 1 else sa.or_(*predicates)


def _date_bucket_cohort(
    cols: list[Any], columns: list[Any], values: list[list[Any]]
) -> Any:
    # Raw DATE ranges retain PostgreSQL statistics; tuple IN on DATE_TRUNC can
    # misestimate thousands of rows as a handful and repeatedly run joined views.
    units = {
        "P1D": "day",
        "P1W": "week",
        "P1M": "month",
        "P3M": "quarter",
        "P1Y": "year",
    }
    if len(cols) < 2 or not values:
        return None
    from superset.db_engine_specs.base import TimestampExpression

    for axis, original in enumerate(columns):
        if not isinstance(original, dict) or original.get("columnType") != "BASE_AXIS":
            continue
        grain = original.get("timeGrain")
        if grain not in units:
            continue
        others = [i for i in range(len(cols)) if i != axis]
        bucket = cols[axis]
        if isinstance(bucket, sa.sql.elements.Label):
            bucket = bucket.element
        if not (
            isinstance(bucket, TimestampExpression)
            and bucket.name.lower() == f"date_trunc('{units[grain]}', {{col}})"
            and isinstance(bucket.col.type, sa.Date)
            and not isinstance(bucket.col.type, sa.DateTime)
            and all(
                type(row[axis]) is date
                and row[axis].year < 9999
                and (grain not in {"P1M", "P3M", "P1Y"} or row[axis].day == 1)
                and (grain != "P3M" or row[axis].month in {1, 4, 7, 10})
                and (grain != "P1Y" or row[axis].month == 1)
                and (grain != "P1W" or row[axis].weekday() == 0)
                and all(row[i] is None or isinstance(row[i], str) for i in others)
                for row in values
            )
        ):
            continue
        by_bucket: dict[date, list[tuple[str | None, ...]]] = {}
        for row in values:
            by_bucket.setdefault(row[axis], []).append(tuple(row[i] for i in others))
        day = sa.type_coerce(bucket.col, _CohortTemporalType(sa.Date()))
        other_cols = [cols[i] for i in others]
        ranges = []
        for start, categories in by_bucket.items():
            if grain in {"P1D", "P1W"}:
                following = start + timedelta(days=1 if grain == "P1D" else 7)
            else:
                month = start.month - 1 + {"P1M": 1, "P3M": 3, "P1Y": 12}[grain]
                following = date(start.year + month // 12, month % 12 + 1, 1)
            category = _cohort_category_predicate(
                other_cols, categories, engine="postgresql"
            )
            ranges.append(sa.and_(day >= start, day < following, category))
        return sa.or_(*ranges)
    return None


def apply_sort_predicate(
    query: Any, sort: dict[str, Any], expressions: dict[str, Any], *, engine: str = ""
) -> Any:
    columns = sort.get("cohort_columns")
    if columns is None:
        return query
    try:
        cols = [expressions[column_label(col)] for col in columns]
    except KeyError as ex:
        raise QueryObjectValidationError(
            "Personal sort grouping is missing from the query"
        ) from ex
    sqltypes = [
        _cohort_column_type(col.type, [row[index] for row in sort["cohort_values"]])
        for index, col in enumerate(cols)
    ]
    values = [
        [
            _native_cohort_value(value, sqltype)
            for sqltype, value in zip(sqltypes, row, strict=True)
        ]
        for row in sort["cohort_values"]
    ]
    if engine == "postgresql":
        date_predicate = _date_bucket_cohort(cols, columns, values)
        if date_predicate is not None:
            return query.where(date_predicate)
    cols = [
        sa.type_coerce(
            col,
            _CohortTemporalType(
                sqltype,
                sqlite_bucket=isinstance(original, dict)
                and original.get("columnType") == "BASE_AXIS"
                and bool(original.get("timeGrain")),
            ),
        )
        if isinstance(sqltype, (sa.Date, sa.DateTime))
        else col
        for col, sqltype, original in zip(cols, sqltypes, columns, strict=True)
    ]
    ordinary = [tuple(row) for row in values if all(value is not None for value in row)]
    nullable = [row for row in values if any(value is None for value in row)]
    predicates = []
    if ordinary:
        predicates.append(
            cols[0].in_([row[0] for row in ordinary])
            if len(cols) == 1
            else _tuple_in_predicate(cols, ordinary, engine=engine)
        )
    predicates.extend(_nullable_row_predicates(cols, nullable, engine=engine))
    return query.where(sa.or_(*predicates) if predicates else sa.false())


def custom_sort_expression(sort: dict[str, Any], expressions: dict[str, Any]) -> Any:
    if sort.get("mode") != "custom" or "cohort_columns" in sort:
        return None
    field = sort["field"]
    if field not in expressions:
        raise QueryObjectValidationError("Custom sort field is missing from the query")
    values = sort["customOrder"]
    if not values:
        return None
    return sa.case(
        [
            (sa.cast(expressions[field], sa.String) == value, index)
            for index, value in enumerate(values)
        ],
        else_=len(values),
    )


def enforce_personal_row_limit(sort: dict[str, Any] | None, count: int) -> None:
    if sort and sort.get("record_limit") is not None and count > sort["record_limit"]:
        raise QueryObjectValidationError(
            "Selected groups exceed the safe query row limit; "
            "reduce the row limit or narrow filters"
        )
