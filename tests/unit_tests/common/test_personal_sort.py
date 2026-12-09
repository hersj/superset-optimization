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
from copy import copy
from datetime import timedelta
from types import SimpleNamespace

import pandas as pd
import pytest
import sqlalchemy as sa
from flask import Flask

from superset.common.personal_sort import validate_chart_sort
from superset.common.personal_sort_query import prepare_personal_sort
from superset.common.personal_sort_sql import (
    apply_sort_predicate,
    custom_sort_expression,
    enforce_personal_row_limit,
)
from superset.common.query_object import QueryObject
from superset.exceptions import QueryObjectValidationError

FORM = {
    "viz_type": "table",
    "metrics": ["sales", "margin"],
    "groupby": ["sku"],
    "row_limit": 2,
}


def spec(mode="metric", field="sales", **extra):
    return {"mode": mode, "field": field, "direction": "desc", **extra}


@pytest.mark.parametrize(
    "payload",
    [
        spec(field="sales; DROP TABLE x"),
        spec(direction="bad"),
        spec(mode="custom", field="sku", customOrder=[1]),
        {**spec(), "sql": "x"},
    ],
)
def test_reject_untrusted_sort(payload):
    with pytest.raises(ValueError, match="Sort|Invalid|Custom"):
        validate_chart_sort(payload, FORM)


def test_custom_original_values_and_mixed_identity():
    assert validate_chart_sort(
        spec("custom", "sku", customOrder=["O'Reilly", "O'Reilly", "SKU-A"]), FORM
    )["customOrder"] == ["O'Reilly", "SKU-A"]
    mixed = {**FORM, "viz_type": "mixed_timeseries", "metrics_b": ["sales"]}
    assert validate_chart_sort(spec(field="B:sales"), mixed)["field"] == "B:sales"
    with pytest.raises(ValueError, match="Sort field"):
        validate_chart_sort(spec(), mixed)


def test_query_cache_and_legacy_serialization():
    original = QueryObject(columns=["sku"], metrics=["sales"], row_limit=2)
    assert "personal_sort" not in original.to_dict()
    alternate = copy(original)
    alternate.personal_sort = spec()
    assert alternate.cache_key() != original.cache_key()
    alternate.personal_sort = spec(field="margin")
    assert alternate.cache_key() != original.cache_key()


def test_bound_custom_priority_nulls_negative_and_pagination():
    engine = sa.create_engine("sqlite://")
    metadata = sa.MetaData()
    table = sa.Table(
        "items", metadata, sa.Column("sku", sa.String), sa.Column("sales", sa.Float)
    )
    metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(
            table.insert(),
            [
                {"sku": "O'Reilly", "sales": -2},
                {"sku": "b", "sales": 0},
                {"sku": "a", "sales": 0},
                {"sku": "n", "sales": None},
            ],
        )
        query = (
            sa.select([table.c.sku])
            .order_by(table.c.sales.desc().nullslast(), table.c.sku.asc())
            .limit(2)
            .offset(1)
        )
        assert [row[0] for row in conn.execute(query)] == ["b", "O'Reilly"]
        custom = custom_sort_expression(
            spec("custom", "sku", customOrder=["O'Reilly"]), dict(table.c)
        )
        query = sa.select([table.c.sku]).order_by(custom.asc(), table.c.sku.asc())
        assert [row[0] for row in conn.execute(query)][0] == "O'Reilly"
        assert "O'Reilly" not in str(query)


def test_cohort_tuple_predicate_does_not_leak_cross_product_or_null():
    engine = sa.create_engine("sqlite://")
    metadata = sa.MetaData()
    table = sa.Table(
        "items", metadata, sa.Column("parent", sa.String), sa.Column("sku", sa.String)
    )
    metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(
            table.insert(),
            [
                {"parent": "a", "sku": "x"},
                {"parent": "a", "sku": "y"},
                {"parent": "b", "sku": "x"},
                {"parent": None, "sku": "z"},
            ],
        )
        query = apply_sort_predicate(
            sa.select([table]),
            {
                "cohort_columns": ["parent", "sku"],
                "cohort_values": [["a", "x"], [None, "z"]],
            },
            dict(table.c),
        )
        assert list(conn.execute(query)) == [("a", "x"), (None, "z")]
        empty = apply_sort_predicate(
            sa.select([table]),
            {"cohort_columns": ["sku"], "cohort_values": []},
            dict(table.c),
        )
        assert list(conn.execute(empty)) == []


