import {
  ChartProps,
  mergeCustomPeriodComparisonRows,
  QueryFormData,
} from '@superset-ui/core';
import { GenericDataType } from '@apache-superset/core/common';
import { supersetTheme } from '@apache-superset/core/theme';
import { PivotData, naturalSort } from '../../src/react-pivottable/utilities';
import { applyPivotPersonalSort } from '../../src/react-pivottable/TableRenderers';
import transformProps from '../../src/plugin/transformProps';
import {
  createCustomPeriodAggregator,
  unpivotCustomPeriodData,
  PERIOD_KEY,
  PERIOD_COLUMNS,
  validateCustomPeriodMetrics,
  getPeriodOperation,
} from '../../src/plugin/customPeriodComparison';
import { periodDates } from '../../src/react-pivottable/PeriodComparison';

const formatter = (value: number) => String(value);
const aggregate = (
  operation: string,
  records: Record<string, unknown>[],
  ratio = false,
) => {
  const agg = createCustomPeriodAggregator(formatter, ratio)(
    null,
    [],
    [operation],
  );
  records.forEach(record => agg.push(record));
  return agg;
};

test('aggregates both periods before calculating the total percent', () => {
  const records = [
    { __periodCurrent: 20, __periodComparison: 10 },
    { __periodCurrent: 180, __periodComparison: 90 },
  ];
  expect(aggregate('变化率', records).value()).toBe(1);
  expect(aggregate('差额', records).value()).toBe(100);
  expect(aggregate('当前值', records).value()).toBe(200);
});

test('keeps missing sides null and does not count zero as missing', () => {
  expect(
    aggregate('对比值', [
      { __periodCurrent: 0, __periodComparison: null },
    ]).value(),
  ).toBeNull();
  expect(
    aggregate('当前值', [
      { __periodCurrent: 0, __periodComparison: null },
    ]).value(),
  ).toBe(0);
  expect(
    aggregate('变化率', [
      { __periodCurrent: 10, __periodComparison: 0 },
    ]).value(),
  ).toBeNull();
  expect(
    aggregate('变化率', [
      { __periodCurrent: -50, __periodComparison: -100 },
    ]).value(),
  ).toBe(0.5);
});

test('recalculates each period ratio from components at totals', () => {
  const records = [
    {
      __periodCurrentNum: 10,
      __periodCurrentDen: 100,
      __periodComparisonNum: 20,
      __periodComparisonDen: 100,
    },
    {
      __periodCurrentNum: 90,
      __periodCurrentDen: 300,
      __periodComparisonNum: 40,
      __periodComparisonDen: 200,
    },
  ];
  expect(aggregate('当前值', records, true).value()).toBe(0.25);
  expect(aggregate('对比值', records, true).value()).toBe(0.2);
  expect(aggregate('变化率', records, true).value()).toBeCloseTo(0.25);
});

test('does not sum unlike comparison columns into a meaningless total', () => {
  expect(
    createCustomPeriodAggregator(formatter)(null, [], []).value(),
  ).toBeNull();
});

test('unpivot retains missing rows and original metric identity under four subcolumns', () => {
  const records = unpivotCustomPeriodData(
    [{ shop: 'A', sales: 10, sales__custom_period: null }],
    ['sales'],
    {},
    'Metric',
  );
  expect(records).toHaveLength(4);
  expect(records.map(record => record[PERIOD_KEY])).toEqual(PERIOD_COLUMNS);
  expect(
    records.every(
      record => (record as Record<string, unknown>).Metric === 'sales',
    ),
  ).toBe(true);
  expect(records[0].__periodComparison).toBeNull();
});

test('refuses non-additive and unknown saved metrics instead of guessing totals', () => {
  expect(() =>
    validateCustomPeriodMetrics(
      ['avg_sales'],
      {},
      [{ metric_name: 'avg_sales', expression: 'AVG(sales)' }],
      'Sum',
    ),
  ).toThrow(/不可加/);
  expect(() => validateCustomPeriodMetrics(['unknown'], {}, [], 'Sum')).toThrow(
    /定义/,
  );
  expect(() =>
    validateCustomPeriodMetrics(
      ['sales'],
      {},
      [{ metric_name: 'sales', expression: 'SUM(sales)' }],
      'Average',
    ),
  ).toThrow(/Sum/);
  expect(() =>
    validateCustomPeriodMetrics(
      ['sales'],
      {},
      [{ metric_name: 'sales', expression: 'SUM(sales)' }],
      'Sum',
    ),
  ).not.toThrow();
});

