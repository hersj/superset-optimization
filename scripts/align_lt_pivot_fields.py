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
"""Prepare the LT metadata repair offline, without connecting to a database."""

from __future__ import annotations

import argparse
import copy
import json
from pathlib import Path
from typing import Any

BOARDS = {54: 651, 86: 809}
RENAME = {"经营投入率（V3）": "经营投入率", "V3毛利核对差额": "毛利核对差额"}
REMOVE = "配送订单量（V3未提供）"
HIDDEN = {"计算天数", "毛利核对差额"}
ORDER = (
    "订购销售额 配送销售额 订购商品数 配送商品数 配送订单量 "
    "日均销量 流量 转化率 变体销量占比 退货数量 "
    "退款数量 移除数量 销毁数量 补发数量 赔偿调整数量 "
    "成本计提数量 毛利润 毛利率 当期售出ROI 当期售出运营ROI "
    "客单价 单组产品的毛利润 采购成本 采购成本率 头程成本 "
    "头程成本率 头程费用 头程费率 促销折扣 促销折扣率 "
    "折扣费 折扣费率 其他收入 其他收入率 退款额 "
    "退款额率 销售税费 销售税费率 FBA配送费 FBA配送费率 "
    "配送费用 配送费率 平台佣金 平台佣金率 佣金 "
    "佣金费率 推广费 推广费率 广告费 广告费率 "
    "FBA仓储费 FBA仓储费率 仓储费 仓储费率 移除销毁费 "
    "移除销毁费率 其他库存管理费 其他库存管理费率 亚马逊赔偿清算 亚马逊赔偿清算率 "
    "退货处理费 退货处理费率 平台其他 平台其他率 "
).split()


def label(metric: str | dict[str, Any]) -> str:
    return metric if isinstance(metric, str) else metric["label"]


def metric_id(metric: str | dict[str, Any]) -> str:
    return metric if isinstance(metric, str) else metric["optionName"]


def rename_fields(value: Any) -> Any:
    if isinstance(value, dict):
        return {RENAME.get(k, k): rename_fields(v) for k, v in value.items()}
    if isinstance(value, list):
        return [rename_fields(v) for v in value]
    return RENAME.get(value, value) if isinstance(value, str) else value


def remap_layout(
    layout: dict[str, Any], aliases: dict[str, str], removed: set[str]
) -> dict[str, Any]:
    result = copy.deepcopy(layout)
    ids = layout.get("ordered_metric_ids", [])
    order = list(dict.fromkeys(aliases.get(i, i) for i in ids if i not in removed))
    # Aliases share one field; keep it visible if any copy was visible.
    visible = {
        aliases.get(i, i) for i in ids if i not in layout.get("hidden_metric_ids", [])
    }
    hidden = {aliases.get(i, i) for i in layout.get("hidden_metric_ids", [])}
    result.update(
        ordered_metric_ids=order,
        hidden_metric_ids=[i for i in order if i in hidden and i not in visible],
    )
    if key := layout.get("frozen_column_key"):
        try:
            parsed = json.loads(key)
        except json.JSONDecodeError:
            # Historical boundaries could be raw metric IDs rather than structured keys.
            parsed = key

        def convert(v: Any) -> Any:
            if isinstance(v, list):
                return [convert(x) for x in v]
            return aliases.get(v, v) if isinstance(v, str) else v

        if any(i in key for i in removed):
            result.update(frozen_column_key=None, frozen_column_count=0)
        else:
            result["frozen_column_key"] = (
                aliases.get(key, key)
                if isinstance(parsed, str)
                else json.dumps(
                    convert(parsed), ensure_ascii=False, separators=(",", ":")
                )
            )
    return result