@pytest.mark.parametrize("form_limit, expected_limit", [(2, 2), ("2000", 100)])
def test_pivot_column_context_only_filters_candidate_and_shared_period_keys(
    form_limit, expected_limit
):
    form = {
        "viz_type": "pivot_table_v2",
        "groupbyRows": ["department", "sku"],
        "groupbyColumns": ["country"],
        "metrics": ["sales"],
        "row_limit": form_limit,
        "personal_sort": spec(columnValues=["US"]),
    }
    current = QueryObject(
        columns=["department", "sku", "country"],
        metrics=["sales"],
        row_limit=2,
        filters=[{"col": "store", "op": "==", "val": "one"}],
    )
    history = copy(current)
    calls = []

    def execute(candidate, force_cached):
        calls.append(candidate)
        assert force_cached is True
        return {
            "df": pd.DataFrame(
                [
                    {"department": "a", "sku": "SKU-2", "sales": 40},
                    {"department": "a", "sku": "SKU-1", "sales": -5},
                ]
            )
        }

    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=form, queries=[current, history]),
        _personal_sort_sources=[copy(current), copy(history)],
        _personal_sort_candidates={},
        get_df_payload=execute,
    )
    app = Flask(__name__)
    app.config["SQL_MAX_ROW"] = 100
    with app.app_context():
        order = prepare_personal_sort(processor, current, True)
        assert prepare_personal_sort(processor, history, True) == order
    assert len(calls) == 1
    assert calls[0].row_limit == expected_limit
    assert calls[0].columns == ["department", "sku"]
    assert calls[0].filter[-1] == {"col": "country", "op": "==", "val": "US"}
    assert len(current.filter) == 1
    assert current.columns == ["department", "sku", "country"]
    assert current.row_limit == 101
    assert history.personal_sort["cohort_values"] == [["a", "SKU-2"], ["a", "SKU-1"]]
    with pytest.raises(QueryObjectValidationError):
        enforce_personal_row_limit(current.personal_sort, 101)


def test_simple_sort_replaces_order_before_limit_without_extra_query():
    form = {**FORM, "personal_sort": spec(field="margin")}
    query = QueryObject(
        columns=["sku"],
        metrics=["sales", "margin"],
        row_limit=2,
        row_offset=1,
        orderby=[("sales", False)],
    )
    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=form, queries=[query]),
        _personal_sort_sources=[copy(query)],
    )
    assert prepare_personal_sort(processor, query, False) is None
    assert query.orderby == [("margin", False), ("sku", True)]
    assert query.row_limit == 2
    assert query.row_offset == 1


def test_no_sort_preserves_query():
    query = QueryObject(columns=["sku"], metrics=["sales"], row_limit=2)
    baseline = query.to_dict()
    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=FORM, queries=[query])
    )
    assert prepare_personal_sort(processor, query, False) is None
    assert query.to_dict() == baseline