test('accepts ratio components and formats rate differences in percentage points', () => {
  expect(() =>
    validateCustomPeriodMetrics(
      ['rate'],
      {
        rate: {
          pivotRatioNumerator: 'SUM(profit)',
          pivotRatioDenominator: 'SUM(sales)',
        },
      },
      [],
      'Sum',
    ),
  ).not.toThrow();
  const agg = createCustomPeriodAggregator(
    formatter,
    false,
    false,
    true,
  )(null, [], ['差额']);
  agg.push({ __periodCurrent: 0.12, __periodComparison: 0.1 });
  expect(agg.format(agg.value())).toBe('+2.0 个百分点');
});

test('actual PivotData keeps four subcolumns, correct totals, and numeric period order', () => {
  const pivot = new PivotData({
    data: unpivotCustomPeriodData(
      [
        { shop: 'A', sales: 20, sales__custom_period: 10 },
        { shop: 'B', sales: 180, sales__custom_period: 90 },
      ],
      ['sales'],
      {},
      'Metric',
    ),
    rows: ['shop'],
    cols: ['Metric', PERIOD_KEY],
    vals: ['value'],
    aggregatorName: 'Custom period',
    aggregatorsFactory: () => ({
      'Custom period': () => createCustomPeriodAggregator(formatter),
    }),
    customAggregatorNames: { Metric: { sales: 'Custom period' } },
    defaultFormatter: formatter,
  });
  expect(pivot.getAggregator([], ['sales', '变化率']).value()).toBe(1);
  expect(pivot.getAggregator(['A'], ['sales', '当前值']).value()).toBe(20);
  expect(pivot.getAggregator([], []).value()).toBeNull();
  expect(['第14天 · x / y', '第2天 · x / y'].sort(naturalSort)).toEqual([
    '第2天 · x / y',
    '第14天 · x / y',
  ]);
});

test('year-over-year pivot totals include an unmatched historical leap day', () => {
  const rows = mergeCustomPeriodComparisonRows(
    [
      { day: '2025-02-28', sales: 200 },
      { day: '2025-03-01', sales: 300 },
    ],
    [
      { day: '2024-02-28', sales: 20 },
      { day: '2024-02-29', sales: 99 },
      { day: '2024-03-01', sales: 30 },
    ],
    ['day'],
    ['sales'],
    {
      currentTimeRange: '2025-02-27 : 2025-03-02',
      comparisonTimeRange: '2024-02-27 : 2024-03-02',
    },
    'P1D',
    ['day'],
  );
  const pivot = new PivotData({
    data: unpivotCustomPeriodData(rows, ['sales'], {}, 'Metric'),
    rows: ['day'],
    cols: ['Metric', PERIOD_KEY],
    vals: ['value'],
    aggregatorName: 'Custom period',
    aggregatorsFactory: () => ({
      'Custom period': () => createCustomPeriodAggregator(formatter),
    }),
    customAggregatorNames: { Metric: { sales: 'Custom period' } },
    defaultFormatter: formatter,
  });
  expect(pivot.getAggregator([], ['sales', '当前值']).value()).toBe(500);
  expect(pivot.getAggregator([], ['sales', '对比值']).value()).toBe(149);
});

test('preserves per-cell AUTO currency tracking for current and difference', () => {
  const currencyFormatter = (
    value: number,
    agg?: { getCurrencies: () => string[] },
  ) => `${agg?.getCurrencies().join(',')} ${value}`;
  const agg = createCustomPeriodAggregator(currencyFormatter)(
    null,
    [],
    ['当前值'],
  );
  agg.push({
    __periodCurrent: 10,
    __periodComparison: 9,
    __currencyColumn: 'currency',
    currency: 'USD',
  });
  expect(agg.format(agg.value())).toBe('USD 10');
});

test('operation is taken from its own dimension, not another business value', () => {
  expect(
    getPeriodOperation(
      ['shop'],
      ['变化率'],
      ['Metric', PERIOD_KEY],
      ['sales', '当前值'],
    ),
  ).toBe('当前值');
  expect(
    getPeriodOperation(['shop'], ['变化率'], ['Metric'], ['sales']),
  ).toBeUndefined();
});

