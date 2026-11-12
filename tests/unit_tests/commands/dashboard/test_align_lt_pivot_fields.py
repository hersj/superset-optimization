# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements. See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership. The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License. You may obtain a copy of the License at
# http://www.apache.org/licenses/LICENSE-2.0
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied. See the License for the
# specific language governing permissions and limitations
# under the License.
"""Offline contract checks: no Superset app or database is initialized."""

import copy
import json  # noqa: TID251 - these offline tests must not initialize Superset.
import runpy
from pathlib import Path

operations = runpy.run_path(
    str(Path(__file__).resolve().parents[4] / "scripts/align_lt_pivot_fields.py")
)
prepare = operations["prepare"]
remap_layout = operations["remap_layout"]


def metric(name, identity):
    return {
        "label": name,
        "optionName": identity,
        "expressionType": "SQL",
        "sqlExpression": "SUM(amount)",
    }


def chart(board, identity, metrics):
    return {
        "id": identity,
        "dashboard_id": board,
        "params": json.dumps(
            {
                "datasource": str(board) + "__table",
                "metrics": metrics,
                "column_config": {},
                "groupbyRows": ["date", str(identity)],
                "adhoc_filters": [{"value": "keep"}],
            }
        ),
        "query_context": json.dumps(
            {"form_data": {"metrics": metrics, "row_limit": 123}}
        ),
    }


class TestAlignFields:
    def test_unifies_ids_fields_and_default_visibility_while_preserving_chart_scope(
        self,
    ):
        v2 = [
            metric("赔偿", "comp"),
            metric("订购销售额", "sales2"),
            metric("变体销量占比", "variant"),
            metric("计算天数", "days2"),
        ]
        v3 = [
            metric("V3毛利核对差额", "check"),
            metric("订购销售额", "sales3"),
            metric("计算天数", "days3"),
            metric("经营投入率（V3）", "roi"),
            metric("配送销售额", "shipped"),
            metric("配送订单量（V3未提供）", "unavailable"),
        ]
        snapshot = {
            "charts": [
                chart(54, 651, v2),
                chart(54, 755, [metric("赔偿", "old_comp")]),
                chart(86, 809, v3),
                chart(86, 808, [metric("订购销售额", "old_sales")]),
            ],
            "libraries": [],
            "legacy": [],
        }
        before = copy.deepcopy(snapshot)
        result = prepare(snapshot)
        assert snapshot == before
        after = {c["id"]: c for c in result["after"]["charts"]}
        for identities in [(651, 755), (809, 808)]:
            left = json.loads(after[identities[0]]["params"])
            right = json.loads(after[identities[1]]["params"])
            assert left["metrics"] == right["metrics"]
        p = json.loads(after[808]["params"])
        assert [m["label"] for m in p["metrics"]] == [
            "订购销售额",
            "配送销售额",
            "经营投入率",
            "毛利核对差额",
            "计算天数",
        ]
        assert p["pivot_default_hidden_metric_ids"] == ["check", "days3"]
        assert p["groupbyRows"] == ["date", "808"]
        assert p["adhoc_filters"] == [{"value": "keep"}]
        assert after[808]["context_form_data"]["row_limit"] == 123

    def test_alias_dedup_keeps_visibility_and_freeze_identity(self):
        layout = {
            "version": 1,
            "ordered_metric_ids": ["old", "new", "gone", "other"],
            "hidden_metric_ids": ["old", "other"],
            "frozen_column_key": '["column",[["metric","old"]]]',
        }
        after = remap_layout(layout, {"old": "new"}, {"gone"})
        assert after["ordered_metric_ids"] == ["new", "other"]
        assert after["hidden_metric_ids"] == ["other"]
        assert json.loads(after["frozen_column_key"]) == ["column", [["metric", "new"]]]
        layout["frozen_column_key"] = '["column",[["metric","gone"]]]'
        assert remap_layout(layout, {}, {"gone"})["frozen_column_key"] is None
        layout["frozen_column_key"] = "old"
        assert remap_layout(layout, {"old": "new"}, set())["frozen_column_key"] == "new"
