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
import { QueryFormData } from '@superset-ui/core';
import buildQuery from './buildQuery';

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-10-29T10:00:00+08:00'));
});
afterEach(() => jest.useRealTimers());

const formData: QueryFormData = {
  datasource: '184__table',
  viz_type: 'filter_custom_time',
  groupby: ['biz_day'],
  calendarStartDate: '2022-01-01',
};

test('requests one maximum date within the existing business safety boundary', () => {
  const context = buildQuery(formData);
  expect(context.datasource).toEqual({ id: 184, type: 'table' });
  expect(context.queries).toHaveLength(1);
  expect(context.queries[0]).toEqual(
    expect.objectContaining({
      columns: [],
      granularity: 'biz_day',
      time_range: '2022-01-01 : 2026-10-28',
      row_limit: 1,
      is_timeseries: false,
      metrics: [
        expect.objectContaining({
          aggregate: 'MAX',
          expressionType: 'SIMPLE',
          column: expect.objectContaining({ column_name: 'biz_day' }),
          label: 'latest_date',
        }),
      ],
      filters: [
        {
          col: 'biz_day',
          op: 'TEMPORAL_RANGE',
          val: '2022-01-01 : 2026-10-28',
        },
      ],
      post_processing: [],
      time_offsets: [],
    }),
  );
});

test('selected current and history periods cannot trap discovery in an older date', () => {
  const context = buildQuery({
    ...formData,
    time_range: '2026-08-01 : 2026-09-01',
    time_compare: ['1 year ago'],
    extra_form_data: {
      time_range: '2026-08-01 : 2026-09-01',
      filters: [{ col: 'brand', op: 'IN', val: ['Selected brand'] }],
    },
    custom_form_data: {
      custom_period_comparison: {
        currentTimeRange: '2026-08-01 : 2026-09-01',
        comparisonTimeRange: '2025-08-01 : 2025-09-01',
      },
    },
  });
  expect(context.queries[0].time_range).toBe('2022-01-01 : 2026-10-28');
  expect(context.queries[0].filters).toEqual([
    { col: 'biz_day', op: 'TEMPORAL_RANGE', val: '2022-01-01 : 2026-10-28' },
  ]);
  expect(context.queries[0].time_offsets).toEqual([]);
});

test('keeps configured source restrictions and the explicit same-day cap', () => {
  const context = buildQuery({
    ...formData,
    dataLagDays: 0,
    calendarStartDate: '2024-01-01',
    adhoc_filters: [
      {
        clause: 'WHERE',
        expressionType: 'SIMPLE',
        subject: 'is_published',
        operator: '==',
        comparator: true,
      },
    ],
  });
  expect(context.queries[0].filters).toEqual([
    { col: 'is_published', op: '==', val: true },
    { col: 'biz_day', op: 'TEMPORAL_RANGE', val: '2024-01-01 : 2026-10-30' },
  ]);
});

test('does not issue a full-table query when no date column is bound', () => {
  expect(buildQuery({ ...formData, groupby: [] }).queries).toEqual([]);
});