test.each([
  "SUM(CASE WHEN status = 'paid' THEN COALESCE(sales, 0) ELSE 0 END)",
  'sum(coalesce(sales, 0))',
  "SUM(CASE WHEN tag = 'a)''b' THEN sales ELSE 0 END)",
  'COUNT(CASE WHEN sales > 0 THEN 1 END)',
  'SUM("营业额")',
])('accepts a complete additive outer aggregate: %s', expression => {
  expect(() =>
    validateCustomPeriodMetrics(
      ['sales'],
      {},
      [{ metric_name: 'sales', expression }],
      'Sum',
    ),
  ).not.toThrow();
});

test.each([
  'SUM(a) / SUM(b)',
  'COUNT(DISTINCT customer)',
  'SUM(a) + SUM(b)',
  'AVG(a)',
  'SUM(COALESCE(a, 0)',
  "SUM('unterminated)",
  'SUM(a) OVER (PARTITION BY shop)',
  'COUNT(/* comment */ DISTINCT customer)',
])('rejects incomplete, distinct, or compound aggregates: %s', expression => {
  expect(() =>
    validateCustomPeriodMetrics(
      ['sales'],
      {},
      [{ metric_name: 'sales', expression }],
      'Sum',
    ),
  ).toThrow(
    '自定义期间对比：sales 是不可加指标，请配置分子分母或使用 SUM/COUNT。',
  );
});

test('absolute expense ratios take absolute value after summing signed components', () => {
  const agg = createCustomPeriodAggregator(formatter, true, true)(
    null,
    [],
    ['当前值'],
  );
  agg.push({ __periodCurrentNum: -10, __periodCurrentDen: 100 });
  agg.push({ __periodCurrentNum: 2, __periodCurrentDen: 100 });
  expect(agg.value()).toBe(0.04);
});

test('a null saved metric expression fails with a clear missing-definition message', () => {
  expect(() =>
    validateCustomPeriodMetrics(
      ['sales'],
      {},
      [{ metric_name: 'sales', expression: null }],
      'Sum',
    ),
  ).toThrow(/定义/);
});

test('guarded sums and their additive combinations preserve incomplete values', () => {
  const guard = 'CASE WHEN COUNT("sales")=COUNT(*) THEN SUM("sales") END';
  const cost = 'CASE WHEN COUNT("cost")=COUNT(*) THEN SUM("cost") END';
  const config = validateCustomPeriodMetrics(
    [{ expressionType: 'SQL', label: 'sales', sqlExpression: guard }, 'rate'],
    {
      rate: {
        pivotRatioNumerator: `(${guard})-(${cost})`,
        pivotRatioDenominator: guard,
      },
    },
    [],
    'Sum',
  );
  expect(config.sales.strictValue).toBe(true);
  expect(config.rate).toMatchObject({
    strictNumerator: true,
    strictDenominator: true,
  });
  expect(() =>
    validateCustomPeriodMetrics(
      [
        {
          expressionType: 'SQL',
          label: 'sales',
          sqlExpression: 'CASE WHEN COUNT(a)=COUNT(*) THEN SUM(b) END',
        },
      ],
      {},
      [],
      'Sum',
    ),
  ).toThrow(/不可加/);
  const agg = createCustomPeriodAggregator(formatter, false, false, false, {
    strictValue: true,
  })(null, [], ['当前值']);
  agg.push({
    __periodCurrent: 10,
    __periodCurrentPresent: 1,
    __periodComparison: 4,
    __periodComparisonPresent: 1,
  });
  agg.push({
    __periodCurrent: null,
    __periodCurrentPresent: 1,
    __periodComparison: 5,
    __periodComparisonPresent: 1,
  });
  agg.push({
    __periodCurrent: null,
    __periodCurrentPresent: null,
    __periodComparison: 6,
    __periodComparisonPresent: 1,
  });
  expect(agg.getPeriodValues()).toMatchObject({
    current: null,
    comparison: 15,
    valueDifference: null,
  });
  const missing = createCustomPeriodAggregator(formatter, false, false, false, {
    strictValue: true,
  })(null, [], ['当前值']);
  missing.push({ __periodCurrent: 10, __periodCurrentPresent: 1 });
  missing.push({ __periodCurrent: null, __periodCurrentPresent: null });
  expect(missing.value()).toBe(10);
});

test('comparison details show actual intersected period dates for a month bucket', () => {
  expect(
    periodDates(
      {
        currentTimeRange: '2026-11-01 : 2026-11-15',
        comparisonTimeRange: '2026-10-18 : 2026-11-01',
      },
      'P1M',
      ['第1月 · 当前 2026-11-01 / 对比 2026-10-01'],
    ),
  ).toEqual(['2026-11-01 ～ 2026-11-14', '2026-10-18 ～ 2026-10-31']);
});

