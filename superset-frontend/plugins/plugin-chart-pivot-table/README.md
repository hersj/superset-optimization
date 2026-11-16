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

## @superset-ui/plugin-chart-pivot-table

[![Version](https://img.shields.io/npm/v/@superset-ui/plugin-chart-pivot-table.svg?style=flat)](https://www.npmjs.com/package/@superset-ui/plugin-chart-pivot-table)
[![Libraries.io](https://img.shields.io/librariesio/release/npm/%40superset-ui%2Fplugin-chart-pivot-table?style=flat)](https://libraries.io/npm/@superset-ui%2Fplugin-chart-pivot-table)

This plugin provides Pivot Table for Superset.

If you change the logic of this plugin, please update
[`pivot_table`](https://github.com/apache/superset/blob/master/superset/charts/post_processing.py).

### Usage

Configure `key`, which can be any `string`, and register the plugin. This `key` will be used to
lookup this chart throughout the app.

```js
import PivotTableChartPlugin from '@superset-ui/plugin-chart-pivot-table';

new PivotTableChartPlugin().configure({ key: 'pivot-table-v2' }).register();
```

Then use it via `SuperChart`. See
[storybook](https://apache-superset.github.io/superset-ui/?selectedKind=plugin-chart-pivot-table)
for more details.

```js
<SuperChart
  chartType="pivot-table-v2"
  width={600}
  height={600}
  formData={...}
  queriesData={[{
    data: {...},
  }]}
/>
```

Sticky headers and bottom totals paint above frozen body cells, including the merged
total label when the freeze boundary falls inside it.

Charts with more than 200 visible row keys render only the rows near the scroll
viewport. Aggregation, sorting, subtotals, and totals still use the complete query
result. Merged row labels repeat at the rendered window boundary. This reduces
DOM work; it does not reduce the query payload or the aggregation input.

Set the optional saved `form_data.pivot_null_value` to `"待更新"` (or `"—"`) to
display null and undefined metric values with that text. It becomes `pivotNullValue`
in chart props. Configured charts retain NULL metric records so rows, columns and
totals remain visible in both table and S2. Their Sum ignores NULL inputs and returns
NULL when all inputs are missing, matching SQL SUM; real zero remains zero. Numeric
formats, currency formats and ratio aggregation are unchanged. Omitting the setting
preserves the existing behavior.

### File structure generated

```
├── package.json
├── README.md
├── tsconfig.json
├── src
│   ├── PivotTableChart.tsx
│   ├── images
│   │   └── thumbnail.png
│   ├── index.ts
│   ├── plugin
│   │   ├── buildQuery.ts
│   │   ├── controlPanel.ts
│   │   ├── index.ts
│   │   └── transformProps.ts
│   └── types.ts
├── test
│   └── index.test.ts
└── types
    └── external.d.ts
```