def align_charts(
    charts: list[dict[str, Any]], canonical_id: int
) -> tuple[list[Any], dict[str, str], set[str], dict[str, Any]]:
    canonical = next(c for c in charts if c["id"] == canonical_id)
    params = json.loads(canonical["params"])
    metrics = rename_fields([m for m in params["metrics"] if label(m) != REMOVE])
    rank = {name: index for index, name in enumerate(ORDER)}
    metrics.sort(key=lambda m: rank.get(label(m), len(rank)))
    # Auxiliary fields stay queryable, after every business field.
    metrics.sort(key=lambda m: label(m) in HIDDEN)
    by_label = {label(m): m for m in metrics}
    assert len(by_label) == len(metrics)
    aliases, removed = {}, set()
    for chart in charts:
        old = json.loads(chart["params"])
        assert old["datasource"] == params["datasource"]
        for m in old["metrics"]:
            name = RENAME.get(label(m), label(m))
            if label(m) == REMOVE:
                removed.add(metric_id(m))
            elif name in by_label and metric_id(m) != metric_id(by_label[name]):
                aliases[metric_id(m)] = metric_id(by_label[name])
        new = rename_fields(old)
        new["metrics"] = copy.deepcopy(metrics)
        config = new.setdefault("column_config", {})
        config.pop(REMOVE, None)
        canonical_config = rename_fields(params.get("column_config", {}))
        for name in by_label:
            # Align calculation rules; keep personal number/currency formats.
            display = {
                key: value
                for key, value in config.get(name, {}).items()
                if not key.startswith("pivot")
            }
            config[name] = {**canonical_config.get(name, {}), **display}
        hidden = [metric_id(m) for m in metrics if label(m) in HIDDEN]
        new["pivot_default_hidden_metric_ids"] = hidden
        chart["params"] = json.dumps(new, ensure_ascii=False)
        context = (
            json.loads(chart["query_context"]) if chart.get("query_context") else {}
        )
        form = context.get("form_data", old)
        form = rename_fields(form)
        for key in ["metrics", "column_config", "pivot_default_hidden_metric_ids"]:
            form[key] = copy.deepcopy(new[key])
        chart["context_form_data"] = form
    default = {
        "version": 1,
        "ordered_metric_ids": [metric_id(m) for m in metrics],
        "hidden_metric_ids": hidden,
        "frozen_column_count": 0,
        "frozen_column_key": None,
    }
    return metrics, aliases, removed, default


def align_library(
    row: dict[str, Any],
    aliases: dict[str, str],
    removed: set[str],
    default: dict[str, Any],
) -> None:
    library = json.loads(row["layout_json"])
    if library.get("version") != 2:
        library = remap_layout(library, aliases, removed)
    else:
        for template in library["templates"]:
            template["layout"] = remap_layout(template["layout"], aliases, removed)
        library["defaults"] = {
            k: remap_layout(v, aliases, removed)
            for k, v in library.get("defaults", {}).items()
        }
        if library.get("legacy_layout"):
            library["legacy_layout"] = remap_layout(
                library["legacy_layout"], aliases, removed
            )
        for chart_id, selection in library.get("selections", {}).items():
            if selection == "system-default":
                library["defaults"][chart_id] = copy.deepcopy(default)
            elif isinstance(selection, int):
                template = next(
                    (t for t in library["templates"] if t["slot"] == selection),
                    None,
                )
                if template:
                    library["defaults"][chart_id] = copy.deepcopy(template["layout"])
    row["layout_json"] = json.dumps(library, ensure_ascii=False)


def prepare(snapshot: dict[str, Any]) -> dict[str, Any]:
    result = copy.deepcopy(snapshot)
    summary = []
    for board, canonical_id in BOARDS.items():
        charts = [c for c in result["charts"] if c["dashboard_id"] == board]
        metrics, aliases, removed, default = align_charts(charts, canonical_id)
        for row in result["libraries"]:
            if row["dashboard_id"] == board:
                align_library(row, aliases, removed, default)
        for row in result["legacy"]:
            if row["dashboard_id"] == board:
                row["layout_json"] = json.dumps(
                    remap_layout(json.loads(row["layout_json"]), aliases, removed),
                    ensure_ascii=False,
                )
        summary.append(
            {
                "dashboard": board,
                "charts": [c["id"] for c in charts],
                "metric_count": len(metrics),
                "default_visible_count": len(metrics)
                - len(default["hidden_metric_ids"]),
                "fields": [label(m) for m in metrics],
                "alias_count": len(aliases),
                "removed_ids": sorted(removed),
            }
        )
    return {"after": result, "summary": summary}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("plan", type=Path)
    args = parser.parse_args()
    plan = prepare(json.loads(args.snapshot.read_text()))
    args.plan.write_text(json.dumps(plan, ensure_ascii=False, indent=2))
    print(json.dumps(plan["summary"], ensure_ascii=False))