@pytest.mark.parametrize("direction", ["asc", "desc"])
@pytest.mark.parametrize("row_limit", [2, 3])
@pytest.mark.parametrize("series_limit", [0, 50])
def test_name_sorted_pivot_reuses_current_aggregate_and_period_cache(
    app, monkeypatch, direction, row_limit, series_limit
):
    from flask_caching import Cache

    from superset.common.query_context_processor import QueryContextProcessor
    from superset.common.utils import query_cache_manager
    from superset.constants import CacheRegion
    from superset.models.helpers import QueryResult

    cache = Cache(app, config={"CACHE_TYPE": "SimpleCache"})
    monkeypatch.setitem(query_cache_manager._cache, CacheRegion.DATA, cache)
    monkeypatch.setitem(app.config, "STORE_CACHE_KEYS_IN_METADATA_DB", False)
    engine = sa.create_engine("sqlite://")
    items = sa.Table(
        "pivot_items",
        sa.MetaData(),
        sa.Column("sku", sa.String),
        sa.Column("period", sa.String),
        sa.Column("country", sa.String),
        sa.Column("sales", sa.Integer),
    )
    items.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(
            items.insert(),
            [
                {"sku": sku, "period": period, "country": country, "sales": sales}
                for sku, period, country, sales in [
                    ("a", "2026-10-01 : 2026-11-01", "US", 10),
                    ("b", "2026-10-01 : 2026-11-01", "US", -5),
                    ("c", "2026-10-01 : 2026-11-01", "US", 0),
                    (None, "2026-10-01 : 2026-11-01", "US", 7),
                    ("a", "2026-10-01 : 2026-11-01", "CA", 999),
                    ("a", "2026-07-01 : 2026-08-01", "US", 20),
                    ("b", "2026-07-01 : 2026-08-01", "US", 0),
                    ("z", "2026-07-01 : 2026-08-01", "US", 100),
                ]
            ],
        )
    executions = []

    def execute(query):
        executions.append(query.to_dict())
        columns = [items.c[name] for name in query.columns]
        statement = (
            sa.select(
                columns
                + [sa.func.sum(items.c[name]).label(name) for name in query.metrics]
            )
            .where(items.c.period == query.time_range, items.c.country == "US")
            .group_by(*columns)
            .having(sa.text(query.extras["having"]))
        )
        statement = apply_sort_predicate(statement, query.personal_sort, dict(items.c))
        for column, ascending in query.orderby:
            expression = items.c[column]
            statement = statement.order_by(
                (expression.asc() if ascending else expression.desc()).nullslast()
            )
        with engine.connect() as conn:
            result = conn.execute(
                statement.limit(query.row_limit).offset(query.row_offset)
            )
            frame = pd.DataFrame(result.fetchall(), columns=result.keys())
        return QueryResult(
            df=frame,
            query=str(statement),
            duration=timedelta(),
            applied_filter_columns=["country"],
        )

    datasource = SimpleNamespace(
        uid="name-sort-reuse",
        column_names=["sku", "sales"],
        get_query_result=execute,
        _get_temporal_column_for_filter=lambda *_: None,
        get_time_grain=lambda *_: None,
    )
    for force, force_cached, expected_executions in [
        (False, False, 2),
        (False, True, 0),
        (True, False, 2),
    ]:
        current = QueryObject(
            columns=["sku"],
            metrics=["sales"],
            row_limit=row_limit + 1,
            series_limit=series_limit,
            time_range="2026-10-01 : 2026-11-01",
            extras={"having": "SUM(sales) <> 0"},
            filters=[{"col": "country", "op": "==", "val": "US"}],
        )
        history = copy(current)
        history.time_range = "2026-07-01 : 2026-08-01"
        context = SimpleNamespace(
            datasource=datasource,
            queries=[current, history],
            force=force,
            get_cache_timeout=lambda: 300,
            form_data={
                "viz_type": "pivot_table_v2",
                "groupbyRows": ["sku"],
                "groupbyColumns": [],
                "metrics": ["sales"],
                "row_limit": row_limit,
                "personal_sort": spec("name", "sku", direction=direction),
            },
        )
        processor = QueryContextProcessor(context)
        monkeypatch.setattr(
            processor, "query_cache_key", lambda query: query.cache_key()
        )
        before = len(executions)
        current_payload = processor.get_df_payload(current, force_cached)
        history_payload = processor.get_df_payload(history, force_cached)
        expected: dict[str | None, int] = {"a": 10, "b": -5}
        if row_limit == 3:
            expected[None] = 7
        assert dict(current_payload["df"].values) == expected
        assert dict(history_payload["df"].values) == {"a": 20}
        expected_order: list[list[str | None]] = (
            [["a"], ["b"]] if direction == "asc" else [["b"], ["a"]]
        )
        if row_limit == 3:
            expected_order.append([None])
        assert current_payload["personal_sort_order"]["values"] == expected_order
        assert history_payload["personal_sort_order"]["values"] == expected_order
        assert current_payload["applied_filter_columns"] == ["country"]
        if force_cached:
            assert current_payload["is_cached"] is True
            assert history_payload["is_cached"] is True
        assert len(executions) - before == expected_executions


def test_explicit_default_clears_stale_internal_sort():
    query = QueryObject(
        columns=["sku"],
        metrics=["sales"],
        personal_sort={"cohort_columns": ["sku"], "cohort_values": [["stale"]]},
    )
    processor = SimpleNamespace(
        _query_context=SimpleNamespace(
            form_data={**FORM, "personal_sort": None}, queries=[query]
        )
    )
    assert prepare_personal_sort(processor, query, False) is None
    assert query.personal_sort is None


def test_internal_query_keys_are_not_accepted_from_the_browser():
    query = QueryObject(
        columns=["sku"],
        metrics=["sales"],
        personal_sort={**spec(), "cohort_values": [["injected"]]},
    )
    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=FORM, queries=[query])
    )
    with pytest.raises(QueryObjectValidationError, match="Sort must contain only"):
        prepare_personal_sort(processor, query, False)


def test_sort_missing_source_is_clear_validation_error():
    query = QueryObject(columns=["sku"], metrics=["sales"], personal_sort=spec())
    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=FORM, queries=[])
    )
    with pytest.raises(QueryObjectValidationError, match="source query is missing"):
        prepare_personal_sort(processor, query, False)


def test_bubble_metrics_are_original_x_y_size_and_cards_are_excluded():
    from superset.common.personal_sort import get_sort_options

    form = {
        "viz_type": "bubble_v2",
        "x": "sales",
        "y": "profit",
        "size": "volume",
        "entity": "sku",
    }
    assert [item["value"] for item in get_sort_options(form)] == [
        "sales",
        "profit",
        "volume",
        "sku",
    ]
    assert get_sort_options({**form, "viz_type": "big_number_total"}) == []


