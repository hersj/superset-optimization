/*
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

import {
  getPivotRatioConfiguration,
  PIVOT_RATIO_DENOMINATOR_FIELD,
  PIVOT_RATIO_NUMERATOR_FIELD,
  unpivotPivotTableData,
} from '../../src/plugin/pivotRatioMetrics';

test('reuses one helper when the same SQL appears in numerator and denominator roles', () => {
  const configuration = getPivotRatioConfiguration({
    rate1: {
      pivotRatioNumerator: 'SUM(shared_value)',
      pivotRatioDenominator: 'SUM(sales)',
    },
    rate2: {
      pivotRatioNumerator: 'SUM(cost)',
      pivotRatioDenominator: 'SUM(shared_value)',
    },
  });

  expect(
    configuration.helperMetrics.filter(
      metric => metric.sqlExpression === 'SUM(shared_value)',
    ),
  ).toHaveLength(1);
  expect(configuration.metricRatioComponents.rate2.denominatorLabel).toBe(
    configuration.metricRatioComponents.rate1.numeratorLabel,
  );
});

test('keeps a ratio row when its displayed value is null so components reach totals', () => {
  const result = unpivotPivotTableData(
    [
      {
        period: '2026-01',
        rate: null,
        sales: 10,
        shipped: 0,
        ordinary: null,
      },
      {
        period: '2026-02',
        rate: 0.2,
        sales: 20,
        shipped: 100,
        ordinary: 5,
      },
    ],
    ['rate', 'ordinary'],
    {
      rate: {
        numeratorLabel: 'sales',
        denominatorLabel: 'shipped',
      },
    },
    'Metric',
  );

  expect(result).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        period: '2026-01',
        Metric: 'rate',
        value: null,
        [PIVOT_RATIO_NUMERATOR_FIELD]: 10,
        [PIVOT_RATIO_DENOMINATOR_FIELD]: 0,
      }),
    ]),
  );
  expect(result).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        period: '2026-01',
        Metric: 'ordinary',
      }),
    ]),
  );
});

test('calendar averages request a separate full-selection denominator and keep helper labels unique', () => {
  const configuration = getPivotRatioConfiguration({
    daily: {
      pivotRatioNumerator: 'SUM(shipped)',
      pivotRatioDenominator: 'bucket_days',
      pivotRatioTotalDenominator: 'selected_days',
    },
  });
  expect(
    new Set(configuration.helperMetrics.map(metric => metric.label)).size,
  ).toBe(3);
  const ratio = configuration.metricRatioComponents.daily;
  const totalLabel = ratio.totalDenominatorLabel as string;
  expect(totalLabel).toBe('__pivot_ratio_total_0');
  const records = unpivotPivotTableData(
    [
      {
        daily: 5,
        [ratio.numeratorLabel]: 10,
        [ratio.denominatorLabel]: 2,
        [totalLabel]: 7,
      },
    ],
    ['daily'],
    configuration.metricRatioComponents,
    'Metric',
    undefined,
    'date',
  );
  expect(records[0]).toEqual(
    expect.objectContaining({
      __pivotRatioTotalDays: 7,
      __pivotRatioCalendarColumn: 'date',
    }),
  );
});

test('calendar count records retain the same full-selection days as daily averages', () => {
  const records = unpivotPivotTableData(
    [
      {
        date: '2026-10-02',
        days: 1,
        daily: 10,
        units: 10,
        bucket: 1,
        total: 2,
      },
    ],
    ['daily', 'days'],
    {
      daily: {
        numeratorLabel: 'units',
        denominatorLabel: 'bucket',
        totalDenominatorLabel: 'total',
      },
    },
    'Metric',
    undefined,
    'date',
  );
  expect(records.find(record => record.Metric === 'days')).toEqual(
    expect.objectContaining({
      value: 1,
      __pivotRatioTotalDays: 2,
      __pivotRatioCalendarColumn: 'date',
    }),
  );
});

test('keeps canonical helper aliases stable when earlier ratio metrics are hidden', () => {
  const columnConfig = {
    rate1: {
      pivotRatioNumerator: 'SUM(cost1)',
      pivotRatioDenominator: 'SUM(sales)',
    },
    rate2: {
      pivotRatioNumerator: 'SUM(cost2)',
      pivotRatioDenominator: 'SUM(sales)',
    },
  };
  const full = getPivotRatioConfiguration(columnConfig, ['rate1', 'rate2']);
  const pruned = getPivotRatioConfiguration(
    columnConfig,
    ['rate2'],
    ['rate1', 'rate2'],
  );
  expect(pruned.metricRatioComponents.rate2).toEqual(
    full.metricRatioComponents.rate2,
  );
  expect(pruned.helperMetrics.map(m => m.sqlExpression)).toEqual([
    'SUM(cost2)',
    'SUM(sales)',
  ]);
});
