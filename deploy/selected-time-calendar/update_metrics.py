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
"""Update audited daily-average and selected-day growth SQL in profit charts."""

import argparse
from pathlib import Path
from typing import Any

from superset.utils import json

CHARTS = {
    651: 98,
    755: 98,
    759: 98,
    763: 98,
    766: 98,
    774: 98,
    807: 184,
    808: 184,
    809: 184,
    810: 184,
    811: 184,
}
TEMPLATE = Path(__file__).with_name("calendar_days.sql")


def growth_replacements(data: dict[str, Any]) -> dict[str, str]:
    current = (
        "SUM(CASE WHEN {{ comparison.current }} "
        "THEN COALESCE(shipped_num,0) ELSE 0 END)"
    )
    previous = (
        "SUM(CASE WHEN {{ comparison.previous }} "
        "THEN COALESCE(shipped_num,0) ELSE 0 END)"
    )
    growth = next(metric for metric in data["metrics"] if metric["label"] == "销量增量")
    expressions = [(growth["sqlExpression"], current + " - " + previous)]
    for flt in data["adhoc_filters"]:
        if flt.get("expressionType") != "SQL":
            continue
        if flt["clause"] == "WHERE":
            new = "kk_sku IS NOT NULL AND NULLIF(btrim(kk_sku),'') IS NOT NULL"
        else:
            new = (
                "COUNT(DISTINCT earliest_ship_date)=2*{{ comparison.days }} AND "
                + previous
                + ">=20 AND "
                + current
                + ">"
                + previous
            )
        expressions.append((flt["sqlExpression"], new))
    assert len(expressions) == 3, 774
    prefix = (
        "{% set comparison = "
        "get_selected_day_comparison('earliest_ship_date') %}"
        "{% if comparison is not none %}"
    )
    replacements = {}
    for old, new in expressions:
        assert "get_time_filter" in old
        if old.startswith(prefix):
            original = old.split("{% else %}", 1)[1][: -len("{% endif %}")]
            replacements[original] = old
        else:
            replacements[old] = prefix + new + "{% else %}" + old + "{% endif %}"
    return replacements


def replace_sql_copies(value: Any, replacements: dict[str, str]) -> Any:
    if isinstance(value, dict):
        return {
            key: replace_sql_copies(item, replacements) for key, item in value.items()
        }
    if isinstance(value, list):
        return [replace_sql_copies(item, replacements) for item in value]
    if isinstance(value, str):
        for old, new in replacements.items():
            if new not in value:
                value = value.replace(old, new)
    return value


def rewrite(chart_id: int, params: str, query_context: str) -> tuple[str, str]:
    """Update embedded SQL copies and calendar totals, preserving other controls."""
    data = json.loads(params)
    replacements = {}
    if chart_id == 774:
        replacements = growth_replacements(data)
    else:
        column = "biz_day" if CHARTS[chart_id] == 184 else "earliest_ship_date"
        days = TEMPLATE.read_text().replace("__TIME_COLUMN__", column)
        numerator = "SUM(COALESCE(shipped_num, 0))::numeric / (" + days + ")"
        for metric in (
            m
            for m in data["metrics"]
            if isinstance(m, dict) and m.get("label") in ("日均销量", "计算天数")
        ):
            old = metric["sqlExpression"]
            assert "get_time_filter" in old, (chart_id, metric["label"])
            replacements[old] = numerator if metric["label"] == "日均销量" else days
        assert len(replacements) == 2, chart_id

    updated, context = (
        replace_sql_copies(data, replacements),
        replace_sql_copies(json.loads(query_context), replacements),
    )
    if chart_id != 774:
        daily = updated.setdefault("column_config", {}).setdefault("日均销量", {})
        daily.setdefault("pivotRatioNumerator", "SUM(COALESCE(shipped_num, 0))")
        daily["pivotRatioDenominator"] = days
        daily["pivotRatioTotalDenominator"] = (
            "{% set total_calendar_days = true %}" + days
        )
        updated["column_config"].setdefault("计算天数", {})[
            "pivotAggregateFunction"
        ] = "Calendar days"
        active = {m["label"] if isinstance(m, dict) else m for m in updated["metrics"]}
        ratios = [
            name
            for name, config in updated["column_config"].items()
            if name in active
            and (config.get("pivotRatioNumerator") or "").strip()
            and (config.get("pivotRatioDenominator") or "").strip()
        ]
        label = "__pivot_ratio_total_" + str(ratios.index("日均销量"))
        helper = {
            "expressionType": "SQL",
            "hasCustomLabel": True,
            "label": label,
            "sqlExpression": daily["pivotRatioTotalDenominator"].strip(),
        }
        for query in context.get("queries", []):
            query["metrics"] = [
                m
                for m in query["metrics"]
                if not (isinstance(m, dict) and m.get("label") == label)
            ] + [helper]
        if context.get("form_data"):
            context["form_data"]["column_config"] = updated["column_config"]
    return json.dumps(updated), json.dumps(context)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("baseline", type=Path)
    parser.add_argument("readback", type=Path)
    args = parser.parse_args()
    baseline = json.loads(args.baseline.read_text())
    assert {row["id"] for row in baseline} == CHARTS.keys()
    from superset.app import create_app  # pylint: disable=import-outside-toplevel

    app = create_app()
    with app.app_context():
        from sqlalchemy import text  # pylint: disable=import-outside-toplevel
        from sqlalchemy.orm import lazyload  # pylint: disable=import-outside-toplevel

        from superset import db  # pylint: disable=import-outside-toplevel
        from superset.models.slice import (
            Slice,  # pylint: disable=import-outside-toplevel
        )

        db.session.execute(text("SET LOCAL lock_timeout='2s'"))
        # PostgreSQL cannot lock the DISTINCT subquery used by eager loaders.
        charts = {
            chart.id: chart
            for chart in db.session.query(Slice)
            .options(lazyload("*"))
            .filter(Slice.id.in_(CHARTS))
            .with_for_update()
            .all()
        }
        for row in baseline:
            chart = charts[row["id"]]
            assert chart.datasource_id == CHARTS[chart.id]
            assert chart.params == row["params"], chart.id
            assert chart.query_context == row["query_context"], chart.id
            chart.params, chart.query_context = rewrite(
                chart.id, chart.params, chart.query_context
            )
        expected = {
            chart.id: (chart.params, chart.query_context) for chart in charts.values()
        }
        db.session.commit()
        db.session.expire_all()
        result = [
            {
                "id": row["id"],
                "params": db.session.get(Slice, row["id"]).params,
                "query_context": db.session.get(Slice, row["id"]).query_context,
            }
            for row in baseline
        ]
        assert all(
            (row["params"], row["query_context"]) == expected[row["id"]]
            for row in result
        )
        args.readback.write_text(json.dumps(result))
        print("Updated charts:", ", ".join(str(row["id"]) for row in result))


if __name__ == "__main__":
    main()
