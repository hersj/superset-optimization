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