def test_server_pagination_auxiliary_count_and_totals_do_not_expand_page():
    query = QueryObject(columns=["sku"], metrics=["sales"], row_limit=20, row_offset=20)
    count = QueryObject(
        columns=["sku"], metrics=["sales"], row_limit=1000, is_rowcount=True
    )
    totals = QueryObject(columns=[], metrics=["sales"], row_limit=0)
    processor = SimpleNamespace(
        _query_context=SimpleNamespace(
            form_data={**FORM, "personal_sort": spec()}, queries=[query, count, totals]
        )
    )
    assert prepare_personal_sort(processor, query, False) is None
    assert query.row_limit == 20
    assert query.row_offset == 20
    for auxiliary in (count, totals):
        baseline = auxiliary.to_dict()
        assert prepare_personal_sort(processor, auxiliary, False) is None
        assert auxiliary.to_dict() == baseline


def test_temporal_axis_is_never_exposed_for_value_ranking():
    from superset.common.personal_sort import get_sort_options

    form = {
        "viz_type": "echarts_timeseries_bar",
        "x_axis": "day",
        "granularity_sqla": "day",
        "metrics": ["sales"],
    }
    assert get_sort_options(form) == []
    assert [
        item["value"] for item in get_sort_options({**form, "groupby": ["sku"]})
    ] == ["sales", "sku"]


def test_normalized_temporal_axis_ranks_series_not_days():
    from superset.common.personal_sort_query import _ranking_dimensions

    source = QueryObject(
        columns=["day", "sku"],
        metrics=["sales"],
        is_timeseries=False,
        series_columns=["sku"],
    )
    form = {
        "viz_type": "echarts_timeseries_bar",
        "x_axis": "day",
        "granularity_sqla": "day",
        "groupby": ["sku"],
    }
    assert _ranking_dimensions(form, source) == ["sku"]


def test_mixed_only_offers_shared_original_categories():
    from superset.common.personal_sort import (
        get_mixed_sort_dimensions,
        get_sort_options,
    )

    temporal = {
        "viz_type": "mixed_timeseries",
        "x_axis": "day",
        "temporal_columns_lookup": {"day": True},
        "groupby": ["department", "sku"],
        "groupby_b": ["department"],
        "metrics": ["sales"],
        "metrics_b": ["sales"],
    }
    assert get_mixed_sort_dimensions(temporal) == ["department"]
    assert [item["value"] for item in get_sort_options(temporal)] == [
        "A:sales",
        "B:sales",
        "department",
    ]
    assert get_sort_options({**temporal, "groupby_b": []}) == []
    categorical = {**temporal, "x_axis": "pf"}
    assert get_mixed_sort_dimensions(categorical) == ["pf"]
    assert [item["value"] for item in get_sort_options(categorical)] == [
        "A:sales",
        "B:sales",
        "pf",
    ]


@pytest.mark.parametrize("invalid_limit", [True, False, "bad", "-1", "1.5", -1, 1.5])
def test_pivot_candidate_rejects_invalid_limits_before_query(invalid_limit):
    form = {
        "viz_type": "pivot_table_v2",
        "groupbyRows": ["sku"],
        "groupbyColumns": ["country"],
        "metrics": ["sales"],
        "row_limit": invalid_limit,
        "personal_sort": spec(),
    }
    query = QueryObject(columns=["sku", "country"], metrics=["sales"], row_limit=2)
    calls = []

    def execute(candidate, force_cached):
        calls.append(candidate)
        return {"df": pd.DataFrame([{"sku": "a", "sales": 1}])}

    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=form, queries=[query]),
        _personal_sort_candidates={},
        get_df_payload=execute,
    )
    app = Flask(__name__)
    app.config["SQL_MAX_ROW"] = 100
    with (
        app.app_context(),
        pytest.raises(QueryObjectValidationError, match="positive integer"),
    ):
        prepare_personal_sort(processor, query, False)
    assert calls == []


