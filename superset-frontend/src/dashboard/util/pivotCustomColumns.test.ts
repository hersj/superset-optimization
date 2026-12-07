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
import { VizType } from '@superset-ui/core';
import {
  extractChartDatasourceId,
  findNewUnseenMetricIds,
  isTemplateCompatibleWithMetrics,
  supportsPivotCustomColumns,
} from './pivotCustomColumns';

test('supportsPivotCustomColumns enables pivot_table_v2 and antv_s2_pivot only', () => {
  expect(supportsPivotCustomColumns(VizType.PivotTable)).toBe(true);
  expect(supportsPivotCustomColumns('antv_s2_pivot')).toBe(true);
  expect(supportsPivotCustomColumns(VizType.Table)).toBe(false);
  expect(supportsPivotCustomColumns('echarts_timeseries_line')).toBe(false);
  expect(supportsPivotCustomColumns(undefined)).toBe(false);
});

test('extractChartDatasourceId parses datasource strings and numeric ids', () => {
  expect(extractChartDatasourceId('184__table')).toBe('184');
  expect(extractChartDatasourceId(undefined, 244)).toBe('244');
  expect(extractChartDatasourceId('244__table', 184)).toBe('184');
  expect(extractChartDatasourceId('invalid__table')).toBeNull();
  expect(extractChartDatasourceId(null, null)).toBeNull();
});

test('isTemplateCompatibleWithMetrics detects overlap and filters disjoint charts on same dataset', () => {
  const template = {
    slot: 1 as const,
    name: '差评视图',
    is_default: false,
    layout: {
      version: 1,
      ordered_metric_ids: ['review_cnt', 'bad_review_rate'],
      hidden_metric_ids: [],
    },
  };
  expect(
    isTemplateCompatibleWithMetrics(template, [
      'review_cnt',
      'bad_review_rate',
      'return_rate',
    ]),
  ).toBe(true);
  expect(
    isTemplateCompatibleWithMetrics(template, ['sales', 'profit']),
  ).toBe(false);
});

test('findNewUnseenMetricIds detects newly added chart metrics absent from saved layout', () => {
  const layout = {
    version: 1,
    ordered_metric_ids: ['sales', 'profit'],
    hidden_metric_ids: ['profit'],
  };
  expect(
    findNewUnseenMetricIds(['sales', 'profit', 'acos', 'roas'], layout),
  ).toEqual(['acos', 'roas']);
  expect(findNewUnseenMetricIds(['sales', 'profit'], layout)).toEqual([]);
  expect(findNewUnseenMetricIds(['sales', 'profit'], null)).toEqual([]);
});
