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
"""Create the isolated chart showcase; existing dashboards and RLS are not changed.

Run with ``superset shell`` context or directly in the deployed container.
Without --apply this only prints the proposed metadata. Uses dataset 184's
existing V3 metric expressions, including their NULL and calendar semantics.
"""

import argparse
import copy
import json

from superset.app import create_app

SLUG = "chart-extensions-610"
MARKER = "chart-extensions-610-v1"
parser = argparse.ArgumentParser()
parser.add_argument("--apply", action="store_true")
parser.add_argument("--publish", action="store_true")
parser.add_argument("--metadata-database", required=True)
args = parser.parse_args()
app = create_app()
with app.app_context():
    from superset import db
    from superset.models.dashboard import Dashboard
    from superset.models.slice import Slice

    assert db.engine.url.database == args.metadata_database

    source = db.session.query(Dashboard).filter_by(id=86).one()
    source_chart = next(s for s in source.slices if s.datasource_id == 184)
    base = json.loads(source_chart.params)
    metrics = {m["label"]: m for m in base["metrics"] if isinstance(m, dict)}
    names = ["配送销售额", "配送商品数", "日均销量", "毛利润", "毛利率"]
    assert all(name in metrics for name in names)
    common = {
        "datasource": "184__table",
        "granularity_sqla": "biz_day",
        "time_range": "Last week",
        "time_grain_sqla": "P1D",
        "row_limit": 2000,
        "adhoc_filters": [],
        "color_scheme": "supersetColors",
    }

    def selected(labels):
        return [copy.deepcopy(metrics[label]) for label in labels]

    card_metrics = selected(names)
    percentage = card_metrics[-1]
    percentage["label"] = "毛利率百分数"
    percentage["sqlExpression"] = (
        "ROUND((" + percentage["sqlExpression"] + ") * 100, 2)"
    )
    cells = []
    for name in names:
        field = "毛利率百分数" if name == "毛利率" else name
        value = (
            "{{#if (eq ["
            + field
            + "] null)}}—{{else}}{{formatNumber ["
            + field
            + '] "en-US"}}'
            + ("%" if name == "毛利率" else "")
            + "{{/if}}"
        )
        cells.append("**" + value + "**")
    template = (
        "| " + " | ".join(names) + " |\n"
        "| " + " | ".join(["---"] * len(names)) + " |\n"
        "{{#each data}}| " + " | ".join(cells) + " |\n{{/each}}"
    )
    specs = [
        (
            "指标总览",
            "handlebars",
            {
                "groupby": [],
                "metrics": card_metrics,
                "handlebarsTemplate": template,
                "styleTemplate": "",
            },
        ),
        (
            "AntV S2｜经营透视",
            "antv_s2_pivot",
            {
                "groupbyRows": ["lt"],
                "groupbyColumns": ["biz_day"],
                "metrics": selected(["配送销售额", "配送商品数", "毛利润", "毛利率"]),
                "metricsLayout": "COLUMNS",
                "aggregateFunction": "Sum",
                "valueFormat": ",.2f",
                "column_config": {"毛利率": {"d3NumberFormat": ".1%"}},
                "date_format": "%m-%d",
                "rowTotals": False,
                "colTotals": False,
                "rowSubTotals": False,
                "colSubTotals": False,
            },
        ),
        (
            "LT毛利润贡献｜Top 20",
            "waterfall",
            {
                "x_axis": "lt",
                "groupby": [],
                "metric": copy.deepcopy(metrics["毛利润"]),
                "row_limit": 20,
                "show_total": True,
                "total_label": "所示LT合计",
                "increase_label": "增加",
                "decrease_label": "减少",
                "y_axis_format": ",.0f",
                "show_value": False,
                "x_axis_label_rotation": 30,
            },
        ),
        (
            "SKU经营分布",
            "bubble_v2",
            {
                "series": "lt",
                "entity": "kk_sku",
                "x": copy.deepcopy(metrics["日均销量"]),
                "y": copy.deepcopy(metrics["毛利率"]),
                "size": copy.deepcopy(metrics["配送销售额"]),
                "row_limit": 50,
                "x_axis_label": "日均销量",
                "y_axis_label": "毛利率",
                "xAxisFormat": ",.1f",
                "y_axis_format": ".1%",
                "max_bubble_size": 36,
                "tooltipSizeFormat": ",.2f",
                "show_legend": False,
                "opacity": 0.7,
            },
        ),
        (
            "LT每日毛利率",
            "heatmap_v2",
            {
                "x_axis": "biz_day",
                "groupby": ["lt"],
                "metric": copy.deepcopy(metrics["毛利率"]),
                "normalize_across": "heatmap",
                "x_axis_time_format": "%m-%d",
                "y_axis_format": ".1%",
                "value_format": ".1%",
                "linear_color_scheme": "blue_white_yellow",
                "show_legend": True,
            },
        ),
    ]
    existing = db.session.query(Dashboard).filter_by(slug=SLUG).one_or_none()
    if existing:
        assert (
            json.loads(existing.json_metadata or "{}").get("feature_showcase") == MARKER
        )
    proposal = {
        "slug": SLUG,
        "dataset_id": 184,
        "charts": [{"name": n, "type": v} for n, v, _ in specs],
    }
    if not args.apply:
        print("SHOWCASE_PLAN " + json.dumps(proposal, ensure_ascii=False))
        db.session.rollback()
    else:
        dashboard = existing or Dashboard(
            dashboard_title="图表增强示例｜配送口径",
            slug=SLUG,
            published=False,
            owners=list(source.owners),
        )
        db.session.add(dashboard)
        db.session.flush()
        existing_charts = {s.slice_name: s for s in dashboard.slices}
        charts = []
        for name, viz_type, extra in specs:
            chart = existing_charts.get(name) or Slice(
                slice_name=name,
                datasource_id=184,
                datasource_type="table",
                viz_type=viz_type,
                owners=list(source_chart.owners),
            )
            chart.params = json.dumps(
                {**common, "viz_type": viz_type, **extra}, ensure_ascii=False
            )
            chart.viz_type = viz_type
            db.session.add(chart)
            charts.append(chart)
        db.session.flush()
        dashboard.slices = charts
        ids = [s.id for s in charts]
        selector = f"#chart-id-{ids[0]}"
        dashboard.css = (
            selector
            + " table{width:100%;table-layout:fixed;border-collapse:separate}"
            + selector
            + " th{border:0;text-align:left;font-size:13px;"
            "font-weight:500;padding:12px 12px 4px}"
            + selector
            + " td{border:0;text-align:left;font-size:24px;"
            "padding:4px 12px 16px;font-variant-numeric:tabular-nums}"
        )
        position = {
            "DASHBOARD_VERSION_KEY": "v2",
            "ROOT_ID": {"id": "ROOT_ID", "type": "ROOT", "children": ["GRID_ID"]},
            "GRID_ID": {"id": "GRID_ID", "type": "GRID", "children": []},
        }
        for row_index, (indexes, height) in enumerate(
            [([0], 24), ([1], 58), ([2, 3], 48), ([4], 48)]
        ):
            row_id = f"ROW-showcase-{row_index}"
            position["GRID_ID"]["children"].append(row_id)
            position[row_id] = {
                "id": row_id,
                "type": "ROW",
                "children": [],
                "parents": ["ROOT_ID", "GRID_ID"],
                "meta": {"background": "BACKGROUND_TRANSPARENT"},
            }
            for index in indexes:
                node = f"CHART-showcase-{index}"
                position[row_id]["children"].append(node)
                position[node] = {
                    "id": node,
                    "type": "CHART",
                    "children": [],
                    "parents": ["ROOT_ID", "GRID_ID", row_id],
                    "meta": {
                        "chartId": ids[index],
                        "width": 12 // len(indexes),
                        "height": height,
                        "sliceName": charts[index].slice_name,
                    },
                }
        source_metadata = json.loads(source.json_metadata or "{}")
        original_time = next(
            f
            for f in source_metadata["native_filter_configuration"]
            if f.get("filterType") == "filter_custom_time"
        )
        time_filter = copy.deepcopy(original_time)
        time_filter.update(
            id="NATIVE_FILTER-showcase-time",
            name="日期",
            chartsInScope=ids,
            scope={"rootPath": ["ROOT_ID"], "excluded": []},
            cascadeParentIds=[],
        )
        time_filter["controlValues"].update(enableCustomComparison=False)
        time_filter["defaultDataMask"] = {
            "extraFormData": {},
            "filterState": {"value": "last_7d"},
        }
        group_id = "CHART_CUSTOMIZATION-showcase-groupby"
        customization = {
            "id": group_id,
            "type": "CHART_CUSTOMIZATION",
            "name": "展示维度",
            "filterType": "chart_customization_dynamic_groupby",
            "targets": [{"datasetId": 184, "column": {"name": "lt"}}],
            "scope": {
                "rootPath": ["ROOT_ID"],
                "excluded": [i for i in ids if i != ids[1]],
            },
            "chartsInScope": [ids[1]],
            "cascadeParentIds": [],
            "defaultDataMask": {
                "extraFormData": {"custom_form_data": {"groupby": ["lt"]}},
                "filterState": {"value": ["lt"], "label": "LT"},
            },
            "controlValues": {"defaultValue": ["lt"], "canSelectMultiple": True},
        }
        dashboard.position_json = json.dumps(position)
        dashboard.json_metadata = json.dumps(
            {
                "feature_showcase": MARKER,
                "native_filter_configuration": [time_filter],
                "chart_customization_config": [customization],
                "color_scheme": source_metadata.get("color_scheme", "supersetColors"),
                "refresh_frequency": 0,
                "cross_filters_enabled": False,
            },
            ensure_ascii=False,
        )
        dashboard.published = args.publish
        db.session.commit()
        print(
            "SHOWCASE_RESULT "
            + json.dumps(
                {
                    **proposal,
                    "dashboard_id": dashboard.id,
                    "chart_ids": ids,
                    "published": dashboard.published,
                },
                ensure_ascii=False,
            )
        )