@pytest.mark.parametrize(
    "form_limit, source_limit, expected",
    [
        (0, 2, 2),
        ("0", 2, 2),
        ("", 2, 2),
        (None, 2, 2),
        (0, None, 100),
        (None, None, 100),
    ],
)
def test_pivot_candidate_legacy_defaults_remain_bounded(
    form_limit, source_limit, expected
):
    form = {
        "viz_type": "pivot_table_v2",
        "groupbyRows": ["sku"],
        "groupbyColumns": ["country"],
        "metrics": ["sales"],
        "row_limit": form_limit,
        "personal_sort": spec(),
    }
    query = QueryObject(
        columns=["sku", "country"], metrics=["sales"], row_limit=source_limit
    )
    calls = []

    def execute(candidate, force_cached):
        calls.append(candidate)
        return {"df": pd.DataFrame([{"sku": "a", "sales": 1}])}

    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=form, queries=[query]),
        _personal_sort_candidates={},
        get_df_payload=execute,
    )
    app = Flask(__name__)
    app.config["SQL_MAX_ROW"] = 100
    with app.app_context():
        prepare_personal_sort(processor, query, False)
    assert calls[0].row_limit == expected


@pytest.mark.parametrize(
    "column_type, value, expected",
    [
        (sa.Date(), pd.Timestamp("2026-10-01 00:30:00+08:00"), "2026-10-01"),
        (sa.Date(), pd.Timestamp("2026-10-01 00:30:00+08:00").date(), "2026-10-01"),
        (
            sa.DateTime(timezone=True),
            pd.Timestamp("2026-10-01 00:30:00+08:00").to_pydatetime(),
            "2026-10-01 00:30:00+08:00",
        ),
        (
            sa.DateTime(timezone=True),
            pd.Timestamp("2026-10-01 00:30:00+08:00"),
            "2026-10-01 00:30:00+08:00",
        ),
        (
            sa.DateTime(),
            pd.Timestamp("2026-10-01 00:30:00"),
            "2026-10-01 00:30:00",
        ),
    ],
)
def test_personal_date_cohort_compiles_postgresql_literals(
    column_type, value, expected
):
    from datetime import date, datetime

    from sqlalchemy.dialects import postgresql

    table = sa.table("events", sa.column("day", column_type))
    sort = {"cohort_columns": ["day"], "cohort_values": [[value]]}
    query = apply_sort_predicate(sa.select([table]), sort, dict(table.c))
    bound_values = next(iter(query.compile().params.values()))
    native = bound_values[0]
    if isinstance(column_type, sa.DateTime):
        assert type(native) is datetime
        assert native.utcoffset() == value.utcoffset()
    else:
        assert type(native) is date
        assert native.isoformat() == "2026-10-01"
    sql = str(
        query.compile(
            dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}
        )
    )
    assert expected in sql
    # SQL binding normalization must not rewrite the shared display/ordering metadata.
    assert sort["cohort_values"][0][0] is value


def test_personal_date_cohort_executes_sqlite_multidimensional_nullable_keys():
    from datetime import date

    engine = sa.create_engine("sqlite://")
    metadata = sa.MetaData()
    table = sa.Table(
        "daily", metadata, sa.Column("day", sa.Date), sa.Column("sku", sa.String)
    )
    metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(
            table.insert(),
            [
                {"day": date(2026, 10, 1), "sku": "a"},
                {"day": date(2026, 10, 1), "sku": None},
                {"day": date(2026, 9, 30), "sku": "a"},
                {"day": date(2026, 10, 2), "sku": "b"},
            ],
        )
        value = pd.Timestamp("2026-10-01 00:30:00+08:00")
        query = apply_sort_predicate(
            sa.select([table]),
            {
                "cohort_columns": ["day", "sku"],
                "cohort_values": [[value, "a"], [value, None]],
            },
            dict(table.c),
        )
        assert list(conn.execute(query)) == [
            (date(2026, 10, 1), "a"),
            (date(2026, 10, 1), None),
        ]


def test_date_string_cohort_keeps_existing_sqlalchemy_coercion():
    from datetime import date

    from sqlalchemy.dialects import postgresql

    engine = sa.create_engine("sqlite://")
    metadata = sa.MetaData()
    table = sa.Table("date_strings", metadata, sa.Column("day", sa.Date))
    metadata.create_all(engine)
    query = apply_sort_predicate(
        sa.select([table]),
        {"cohort_columns": ["day"], "cohort_values": [["2026-10-01"]]},
        dict(table.c),
    )
    assert "2026-10-01" in str(
        query.compile(
            dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}
        )
    )
    with engine.begin() as conn:
        conn.execute(table.insert(), [{"day": date(2026, 10, 1)}])
        assert list(conn.execute(query)) == [(date(2026, 10, 1),)]