test('calendar daily averages count each period calendar once across LT totals', () => {
  const data = [
    {
      day: 'D1',
      lt: 'A',
      units: 10,
      days: 2,
      full: 7,
      units__custom_period: 6,
      days__custom_period: 1,
      full__custom_period: 14,
    },
    {
      day: 'D1',
      lt: 'B',
      units: 90,
      days: 2,
      full: 7,
      units__custom_period: 12,
      days__custom_period: 1,
      full__custom_period: 14,
    },
    {
      day: 'D2',
      lt: 'A',
      units: 14,
      days: 2,
      full: 7,
      units__custom_period: 8,
      days__custom_period: 1,
      full__custom_period: 14,
    },
  ];
  const pivot = new PivotData(
    {
      data: unpivotCustomPeriodData(
        data,
        ['daily'],
        {
          daily: {
            numeratorLabel: 'units',
            denominatorLabel: 'days',
            totalDenominatorLabel: 'full',
          },
        },
        'Metric',
        undefined,
        'day',
        undefined,
        true,
      ),
      rows: ['day', 'lt'],
      cols: ['Metric'],
      vals: ['value'],
      aggregatorName: 'Custom period',
      aggregatorsFactory: () => ({
        'Custom period': () =>
          createCustomPeriodAggregator(formatter, true, false, false, {
            inline: true,
            metricKey: 'Metric',
            calendar: true,
          }),
      }),
      defaultFormatter: formatter,
    },
    { rowEnabled: true },
  );
  expect(
    pivot.getAggregator(['D1'], ['daily']).getPeriodValues?.(),
  ).toMatchObject({ current: 50, comparison: 18 });
  expect(
    pivot.getAggregator([], ['daily']).getPeriodValues?.()?.current,
  ).toBeCloseTo(114 / 7);
  expect(
    pivot.getAggregator([], ['daily']).getPeriodValues?.()?.comparison,
  ).toBeCloseTo(26 / 14);
});

test('calendar day metrics use the selected period calendar at subtotals and totals', () => {
  const config = {
    days: { pivotAggregateFunction: 'Calendar days' },
    daily: {
      pivotRatioNumerator: 'SUM(units)',
      pivotRatioDenominator: 'calendar_bucket',
      pivotRatioTotalDenominator: 'calendar_total',
    },
  };
  const definitions = [{ metric_name: 'days', expression: 'calendar_bucket' }];
  const aggregation = validateCustomPeriodMetrics(
    ['days', 'daily'],
    config,
    definitions,
    'Sum',
  );
  expect(aggregation.days).toMatchObject({ calendarDays: true });
  expect(() =>
    validateCustomPeriodMetrics(['days'], config, definitions, 'Sum'),
  ).toThrow(/日均指标/);
  const records = [
    { day: 'D1', lt: 'A', days: 2, days__custom_period: 1 },
    { day: 'D1', lt: 'B', days: 2, days__custom_period: 1 },
    { day: 'D2', lt: 'A', days: 2, days__custom_period: 1 },
  ].map(row => ({ ...row, full: 7, full__custom_period: 14 }));
  const pivot = new PivotData(
    {
      data: unpivotCustomPeriodData(
        records,
        ['days'],
        {
          otherDaily: {
            numeratorLabel: 'other_units',
            denominatorLabel: 'other_bucket',
            totalDenominatorLabel: 'other_full',
          },
          daily: {
            numeratorLabel: 'units',
            denominatorLabel: 'bucket',
            totalDenominatorLabel: 'full',
          },
        },
        'Metric',
        undefined,
        'day',
        undefined,
        true,
        aggregation,
      ),
      rows: ['day', 'lt'],
      cols: ['Metric'],
      vals: ['value'],
      aggregatorName: 'Custom period',
      aggregatorsFactory: () => ({
        'Custom period': () =>
          createCustomPeriodAggregator(formatter, false, false, false, {
            ...aggregation.days,
            inline: true,
            metricKey: 'Metric',
          }),
      }),
      defaultFormatter: formatter,
    },
    { rowEnabled: true },
  );
  expect(
    pivot.getAggregator(['D1'], ['days']).getPeriodValues?.(),
  ).toMatchObject({
    current: 2,
    comparison: 1,
  });
  expect(pivot.getAggregator([], ['days']).getPeriodValues?.()).toMatchObject({
    current: 7,
    comparison: 14,
  });
});

