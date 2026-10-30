# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements. See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership. The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License. You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied. See the License for the
# specific language governing permissions and limitations
# under the License.
from pathlib import Path
from runpy import run_path

import pytest

from superset.utils import json

RUNNER = Path(__file__).parents[2] / "deploy/selected-time-calendar/update_metrics.py"


@pytest.mark.parametrize(
    "chart_id,column", [(759, "earliest_ship_date"), (807, "biz_day")]
)
def test_daily_average_replaces_all_copies_and_keeps_chart_controls(chart_id, column):
    daily = "get_time_filter('old') daily"
    days = "get_time_filter('old') days"
    params = {
        "metrics": [
            {"label": "日均销量", "expressionType": "SQL", "sqlExpression": daily},
            {"label": "计算天数", "expressionType": "SQL", "sqlExpression": days},
            {"label": "销售额", "expressionType": "SQL", "sqlExpression": "SUM(sales)"},
        ],
        "time_compare": ["1 year ago"],
        "groupbyRows": ["LT"],
        "row_limit": 123,
        "column_config": {"日均销量": {"pivotRatioDenominator": days}},
    }
    context = {
        "form_data": params,
        "queries": [
            {
                "metrics": [{"label": "helper", "sqlExpression": days}],
                "orderby": [[params["metrics"][0], False]],
            }
        ],
    }
    a, b = run_path(str(RUNNER))["rewrite"](
        chart_id, json.dumps(params), json.dumps(context)
    )
    new, new_context = json.loads(a), json.loads(b)
    denominator = new["metrics"][1]["sqlExpression"]
    assert column in denominator
    assert "__TIME_COLUMN__" not in denominator
    assert new["column_config"]["日均销量"]["pivotRatioDenominator"] == denominator
    assert new_context["queries"][0]["metrics"][0] == {
        "label": "helper",
        "sqlExpression": denominator,
    }
    assert new_context["queries"][0]["orderby"][0][0] == new["metrics"][0]
    assert new_context["form_data"] == new
    assert {k: v for k, v in new.items() if k not in ("metrics", "column_config")} == {
        k: v for k, v in params.items() if k not in ("metrics", "column_config")
    }
    assert new["metrics"][2] == params["metrics"][2]

    assert new["column_config"]["计算天数"]["pivotAggregateFunction"] == "Calendar days"
    total = new["column_config"]["日均销量"]["pivotRatioTotalDenominator"]
    assert total == "{% set total_calendar_days = true %}" + denominator
    assert new_context["queries"][0]["metrics"][-1]["sqlExpression"] == total.strip()
    assert new_context["queries"][0]["metrics"][-1]["label"] == "__pivot_ratio_total_0"
    again = run_path(str(RUNNER))["rewrite"](chart_id, a, b)
    assert [json.loads(value) for value in again] == [new, new_context]


def test_growth_rewrites_wrapped_where_having_and_is_idempotent():
    metric = {"label": "销量增量", "sqlExpression": "get_time_filter metric"}
    filters = [
        {
            "expressionType": "SQL",
            "clause": clause,
            "sqlExpression": "get_time_filter " + clause,
        }
        for clause in ["WHERE", "HAVING"]
    ]
    params = {"metrics": [metric], "adhoc_filters": filters}
    context = {
        "form_data": params,
        "queries": [
            {
                "metrics": [metric],
                "extras": {
                    "where": "(" + filters[0]["sqlExpression"] + ")",
                    "having": "(" + filters[1]["sqlExpression"] + ")",
                },
            }
        ],
    }
    rewrite = run_path(str(RUNNER))["rewrite"]
    first = rewrite(774, json.dumps(params), json.dumps(context))
    new, ctx = [json.loads(value) for value in first]
    assert (
        ctx["queries"][0]["extras"]["where"]
        == "(" + new["adhoc_filters"][0]["sqlExpression"] + ")"
    )
    assert (
        ctx["queries"][0]["extras"]["having"]
        == "(" + new["adhoc_filters"][1]["sqlExpression"] + ")"
    )
    # Also repair the partially migrated context produced by the first release.
    partial = json.dumps(new), json.dumps(context)
    assert [json.loads(value) for value in rewrite(774, *partial)] == [new, ctx]
    assert [json.loads(value) for value in rewrite(774, *first)] == [new, ctx]
