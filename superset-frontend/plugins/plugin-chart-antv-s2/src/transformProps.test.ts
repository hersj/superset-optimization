/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
import { ChartProps, QueryFormData } from '@superset-ui/core';
import { supersetTheme } from '@apache-superset/core/theme';
import transformProps from './transformProps';
import buildQuery from '../../plugin-chart-pivot-table/src/plugin/buildQuery';

const formData = {
  viz_type: 'antv_s2_pivot',
  datasource: '184__table',
  groupbyRows: ['lt'],
  groupbyColumns: [],
  metrics: ['sales'],
  aggregateFunction: 'Sum',
  valueFormat: ',.2f',
  row_limit: 100,
};
function props(data: Record<string, unknown>[]) {
  return new ChartProps<QueryFormData>({
    formData,
    width: 800,
    height: 500,
    queriesData: [{ data, colnames: ['lt', 'sales'], coltypes: [1, 0] }],
    filterState: { selectedFilters: {} },
    theme: supersetTheme,
    datasource: { verboseMap: { lt: 'LT' }, columnFormats: {} },
  });
}

test('preserves missing values, zero, and database-computed rates', () => {
  const input = [
    { lt: 'A', sales: null },
    { lt: 'B', sales: 0 },
    { lt: 'C', sales: 0.125 },
  ];
  const result = transformProps(props(input));
  expect(result.dataConfig.data).toEqual(input);
  const format = result.dataConfig.meta!.find(
    m => m.field === 'sales',
  )!.formatter!;
  expect(format(null)).toBe('—');
  expect(format(0)).toBe('0.00');
  expect(result.dataConfig.fields.rows).toEqual(['lt']);
});

test('queries both row and column dimensions through the existing pivot query', () => {
  const context = buildQuery({
    ...formData,
    groupbyColumns: ['country'],
    width: 800,
    height: 500,
    margin: 0,
  } as Parameters<typeof buildQuery>[0]);
  expect(context.queries).toHaveLength(1);
  expect(context.queries[0].columns).toEqual(['country', 'lt']);
});

test('keeps custom comparison missing-side semantics', () => {
  const base = props([{ lt: 'A', sales: 12 }]);
  const comparison = new ChartProps<QueryFormData>({
    ...base,
    formData: {
      ...formData,
      extra_form_data: {
        custom_form_data: {
          custom_period_comparison: {
            currentTimeRange: '2026-10-01 : 2026-10-03',
            comparisonTimeRange: '2026-09-01 : 2026-09-03',
            timeColumn: 'biz_day',
          },
        },
      },
    },
    queriesData: [
      {
        data: [{ lt: 'A', sales: 12 }],
        colnames: ['lt', 'sales'],
        coltypes: [1, 0],
      },
      {
        data: [
          { lt: 'A', sales: 10 },
          { lt: 'B', sales: 20 },
        ],
        colnames: ['lt', 'sales'],
        coltypes: [1, 0],
      },
    ],
    datasource: {
      verboseMap: {},
      columnFormats: {},
      metrics: [{ metric_name: 'sales', expression: 'SUM(sales)' }],
    },
    theme: supersetTheme,
  });
  const result = transformProps(comparison);
  const rows = result.dataConfig.data!;
  expect(rows.find(r => r.lt === 'A' && r.期间对比 === '差额')?.sales).toBe(2);
  expect(
    rows.find(r => r.lt === 'B' && r.期间对比 === '当前值')?.sales,
  ).toBeNull();
});

test('applies ownState pivot_table_metric_layout to reorder and hide S2 pivot metrics', () => {
  const multiMetricFormData = {
    ...formData,
    metrics: ['sales', 'profit', 'orders'],
  };
  const s2Props = new ChartProps<QueryFormData>({
    formData: multiMetricFormData,
    width: 800,
    height: 500,
    queriesData: [
      {
        data: [{ lt: 'A', sales: 100, profit: 30, orders: 10 }],
        colnames: ['lt', 'sales', 'profit', 'orders'],
        coltypes: [1, 0, 0, 0],
      },
    ],
    filterState: { selectedFilters: {} },
    ownState: {
      pivot_table_metric_layout: {
        version: 1,
        ordered_metric_ids: ['orders', 'sales', 'profit'],
        hidden_metric_ids: ['profit'],
      },
      pivot_table_metric_layout_scope: 'dashboard',
    },
    theme: supersetTheme,
    datasource: { verboseMap: { lt: 'LT' }, columnFormats: {} },
  });
  const result = transformProps(s2Props);
  expect(result.dataConfig.fields.values).toEqual(['orders', 'sales']);
});