@pytest.mark.parametrize("column_type", [sa.Date(), sa.types.NullType()])
@pytest.mark.parametrize("null_first", [False, True])
def test_temporal_tuple_cohort_compiles_with_untyped_axis_and_null_rows(
    column_type, null_first
):
    from datetime import date

    from sqlalchemy.dialects import postgresql

    table = sa.table("daily", sa.column("day", column_type), sa.column("dept"))
    rows = [[date(2026, 10, 7), "A"], [None, "B"]]
    if null_first:
        rows.reverse()
    query = apply_sort_predicate(
        sa.select([table]),
        {"cohort_columns": ["day", "dept"], "cohort_values": rows},
        dict(table.c),
    )
    sql = str(
        query.compile(
            dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}
        )
    )
    assert "2026-10-07" in sql
    assert "IS NULL" in sql
    assert rows == (
        [[None, "B"], [date(2026, 10, 7), "A"]]
        if null_first
        else [[date(2026, 10, 7), "A"], [None, "B"]]
    )


def test_server_pagination_offsets_candidate_limit_is_page_size():
    query = QueryObject(
        columns=["sku"],
        metrics=["sales"],
        row_limit=2,
        row_offset=4,
        time_offsets=["1 month ago"],
    )
    calls = []

    def execute(candidate, force_cached):
        calls.append(candidate)
        return {
            "df": pd.DataFrame([{"sku": "e", "sales": 5}, {"sku": "f", "sales": 6}])
        }

    processor = SimpleNamespace(
        _query_context=SimpleNamespace(
            form_data={
                **FORM,
                "row_limit": 5000,
                "server_pagination": True,
                "personal_sort": spec(),
            },
            queries=[query],
        ),
        _personal_sort_candidates={},
        get_df_payload=execute,
    )
    app = Flask(__name__)
    app.config["SQL_MAX_ROW"] = 100
    with app.app_context():
        prepare_personal_sort(processor, query, False)
    assert calls[0].row_limit == 2
    assert calls[0].row_offset == 4
    assert query.personal_sort["cohort_values"] == [["e"], ["f"]]


@pytest.mark.parametrize(
    "relative, expected", [("1 month ago", "2026-10-01"), (None, "2026-05-01")]
)
def test_history_cohort_maps_raw_bucket_without_mutating_display_order(
    relative, expected
):
    from datetime import datetime

    from superset.common.personal_sort_query import remap_personal_sort_cohort

    value = pd.Timestamp("2026-11-01 00:00:00+08:00")
    independent = pd.Timestamp("2026-01-01 00:00:00+08:00")
    source = QueryObject(
        columns=["day", "other_date"],
        metrics=["sales"],
        from_dttm=datetime(2026, 10, 1),
        to_dttm=datetime(2026, 12, 1),
    )
    target = copy(source)
    target.from_dttm, target.to_dttm = (
        (datetime(2026, 9, 1), datetime(2026, 11, 1))
        if relative
        else (datetime(2026, 4, 15), datetime(2026, 5, 20))
    )
    original = {
        "cohort_columns": ["day", "other_date"],
        "cohort_values": [[value, independent]],
    }
    source.personal_sort = target.personal_sort = original
    remap_personal_sort_cohort(target, source, "day", "P1M", relative_offset=relative)
    mapped = target.personal_sort["cohort_values"][0]
    assert str(mapped[0]).startswith(expected)
    assert mapped[0].utcoffset() == value.utcoffset()
    assert mapped[1] == independent
    assert original["cohort_values"][0][0] is value


def test_short_comparison_period_has_no_cohort_for_missing_bucket():
    from datetime import datetime

    from superset.common.personal_sort_query import remap_personal_sort_cohort

    source = QueryObject(
        columns=["day"],
        metrics=["sales"],
        from_dttm=datetime(2026, 10, 1),
        to_dttm=datetime(2027, 1, 1),
    )
    target = copy(source)
    target.from_dttm, target.to_dttm = datetime(2026, 4, 1), datetime(2026, 5, 1)
    target.personal_sort = {
        "cohort_columns": ["day"],
        "cohort_values": [[pd.Timestamp("2026-12-01")]],
    }
    remap_personal_sort_cohort(target, source, "day", "P1M")
    assert target.personal_sort["cohort_values"] == []