test('custom period comparison preserves personal sort order when rows include a temporal dimension', () => {
  const octMs = Date.parse('2026-10-01T00:00:00Z');
  const sepMs = Date.parse('2026-09-01T00:00:00Z');
  const metric = {
    expressionType: 'SQL' as const,
    sqlExpression: 'SUM("sales")',
    label: '销售额',
    optionName: 'metric_sales',
  };
  const formData = {
    datasource: '184__table',
    viz_type: 'pivot_table_v2',
    groupbyRows: ['biz_day', 'lt'],
    groupbyColumns: [],
    metrics: [metric],
    aggregateFunction: 'Sum',
    rowOrder: 'key_a_to_z',
    colOrder: 'key_a_to_z',
    row_limit: 50000,
    time_grain_sqla: 'P1M',
    pivot_period_comparison_display: 'inline',
    personal_sort: {
      mode: 'metric',
      field: 'metric_sales',
      direction: 'desc',
    },
    extra_form_data: {
      custom_form_data: {
        custom_period_comparison: {
          currentTimeRange: '2026-09-01 : 2026-11-01',
          comparisonTimeRange: '2026-07-01 : 2026-09-01',
          timeColumn: 'biz_day',
        },
      },
    },
  } as unknown as QueryFormData;
  const chartProps = new ChartProps({
    formData,
    width: 800,
    height: 600,
    theme: supersetTheme,
    datasource: {
      columns: [{ column_name: 'biz_day', is_dttm: true }],
      metrics: [],
    },
    queriesData: [
      {
        colnames: ['biz_day', 'lt', '销售额'],
        coltypes: [
          GenericDataType.Temporal,
          GenericDataType.String,
          GenericDataType.Numeric,
        ],
        data: [
          { biz_day: sepMs, lt: 'LED1', 销售额: 25 },
          { biz_day: octMs, lt: 'LED1', 销售额: 30 },
          { biz_day: octMs, lt: '香薰7', 销售额: 500 },
          { biz_day: octMs, lt: '极简圆12', 销售额: 200 },
        ],
        personal_sort_order: {
          columns: ['biz_day', 'lt'],
          values: [
            [octMs, '香薰7'],
            [octMs, '极简圆12'],
            [octMs, 'LED1'],
            [sepMs, 'LED1'],
          ],
        },
      },
      {
        colnames: ['biz_day', 'lt', '销售额'],
        coltypes: [
          GenericDataType.Temporal,
          GenericDataType.String,
          GenericDataType.Numeric,
        ],
        data: [
          {
            biz_day: Date.parse('2026-07-01T00:00:00Z'),
            lt: 'LED1',
            销售额: 20,
          },
          {
            biz_day: Date.parse('2026-08-01T00:00:00Z'),
            lt: 'LED1',
            销售额: 10,
          },
          {
            biz_day: Date.parse('2026-08-01T00:00:00Z'),
            lt: '香薰7',
            销售额: 400,
          },
        ],
      },
    ],
  });
  const transformed = transformProps(chartProps);
  const octLabel = '第2月 · 当前 2026-10-01 / 对比 2026-08-01';
  const sepLabel = '第1月 · 当前 2026-09-01 / 对比 2026-07-01';
  expect(transformed.personalSortOrder?.values).toEqual([
    [octLabel, '香薰7'],
    [octLabel, '极简圆12'],
    [octLabel, 'LED1'],
    [sepLabel, 'LED1'],
  ]);
  const sortedRows = applyPivotPersonalSort(
    {
      rows: ['biz_day', 'lt'],
      cols: ['Metric'],
      personalSort: transformed.personalSort,
      personalSortOrder: transformed.personalSortOrder,
      freezeMetricIds: transformed.freezeMetricIds,
      freezeMetricAxis: 'Metric',
      aggregatorName: 'Custom period',
      tableOptions: {},
      onContextMenu: jest.fn(),
    },
    [
      [sepLabel, 'LED1'],
      [octLabel, 'LED1'],
      [octLabel, '极简圆12'],
      [octLabel, '香薰7'],
    ],
    false,
  );
  expect(sortedRows).toEqual([
    [octLabel, '香薰7'],
    [octLabel, '极简圆12'],
    [octLabel, 'LED1'],
    [sepLabel, 'LED1'],
  ]);
});
