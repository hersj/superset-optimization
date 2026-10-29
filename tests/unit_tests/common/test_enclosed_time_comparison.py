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
"""Regression tests for dashboard dates and saved comparison placeholders."""

from copy import deepcopy
from datetime import datetime
from unittest.mock import Mock, patch

import pandas as pd
import pytest

from superset.common.chart_data import ChartDataResultType
from superset.common.query_context_factory import QueryContextFactory
from superset.common.query_object import QueryObject
from superset.common.query_object_factory import QueryObjectFactory
from superset.common.utils.time_range_utils import get_since_until_from_query_object
from superset.connectors.sqla.models import SqlaTable, TableColumn
from superset.exceptions import QueryObjectValidationError
from superset.utils.core import TIME_COMPARISON

pytestmark = pytest.mark.usefixtures("app_context")
PERIOD = "2026-10-01 : 2026-10-28"
BOUNDS = (datetime(2026, 10, 1), datetime(2026, 10, 28))


def temporal(value, column: str = "biz_day") -> dict:
    return {"col": column, "op": "TEMPORAL_RANGE", "val": value}


def table() -> SqlaTable:
    return SqlaTable(
        table_name="events",
        main_dttm_col="biz_day",
        columns=[
            TableColumn(column_name="biz_day", type="DATE", is_dttm=True),
            TableColumn(column_name="other_date", type="DATE", is_dttm=True),
            TableColumn(column_name="shop", type="TEXT"),
        ],
    )


@pytest.mark.parametrize("time_range", [None, "No filter"])
@pytest.mark.parametrize("reverse", [False, True])
@pytest.mark.parametrize("axis", ["biz_day", "shop"])
def test_placeholder_does_not_erase_bound_period(time_range, reverse, axis):
    filters = [temporal(PERIOD), temporal("No filter")]
    if reverse:
        filters.reverse()
    query = QueryObject(
        datasource=table(),
        columns=[{"columnType": "BASE_AXIS", "label": axis}],
        time_range=time_range,
        filters=filters,
    )
    assert get_since_until_from_query_object(query) == BOUNDS


def test_independent_date_does_not_supply_comparison_bounds():
    query = QueryObject(
        datasource=table(),
        granularity="biz_day",
        filters=[temporal(PERIOD), temporal("2025-01-01 : 2025-12-31", "other_date")],
        time_shift="8 hours ago",
    )
    assert get_since_until_from_query_object(query) == (
        datetime(2026, 9, 30, 16),
        datetime(2026, 10, 27, 16),
    )


def test_same_column_constraints_are_intersected():
    query = QueryObject(filters=[temporal(PERIOD), temporal("2026-10-09 : 2026-11-01")])
    assert get_since_until_from_query_object(query) == (
        datetime(2026, 10, 9),
        BOUNDS[1],
    )


def test_processed_bounds_survive_legacy_filter_removal():
    query = QueryObject(from_dttm=BOUNDS[0], to_dttm=BOUNDS[1], filters=[])
    assert get_since_until_from_query_object(query) == BOUNDS


@pytest.mark.parametrize("granularity", [None, "biz_day"])
@pytest.mark.parametrize("time_range", [None, "No filter"])
def test_factory_retains_dates_and_business_filters(granularity, time_range):
    source = table()
    factory = QueryObjectFactory({"ROW_LIMIT": 10000}, Mock())
    factory._convert_to_model = Mock(return_value=source)
    query = factory.create(
        ChartDataResultType.FULL,
        datasource={"type": "table", "id": 1},
        columns=[{"columnType": "BASE_AXIS", "label": "shop"}],
        granularity=granularity,
        time_range=time_range,
        filters=[
            temporal("No filter"),
            temporal(PERIOD),
            {"col": "shop", "op": "IN", "val": ["allowed"]},
        ],
    )
    query = QueryContextFactory()._process_query_object(source, {}, query)
    assert (query.from_dttm, query.to_dttm) == BOUNDS
    assert get_since_until_from_query_object(query) == BOUNDS
    assert {"col": "shop", "op": "IN", "val": ["allowed"]} in query.filter
    if not granularity:
        assert temporal(PERIOD) in query.filter


@pytest.mark.parametrize("offset", ["1 day ago", "1 month ago"])
def test_absent_dates_keep_current_and_null_history_without_query(offset):
    source = table()
    query = QueryObject(
        metrics=["sales"],
        time_offsets=[offset],
        time_range="No filter",
        filters=[temporal("No filter")],
    )
    original = deepcopy(query.to_dict())
    current = pd.DataFrame({"shop": ["allowed"], "sales": [12.0]})
    with patch.object(source, "query") as execute:
        result = source.processing_time_offsets(current, query)
    execute.assert_not_called()
    assert result["df"]["sales"].tolist() == [12.0]
    assert result["df"][TIME_COMPARISON.join(["sales", offset])].isna().all()
    assert list(current.columns) == ["shop", "sales"]
    assert query.to_dict() == original
    assert result["queries"] == []


@pytest.mark.parametrize(
    "period,offset",
    [
        ("2026-10-01 : ", "1 day ago"),
        (" : 2026-10-28", "1 day ago"),
        (None, "2026-09-01 : 2026-09-28"),
        (None, "not an offset"),
    ],
)
def test_explicit_incomplete_or_invalid_comparison_remains_an_error(period, offset):
    query = QueryObject(metrics=["sales"], time_range=period, time_offsets=[offset])
    with pytest.raises(QueryObjectValidationError):
        table().processing_time_offsets(pd.DataFrame({"sales": [12]}), query)


def test_factory_migration_keeps_bound_period_with_independent_date():
    source = table()
    factory = QueryObjectFactory({"ROW_LIMIT": 10000}, Mock())
    factory._convert_to_model = Mock(return_value=source)
    other = temporal("2025-01-01 : 2025-12-31", "other_date")
    query = factory.create(
        ChartDataResultType.FULL,
        datasource={"type": "table", "id": 1},
        granularity="biz_day",
        filters=[temporal(PERIOD), other],
    )
    QueryContextFactory()._process_query_object(source, {}, query)
    assert get_since_until_from_query_object(query) == BOUNDS
    assert other in query.filter


@pytest.mark.parametrize(
    "ranges,expected",
    [
        (
            ["2026-01-01 : 2026-02-01", "2026-09-01 : 2026-10-01"],
            (datetime(2026, 1, 1), datetime(2026, 10, 1)),
        ),
        ([], (None, None)),
    ],
)
def test_point_union_bounds_do_not_rewrite_selected_dates(ranges, expected):
    query = QueryObject(datasource=table(), filters=[temporal(ranges)])
    original = deepcopy(query.filter)
    assert get_since_until_from_query_object(query) == expected
    assert query.filter == original