def test_postgres_month_date_cohort_keeps_pairs_and_exposes_column_ranges():
    from datetime import date

    from sqlalchemy.dialects import postgresql

    from superset.db_engine_specs.postgres import PostgresEngineSpec

    day = sa.column("biz_day", sa.Date())
    month = PostgresEngineSpec.get_timestamp_expr(day, None, "P1M").label("biz_day")
    lt = sa.column("lt", sa.String())
    columns = {"biz_day": month, "lt": lt}
    cohort = {
        "cohort_columns": [
            {"columnType": "BASE_AXIS", "timeGrain": "P1M", "label": "biz_day"},
            "lt",
        ],
        "cohort_values": [[date(2026, 12, 1), "A"], [date(2027, 2, 1), "B"]],
    }

    def compiled(sort):
        return str(
            apply_sort_predicate(
                sa.select([month, lt]), sort, columns, engine="postgresql"
            ).compile(
                dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}
            )
        )

    statement = compiled(cohort)
    assert "biz_day >= CAST('2026-12-01' AS DATE)" in statement
    assert "biz_day < CAST('2027-01-01' AS DATE)" in statement
    assert "biz_day >= CAST('2027-02-01' AS DATE)" in statement
    assert "biz_day < CAST('2027-01-01' AS DATE) AND lt IN ('A')" in statement
    assert "biz_day < CAST('2027-03-01' AS DATE) AND lt IN ('B')" in statement
    assert "(DATE_TRUNC('month', biz_day), lt) IN" not in statement
    with_null = compiled({**cohort, "cohort_values": [[date(2026, 12, 1), None]]})
    assert "lt IS NULL" in with_null
    assert "lt IN (" not in with_null
    assert "biz_day >=" not in compiled({**cohort, "cohort_values": [[None, "B"]]})


@pytest.mark.parametrize(
    "grain,start,end",
    [
        ("P1D", "2026-12-31", "2027-01-01"),
        ("P1W", "2026-12-28", "2027-01-04"),
        ("P3M", "2026-10-01", "2027-01-01"),
        ("P1Y", "2026-01-01", "2027-01-01"),
    ],
)
def test_postgres_date_cohort_uses_ranges_without_crossing_category_pairs(
    grain, start, end
):
    from datetime import date

    from sqlalchemy.dialects import postgresql

    from superset.db_engine_specs.postgres import PostgresEngineSpec

    day = sa.column("biz_day", sa.Date())
    bucket = PostgresEngineSpec.get_timestamp_expr(day, None, grain).label("biz_day")
    shop, lt = sa.column("shop", sa.String()), sa.column("lt", sa.String())
    cohort = {
        "cohort_columns": [
            {"columnType": "BASE_AXIS", "timeGrain": grain, "label": "biz_day"},
            "shop",
            "lt",
        ],
        "cohort_values": [
            [date.fromisoformat(start), "S1", "A"],
            [date.fromisoformat(start), "S2", "B"],
        ],
    }
    statement = str(
        apply_sort_predicate(
            sa.select([bucket, shop, lt]),
            cohort,
            {"biz_day": bucket, "shop": shop, "lt": lt},
            engine="postgresql",
        ).compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True})
    )
    assert f"biz_day >= CAST('{start}' AS DATE)" in statement
    assert f"biz_day < CAST('{end}' AS DATE)" in statement
    assert "(shop, lt) IN (('S1', 'A'), ('S2', 'B'))" in statement
    assert "(DATE_TRUNC(" not in statement.split("WHERE")[1]


def test_postgres_large_multidim_cohort_uses_unnest_arrays():
    from sqlalchemy.dialects import postgresql

    lt = sa.column("lt", sa.String())
    eng = sa.column("operator_engineer_name", sa.String())
    sku = sa.column("kk_sku", sa.String())
    grade = sa.column("grade", sa.String())
    rows = [
        [f"直杆LED-{i}", "O'Reilly" if i == 0 else f"eng-{i % 4}", f"SKU-{i}", "A"]
        for i in range(40)
    ]
    rows.append(["直杆LED-NULL", None, "SKU-NULL", "B"])
    sort = {
        "cohort_columns": ["lt", "operator_engineer_name", "kk_sku", "grade"],
        "cohort_values": rows,
    }
    query = apply_sort_predicate(
        sa.select([lt, eng, sku, grade]),
        sort,
        {
            "lt": lt,
            "operator_engineer_name": eng,
            "kk_sku": sku,
            "grade": grade,
        },
        engine="postgresql",
    )
    literal_sql = str(
        query.compile(
            dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}
        )
    )
    assert "FROM unnest(ARRAY['直杆LED-0'" in literal_sql
    assert "AS _cohort(c0, c1, c2, c3)" in literal_sql
    assert "'O''Reilly'" in literal_sql
    assert "operator_engineer_name IS NULL" in literal_sql
    bound_sql = str(query.compile(dialect=postgresql.dialect()))
    assert "FROM unnest(" in bound_sql
    assert "AS _cohort(c0, c1, c2, c3)" in bound_sql

    # Non-postgresql keeps standard tuple IN even when large.
    sqlite_sql = str(
        apply_sort_predicate(
            sa.select([lt, eng]),
            {
                "cohort_columns": ["lt", "operator_engineer_name"],
                "cohort_values": [r[:2] for r in rows[:40]],
            },
            {"lt": lt, "operator_engineer_name": eng},
            engine="sqlite",
        ).compile(compile_kwargs={"literal_binds": True})
    )
    assert "unnest(" not in sqlite_sql
    assert "(lt, operator_engineer_name) IN" in sqlite_sql


