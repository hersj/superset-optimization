<!--
Licensed to the Apache Software Foundation (ASF) under one
or more contributor license agreements.  See the NOTICE file
distributed with this work for additional information
regarding copyright ownership.  The ASF licenses this file
to you under the Apache License, Version 2.0 (the
"License"); you may not use this file except in compliance
with the License.  You may obtain a copy of the License at

  http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing,
software distributed under the License is distributed on an
"AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
KIND, either express or implied.  See the License for the
specific language governing permissions and limitations
under the License.
-->

## @superset-ui/plugin-chart-echarts

[![Version](https://img.shields.io/npm/v/@superset-ui/plugin-chart-echarts.svg?style=flat)](https://www.npmjs.com/package/@superset-ui/plugin-chart-echarts)
[![Libraries.io](https://img.shields.io/librariesio/release/npm/%40superset-ui%2Fplugin-chart-echarts?style=flat)](https://libraries.io/npm/@superset-ui%2Fplugin-chart-echarts)

This plugin provides Echarts viz plugins for Superset:

- Timeseries Chart (combined line, area bar with support for predictive analytics)
- Pie Chart

### 指标与 SKU 批量选择

选择面板中的「全选结果」「取消结果」「反选结果」统一只作用于当前搜索命中项；搜索为空时作用于全部项目。面板同时显示命中数量和已选数量，未命中的选择保持不变，结果为空时禁用批量按钮。每次选择沿用原图例更新及个人选择保存链路，完整名称、不同 SKU 和历史分组的标识不变。

### Usage

Configure `key`, which can be any `string`, and register the plugin. This `key` will be used to
lookup this chart throughout the app.

```js
import {
  EchartsTimeseriesChartPlugin,
  EchartsPieChartPlugin,
} from '@superset-ui/plugin-chart-echarts';

new EchartsTimeseriesChartPlugin().configure({ key: 'echarts-ts' }).register();
new EchartsPieChartPlugin().configure({ key: 'pie' }).register();
```

Then use it via `SuperChart`. See
[storybook](https://apache-superset.github.io/superset-ui/?selectedKind=chart-plugins-plugin-chart-echarts)
for more details.

### Bar chart with two categorical axes

In the existing Bar Chart, select **X-axis**, **Y 轴（分类维度）**, and one or
more metrics. Selecting the Y dimension places a small bar at each X/Y
intersection. For example, use month on X and shop on Y to compare monthly
sales by shop. Clearing the Y dimension restores the ordinary bar chart.

Each metric shares a zero-based scale across the chart. Negative bars extend
below zero (or left for horizontal bars), while missing combinations stay
empty. Hover for both dimensions and the metric value; click a bar to filter
both dimensions, or open its context menu to view the matching records.
The matrix uses one existing aggregated query, including configured comparisons.

```js
<SuperChart
  chartType="echarts-ts"
  width={600}
  height={600}
  formData={...}
  queriesData={[{
    data: {...},
  }]}
/>
```

### Optional bar row filtering

For ECharts Timeseries Bar, saved `form_data.hide_zero_rows: true` hides a
category only when the metric values in the current and all compared periods
are zero, null, or undefined. Use `form_data.hide_null_rows: true` instead for
ratios: it hides only rows with no non-null metric value in any period and
preserves valid 0%. These become `hideZeroRows` and `hideNullRows` in chart props.
Filtering runs after backend comparison data is merged and does not change SQL
or query results. With neither flag set, rendering is unchanged.

### Optional missing-value display

For Timeseries and Mixed Timeseries, saved `form_data.null_value: "待更新"`
(`nullValue` in chart props) keeps missing metric values as gaps instead of filling
stack neighbors with zero. Tooltips display the text for missing observations and
an all-missing total; numeric zero, negative values and metric formats are preserved.
Only configure charts where NULL means pending data. Without the setting, existing
charts keep their behavior. Stream stacking retains its existing ECharts workaround.

### Custom ECharts options

For Timeseries and Mixed Timeseries, object overrides such as
`yAxis: { axisLabel: { fontSize: 13 } }` apply to every generated axis, preserving
primary and secondary axis references. Array overrides merge by index, allowing
different styles for individual axes or series while keeping remaining entries.