def test_postgres_large_nullable_cohort_groups_and_mismatched_types_fallback():
    from sqlalchemy.dialects import postgresql

    lt = sa.column("lt", sa.String())
    eng = sa.column("operator_engineer_name", sa.String())
    sku = sa.column("kk_sku", sa.String())
    nullable_rows = [[f"LT-{i}", None, f"SKU-{i}"] for i in range(35)]
    sql = str(
        apply_sort_predicate(
            sa.select([lt, eng, sku]),
            {
                "cohort_columns": ["lt", "operator_engineer_name", "kk_sku"],
                "cohort_values": nullable_rows,
            },
            {"lt": lt, "operator_engineer_name": eng, "kk_sku": sku},
            engine="postgresql",
        ).compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True})
    )
    assert sql.count("operator_engineer_name IS NULL") == 1
    assert "FROM unnest(ARRAY['LT-0'" in sql
    assert "AS _cohort(c0, c1)" in sql

    # String values against an Integer column fall back safely to standard tuple IN.
    int_col = sa.column("shop_num", sa.Integer())
    fallback_sql = str(
        apply_sort_predicate(
            sa.select([int_col, lt]),
            {
                "cohort_columns": ["shop_num", "lt"],
                "cohort_values": [[str(i), f"LT-{i}"] for i in range(35)],
            },
            {"shop_num": int_col, "lt": lt},
            engine="postgresql",
        ).compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True})
    )
    assert "unnest(" not in fallback_sql
    assert "(shop_num, lt) IN" in fallback_sql


def test_postgres_date_bucket_cohort_handles_null_and_large_category_pairs():
    from datetime import date

    from sqlalchemy.dialects import postgresql

    from superset.db_engine_specs.postgres import PostgresEngineSpec

    day = sa.column("biz_day", sa.Date())
    month = PostgresEngineSpec.get_timestamp_expr(day, None, "P1M").label("biz_day")
    shop, lt = sa.column("shop", sa.String()), sa.column("lt", sa.String())
    rows = [[date(2026, 11, 1), f"S{i}", f"LT-{i}"] for i in range(35)]
    rows.append([date(2026, 11, 1), "S-NULL", None])
    sql = str(
        apply_sort_predicate(
            sa.select([month, shop, lt]),
            {
                "cohort_columns": [
                    {"columnType": "BASE_AXIS", "timeGrain": "P1M", "label": "biz_day"},
                    "shop",
                    "lt",
                ],
                "cohort_values": rows,
            },
            {"biz_day": month, "shop": shop, "lt": lt},
            engine="postgresql",
        ).compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True})
    )
    assert "biz_day >= CAST('2026-11-01' AS DATE)" in sql
    assert "biz_day < CAST('2026-12-01' AS DATE)" in sql
    assert "FROM unnest(ARRAY['S0'" in sql
    assert "AS _cohort(c0, c1)" in sql
    assert "lt IS NULL" in sql


def test_unavailable_sort_field_after_dynamic_groupby_falls_back_to_default():
    form = {
        "viz_type": "pivot_table_v2",
        "groupbyRows": ["operator_engineer_name"],
        "groupbyColumns": [],
        "metrics": ["sales"],
        "row_limit": 100,
        "personal_sort": {"mode": "name", "field": "grade", "direction": "asc"},
    }
    query = QueryObject(
        columns=["operator_engineer_name"],
        metrics=["sales"],
        row_limit=100,
        orderby=[("sales", False)],
    )
    baseline = query.to_dict()
    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=form, queries=[query]),
        _personal_sort_sources=[copy(query)],
    )
    assert prepare_personal_sort(processor, query, False) is None
    assert query.personal_sort is None
    assert query.to_dict() == baseline


def test_mismatched_pivot_column_context_falls_back_to_default():
    form = {
        "viz_type": "pivot_table_v2",
        "groupbyRows": ["operator_engineer_name"],
        "groupbyColumns": [],
        "metrics": ["sales"],
        "row_limit": 100,
        "personal_sort": spec(columnValues=["US"]),
    }
    query = QueryObject(
        columns=["operator_engineer_name"],
        metrics=["sales"],
        row_limit=100,
    )
    processor = SimpleNamespace(
        _query_context=SimpleNamespace(form_data=form, queries=[query]),
        _personal_sort_sources=[copy(query)],
    )
    assert prepare_personal_sort(processor, query, False) is None
    assert query.personal_sort is None
