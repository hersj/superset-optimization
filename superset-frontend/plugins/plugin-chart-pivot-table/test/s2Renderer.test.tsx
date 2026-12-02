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

import { createRef } from 'react';
import { ChartProps, type QueryFormData } from '@superset-ui/core';
import { GenericDataType } from '@apache-superset/core/common';
import { supersetTheme } from '@apache-superset/core/theme';
import transformProps from '../src/plugin/transformProps';
import { act, render } from 'spec/helpers/testing-library';
import {
  S2Event,
  type SpreadSheet,
  type PivotSheet,
  type ResizeInfo,
} from '@antv/s2';
import S2TableRenderer from '../src/react-pivottable/S2TableRenderer';
import AntvS2Chart from '../../plugin-chart-antv-s2/src/AntvS2Chart';
import PivotTableChart from '../src/PivotTableChart';
import PivotTable from '../src/react-pivottable/PivotTable';
import { createS2PivotModel } from '../src/react-pivottable/s2PivotModel';
import {
  TableRenderer,
  type TableRendererProps,
} from '../src/react-pivottable/TableRenderers';
import { MetricsLayoutEnum, type PivotTableProps } from '../src/types';
import {
  PIVOT_RATIO_AGGREGATE_FUNCTION,
  PIVOT_CALENDAR_AVERAGE_FUNCTION,
} from '../src/plugin/pivotRatioMetrics';

jest.mock('../src/react-pivottable/PivotTable', () => ({
  __esModule: true,
  default: jest.fn(() => null),
}));
jest.mock('../../plugin-chart-antv-s2/src/AntvS2Chart', () => ({
  __esModule: true,
  default: jest.fn(() => null),
}));
const source = [
  {
    day: 'D1',
    lt: 'A',
    sales: 100,
    rate: 0.1,
    profit: 10,
    units: 10,
    daily: 5,
    days: 2,
    full: 7,
  },
  {
    day: 'D1',
    lt: 'B',
    sales: 900,
    rate: 0,
    profit: 0,
    units: 90,
    daily: 45,
    days: 2,
    full: 7,
  },
  {
    day: 'D2',
    lt: 'A',
    sales: null,
    rate: null,
    profit: 20,
    units: 14,
    daily: 7,
    days: 2,
    full: 7,
  },
];
const base = {
  data: source,
  groupbyRows: ['day', 'lt'],
  groupbyColumns: [],
  metrics: ['sales', 'rate', 'daily'],
  height: 600,
  width: 800,
  tableRenderer: 'Table With Subtotal',
  aggregateFunction: 'Sum',
  colOrder: 'key_a_to_z',
  rowOrder: 'key_a_to_z',
  transposePivot: false,
  combineMetric: true,
  metricsLayout: MetricsLayoutEnum.COLUMNS,
  rowSubtotalPosition: false,
  colSubtotalPosition: false,
  colTotals: true,
  rowTotals: false,
  colSubTotals: false,
  rowSubTotals: true,
  valueFormat: '.2f',
  columnFormats: { rate: '.1%' },
  currencyFormats: {},
  verboseMap: { day: '日期', lt: 'LT' },
  dimensionLabelOverrides: { day: '日期' },
  metricAggregateFunctions: {
    rate: PIVOT_RATIO_AGGREGATE_FUNCTION,
    daily: PIVOT_CALENDAR_AVERAGE_FUNCTION,
  },
  metricRatioComponents: {
    rate: { numeratorLabel: 'profit', denominatorLabel: 'sales' },
    daily: {
      numeratorLabel: 'units',
      denominatorLabel: 'days',
      totalDenominatorLabel: 'full',
    },
  },
  metricColorFormatters: [],
  dateFormatters: {},
  setDataMask: jest.fn(),
  calendarTimeColumn: 'day',
} as unknown as PivotTableProps;
function tableProps(props: Partial<PivotTableProps>): TableRendererProps {
  render(<PivotTableChart {...base} {...props} />);
  return jest.mocked(PivotTable).mock.calls.at(-1)![0];
}

test.each(['table', 's2'] as const)(
  '%s retains NULL sums for configured placeholders without changing zero or finance totals',
  pivotRenderer => {
    const model = createS2PivotModel(
      tableProps({
        pivotRenderer,
        pivotNullValue: '待更新',
        metrics: ['sales', 'finance'],
        metricRatioComponents: {},
        metricAggregateFunctions: {},
        data: [
          { day: 'missing', lt: 'A', sales: null, finance: -10 },
          { day: 'missing', lt: 'B', sales: null, finance: 20 },
          { day: 'ready', lt: 'A', sales: 0, finance: 0 },
          { day: 'ready', lt: 'B', sales: 5, finance: -5 },
        ],
      }),
    );
    const missing = model.pivot.getAggregator(['missing'], ['sales']);
    expect(missing.value()).toBeNull();
    expect(missing.format(missing.value(), missing)).toBe('-');
    const zero = model.pivot.getAggregator(['ready', 'A'], ['sales']);
    expect(zero.value()).toBe(0);
    expect(zero.format(zero.value(), zero)).toBe('0.00');
    expect(model.pivot.getAggregator([], ['sales']).value()).toBe(5);
    expect(model.pivot.getAggregator([], ['finance']).value()).toBe(5);
    expect(model.exportRows().flat()).toContain('-');

    const allMissing = createS2PivotModel(
      tableProps({
        pivotRenderer,
        pivotNullValue: '待更新',
        metrics: ['sales'],
        metricRatioComponents: {},
        metricAggregateFunctions: {},
        data: [{ day: 'missing', lt: 'A', sales: null }],
      }),
    );
    expect(allMissing.pivot.getAggregator([], []).value()).toBeNull();
    expect(allMissing.pivot.getRowKeys()).toContainEqual(['missing', 'A']);
  },
);

test('S2 shares exact leaf/subtotal/grand-total values and formats while compacting source records', () => {
  const native = tableProps({ pivotRenderer: 'table' });
  const compact = tableProps({ pivotRenderer: 's2' });
  expect((native.data as Record<string, unknown>[])[0]).toHaveProperty(
    'profit',
  );
  expect((compact.data as Record<string, unknown>[])[0]).not.toHaveProperty(
    'profit',
  );
  const expected = createS2PivotModel(native);
  const actual = createS2PivotModel(compact);
  expect(actual.exportRows()).toEqual(expected.exportRows());
  expect(actual.pivot.getAggregator([], ['rate']).value()).toBeCloseTo(0.03);
  expect(actual.pivot.getAggregator([], ['daily']).value()).toBeCloseTo(
    114 / 7,
  );
  expect(actual.pivot.getAggregator(['D1'], ['rate']).value()).toBeCloseTo(
    0.01,
  );
  expect(actual.pivot.getAggregator(['D2', 'A'], ['rate']).value()).toBeNull();
  const callback = actual.options.totals!.row!.calcGrandTotals!.calcFunc!;
  expect(
    callback({ [compact.cols[0]]: 'rate' }, [], {} as SpreadSheet),
  ).toBeCloseTo(0.03);
  expect(actual.options.totals!.row!.showGrandTotals).toBe(true);
  expect(actual.options.totals!.row!.showSubTotals).toBe(true);
  expect(actual.dataConfig.meta?.find(m => m.field === 'day')?.name).toBe(
    '日期',
  );
  expect(actual.format({ day: 'D1', lt: 'A', [compact.cols[0]]: 'rate' })).toBe(
    '10.0%',
  );
  const formatter = actual.dataConfig.meta!.find(
    field => field.field === 'value',
  )!.formatter!;
  expect(
    formatter(0.1, {
      raw: { day: 'D1', lt: 'A', [compact.cols[0]]: 'rate', value: 0.1 },
    }),
  ).toBe('10.0%');
});

test('S2 replays saved sort order, physical freeze boundary and both remembered total switches', () => {
  const props = tableProps({
    pivotRenderer: 's2',
    personalSort: { mode: 'name', field: 'lt', direction: 'desc' },
    frozenColumnCount: 3,
  });
  const model = createS2PivotModel(props);
  expect(model.options.frozen).toEqual({ rowHeader: true, colCount: 1 });
  expect(model.freezeColumns[0]).toMatchObject({
    key: JSON.stringify(['dimension', 'day']),
    count: 1,
  });
  expect(
    Array.from(
      new Set(
        model.dataConfig.data
          .filter(row => row.day === 'D1')
          .map(row => row.lt),
      ),
    ),
  ).toEqual(['B', 'A']);
  expect(model.dataConfig.sortParams).toEqual([]);
  const disabled = createS2PivotModel({
    ...props,
    tableOptions: {
      ...props.tableOptions,
      rowSubTotals: false,
      colTotals: false,
    },
  });
  expect(disabled.options.totals!.row!.showSubTotals).toBe(false);
  expect(disabled.options.totals!.row!.showGrandTotals).toBe(false);
  expect(disabled.exportRows().some(row => row[0] === '总计')).toBe(false);
});

test('S2 keeps an over-wide saved freeze boundary from covering the scrollable columns', () => {
  const props = tableProps({ pivotRenderer: 's2' });
  const boundary = createS2PivotModel(props).freezeColumns.at(-1)!.key;
  const saved = {
    ...props,
    frozenColumnKey: boundary,
    columnWidths: Object.fromEntries(
      createS2PivotModel(props).freezeColumns.map(column => [column.key, 128]),
    ),
  };
  const narrow = createS2PivotModel({ ...saved, viewportWidth: 500 });
  expect(narrow.options.frozen).toEqual({ rowHeader: true, colCount: 0 });
  expect(narrow.frozenCount).toBe(2);
  const wide = createS2PivotModel({ ...saved, viewportWidth: 900 });
  expect(wide.options.frozen).toEqual({ rowHeader: true, colCount: 3 });
  expect(wide.frozenCount).toBe(5);
  expect(saved.frozenColumnKey).toBe(boundary);
  const smallest = createS2PivotModel({ ...saved, viewportWidth: 220 });
  expect(smallest.options.frozen).toEqual({ rowHeader: false, colCount: 0 });
});

test('S2 compact comparison records preserve current, history, difference and rate totals', () => {
  const data = [
    { day: 'D1', lt: 'A', sales: 10, sales__custom_period: 5 },
    { day: 'D1', lt: 'B', sales: 30, sales__custom_period: null },
  ];
  const native = createS2PivotModel(
    tableProps({
      data,
      metrics: ['sales'],
      metricRatioComponents: {},
      metricAggregateFunctions: {},
      customPeriodComparison: true,
      pivotRenderer: 'table',
    }),
  );
  const compact = createS2PivotModel(
    tableProps({
      data,
      metrics: ['sales'],
      metricRatioComponents: {},
      metricAggregateFunctions: {},
      customPeriodComparison: true,
      pivotRenderer: 's2',
    }),
  );
  expect(compact.exportRows()).toEqual(native.exportRows());
  expect(compact.pivot.getAggregator([], ['sales', '当前值']).value()).toBe(40);
  expect(compact.pivot.getAggregator([], ['sales', '对比值']).value()).toBe(5);
  expect(compact.pivot.getAggregator([], ['sales', '差额']).value()).toBe(35);
  expect(compact.pivot.getAggregator([], ['sales', '变化率']).value()).toBe(7);
});

test('S2 renderer is opt-in without changing pivot type or metric layout identity', () => {
  const props = new ChartProps({
    width: 800,
    height: 600,
    theme: supersetTheme,
    formData: {
      viz_type: 'pivot_table_v2',
      datasource: '1__table',
      groupbyRows: ['day', 'lt'],
      groupbyColumns: [],
      metrics: ['sales'],
      pivot_renderer: 's2',
    } as QueryFormData,
    queriesData: [
      {
        data: [{ day: 'D1', lt: 'A', sales: 10 }],
        colnames: ['day', 'lt', 'sales'],
        coltypes: [
          GenericDataType.String,
          GenericDataType.String,
          GenericDataType.Numeric,
        ],
      },
    ],
  });
  const result = transformProps(props);
  expect(result.pivotRenderer).toBe('s2');
  expect(result.metrics).toEqual(['sales']);
  expect(props.rawFormData.viz_type).toBe('pivot_table_v2');
});

test('S2 inline comparison preserves metric keys, totals, tooltip, and export', () => {
  const model = createS2PivotModel(
    tableProps({
      pivotRenderer: 's2',
      customPeriodComparison: true,
      customPeriodInline: true,
      customPeriod: {
        currentTimeRange: '2026-11-01 : 2026-11-15',
        comparisonTimeRange: '2026-10-18 : 2026-11-01',
      },
      metrics: ['sales'],
      metricRatioComponents: {},
      metricAggregateFunctions: {},
      data: [
        { day: 'D1', lt: 'A', sales: 20, sales__custom_period: 10 },
        { day: 'D1', lt: 'B', sales: 180, sales__custom_period: 90 },
      ],
    }),
  );
  expect(model.pivot.getColKeys()).toEqual([['sales']]);
  expect(
    model.pivot.getAggregator([], ['sales']).getPeriodValues?.(),
  ).toMatchObject({ current: 200, comparison: 100 });
  expect(model.exportRows().flat()).toContain('20.00\n↑ 100.00%');
  expect(model.options.dataCell).toBeDefined();
  const content = model.options.tooltip?.dataCell?.content;
  expect(typeof content).toBe('function');
  if (typeof content !== 'function') throw new Error('missing tooltip');
  const metric = String(model.dataConfig.fields.columns?.[0]);
  const markup = content(
    {
      getMeta: () => ({ query: { day: 'D1', lt: 'A', [metric]: 'sales' } }),
    } as never,
    {} as never,
  );
  expect(markup).toContain('对比期');
  expect(markup).toContain('10.00');
  expect(markup).toContain('10.00%');
  const normal = createS2PivotModel(
    tableProps({
      pivotRenderer: 's2',
      metrics: ['sales'],
      metricRatioComponents: {},
      metricAggregateFunctions: {},
    }),
  );
  expect(normal.options.tooltip).toMatchObject({
    enable: false,
    dataCell: { content: null },
  });
  expect(normal.options.dataCell).toBeDefined();
  expect(
    model.freezeColumns.find(column => column.label === 'sales')?.key,
  ).toBe(normal.freezeColumns.find(column => column.label === 'sales')?.key);
});

test('S2 auto-fit uses formatted content and preserves NULL versus zero', () => {
  const props = tableProps({ pivotRenderer: 's2' });
  const model = createS2PivotModel(props);
  expect(model.format({ day: 'D2', lt: 'A', [props.cols[0]]: 'rate' })).toBe(
    '-',
  );
  expect(model.format({ day: 'D1', lt: 'B', [props.cols[0]]: 'rate' })).toBe(
    '0.0%',
  );
  const measure = jest.fn((text: string) => text.length * 10);
  const sales = model.freezeColumns.find(column => column.label === 'sales')!;
  const fitted = model.columnWidth(sales.key, measure);
  expect(measure).toHaveBeenCalledWith('1000.00');
  expect(fitted).toBe(98);
  const grouped = createS2PivotModel(
    tableProps({
      pivotRenderer: 's2',
      metrics: ['sales'],
      metricRatioComponents: {},
      metricAggregateFunctions: {},
      data: [
        { day: 'D1', lt: 'A', sales: 600 },
        { day: 'D1', lt: 'B', sales: 600 },
        { day: 'D2', lt: 'A', sales: -600 },
        { day: 'D2', lt: 'B', sales: -600 },
      ],
    }),
  );
  const measured = jest.fn((text: string) => text.length * 10);
  grouped.columnWidth(sales.key, measured);
  expect(measured).toHaveBeenCalledWith('-1200.00');
  const wide = model.layout({
    viewportWidth: 500,
    frozenColumnCount: 5,
    columnWidths: { [sales.key]: 400 },
  });
  expect(wide.frozenCount).toBeLessThan(5);
  expect(wide.options.style?.colCell?.widthByField).toBeNull();
});

test('S2 headers do not sort; resizing and boundary double-click persist stable column IDs', () => {
  const onPersonalSortChange = jest.fn();
  const onColumnWidthsChange = jest.fn();
  const props = {
    ...tableProps({ pivotRenderer: 's2' }),
    onPersonalSortChange,
    onColumnWidthsChange,
  };
  const view = render(<S2TableRenderer {...props} />);
  const events = new Map<string, (...args: unknown[]) => void>();
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  const sheet = {
    getCanvasElement: () => canvas,
    on: jest.fn((name, callback) => events.set(name, callback)),
    off: jest.fn(name => events.delete(name)),
    theme: { rowCell: { text: {} }, dataCell: { text: {} } },
    measureTextWidth: (text: string) => text.length * 10,
  } as unknown as PivotSheet;
  const onReady = jest.mocked(AntvS2Chart).mock.calls.at(-1)![0].onReady!;
  const cleanup = onReady(sheet);
  expect(events.has(S2Event.COL_CELL_CLICK)).toBe(false);
  expect(events.has(S2Event.CORNER_CELL_CLICK)).toBe(false);
  expect(onPersonalSortChange).not.toHaveBeenCalled();
  const meta = {
    field: props.cols[0],
    query: { [props.cols[0]]: 'sales' },
  } as ResizeInfo['meta'];
  act(() =>
    events.get(S2Event.LAYOUT_RESIZE)!({
      info: { type: 'col', meta, resizedWidth: 300 },
    }),
  );
  const { key } = createS2PivotModel(props).freezeColumns.find(
    column => column.label === 'sales',
  )!;
  expect(onColumnWidthsChange).toHaveBeenLastCalledWith({ [key]: 300 });
  act(() =>
    events.get(S2Event.LAYOUT_RESIZE_MOUSE_DOWN)!({
      target: { appendInfo: { isResizeArea: true, type: 'col', meta } },
    }),
  );
  canvas.dispatchEvent(new Event('pointerdown'));
  canvas.dispatchEvent(new MouseEvent('mousedown', { detail: 2 }));
  act(() => {
    canvas.dispatchEvent(new MouseEvent('dblclick', { detail: 2 }));
  });
  expect(onColumnWidthsChange).toHaveBeenLastCalledWith({ [key]: 98 });
  onColumnWidthsChange.mockClear();
  canvas.dispatchEvent(new Event('pointerdown'));
  canvas.dispatchEvent(new MouseEvent('mousedown', { detail: 1 }));
  act(() => {
    canvas.dispatchEvent(new MouseEvent('dblclick', { detail: 2 }));
  });
  expect(onColumnWidthsChange).not.toHaveBeenCalled();
  if (typeof cleanup === 'function') cleanup();
  expect(events.size).toBe(0);
  view.unmount();
  canvas.remove();
});

test('partial row-header freeze uses HTML and restores S2 export after switching back', () => {
  const props = tableProps({ pivotRenderer: 's2' });
  const date = JSON.stringify(['dimension', 'day']);
  const lt = JSON.stringify(['dimension', 'lt']);
  const view = render(<S2TableRenderer {...props} frozenColumnKey={date} />);
  expect(view.container.querySelector('.pvtTable')).not.toBeNull();
  expect(view.container.querySelector('[data-pivot-s2]')).toBeNull();

  view.rerender(<S2TableRenderer {...props} frozenColumnKey={lt} />);
  const host = view.container.querySelector('[data-pivot-s2]')!;
  const detail: { data?: unknown } = {};
  host.dispatchEvent(new CustomEvent('superset:pivot-export', { detail }));
  expect(detail.data).toEqual(createS2PivotModel(props).exportRows());

  view.rerender(<S2TableRenderer {...props} frozenColumnKey={date} />);
  const detached: { data?: unknown } = {};
  host.dispatchEvent(
    new CustomEvent('superset:pivot-export', { detail: detached }),
  );
  expect(detached.data).toBeUndefined();
  expect(view.container.querySelector('.pvtTable')).not.toBeNull();
});

test('HTML sorting survives layout re-transforms but resets for a new query or metric order', () => {
  const queryData = new ChartProps({ queriesData: [{ data: source }] })
    .queriesData;
  const props = tableProps({ queryData });
  const ref = createRef<TableRenderer>();
  const view = render(<TableRenderer {...props} ref={ref} />);
  act(() =>
    ref.current!.sortRowDimension(
      0,
      ref.current!.cachedBasePivotSettings!.rowKeys,
    ),
  );
  const sorted = ref.current!.cachedBasePivotSettings!.rowKeys;
  expect(ref.current!.state.rowSortingOrder).toEqual(['desc']);

  const resized = tableProps({
    queryData,
    data: source.map(row => ({ ...row })),
    metrics: [...base.metrics],
    groupbyRows: [...base.groupbyRows],
    height: 300,
    width: 500,
    frozenColumnCount: 2,
    columnWidths: { [JSON.stringify(['dimension', 'day'])]: 120 },
  });
  expect(resized.data).not.toBe(props.data);
  view.rerender(<TableRenderer {...resized} ref={ref} />);
  expect(ref.current!.state.activeSortRowDimension).toBe(0);
  expect(ref.current!.state.rowSortingOrder).toEqual(['desc']);
  expect(ref.current!.cachedBasePivotSettings!.rowKeys).toEqual(sorted);

  const nextQuery = [...queryData];
  view.rerender(<TableRenderer {...resized} sortData={nextQuery} ref={ref} />);
  expect(ref.current!.state.activeSortRowDimension).toBeNull();
  expect(ref.current!.state.rowSortingOrder).toEqual([]);
  act(() =>
    ref.current!.sortData(
      0,
      ref.current!.cachedBasePivotSettings!.colKeys,
      ref.current!.cachedBasePivotSettings!.pivotData,
      1,
    ),
  );
  expect(ref.current!.state.activeSortColumn).toBe(0);
  const reordered = tableProps({
    queryData: nextQuery,
    metrics: [...base.metrics].reverse(),
  });
  view.rerender(<TableRenderer {...reordered} ref={ref} />);
  expect(ref.current!.state.activeSortColumn).toBeNull();
  expect(ref.current!.state.sortingOrder).toEqual([]);
});

test('S2 emits pre-sorted rows without row sortParams and only adds column sortParams when columns are sparse', () => {
  const sparse = tableProps({
    pivotRenderer: 's2',
    data: [
      { day: 'D1', lt: 'A', sales: null, profit: 10 },
      { day: 'D2', lt: 'B', sales: 20, profit: 30 },
    ],
    metrics: ['sales', 'profit'],
    groupbyRows: ['day', 'lt'],
    pivotNullValue: undefined,
  });
  const model = createS2PivotModel(sparse);
  expect(model.dataConfig.data.map(r => [r.day, r.lt, r[sparse.cols[0]]])).toEqual([
    ['D1', 'A', 'profit'],
    ['D2', 'B', 'sales'],
    ['D2', 'B', 'profit'],
  ]);
  expect(model.dataConfig.sortParams).toEqual([
    {
      sortFieldId: sparse.cols[0],
      sortBy: ['sales', 'profit'],
      query: {},
    },
  ]);
});

test('rowExpandDepth configures S2 grid-tree expandDepth and HTML default collapsed rows', () => {
  const transformedDefault = transformProps(
    new ChartProps({
      formData: {
        datasource: '1__table',
        viz_type: 'pivot_table_v2',
        groupbyRows: ['day', 'lt', 'kk_sku', 'country'],
        groupbyColumns: [],
        metrics: ['sales'],
        rowSubTotals: true,
        rowExpandDepth: '',
      } as unknown as QueryFormData,
      queriesData: [{ data: source, colnames: ['day', 'lt', 'sales'], coltypes: [GenericDataType.String, GenericDataType.String, GenericDataType.Numeric] }],
      width: 800,
      height: 600,
      theme: supersetTheme,
    }),
  );
  expect(transformedDefault.rowExpandDepth).toBeUndefined();

  const transformedLevel2 = transformProps(
    new ChartProps({
      formData: {
        datasource: '1__table',
        viz_type: 'pivot_table_v2',
        groupbyRows: ['day', 'lt', 'kk_sku', 'country'],
        groupbyColumns: [],
        metrics: ['sales'],
        rowSubTotals: true,
        rowExpandDepth: 1,
      } as unknown as QueryFormData,
      queriesData: [{ data: source, colnames: ['day', 'lt', 'sales'], coltypes: [GenericDataType.String, GenericDataType.String, GenericDataType.Numeric] }],
      width: 800,
      height: 600,
      theme: supersetTheme,
    }),
  );
  expect(transformedLevel2.rowExpandDepth).toBe(1);

  const hierarchicalData = [
    { day: '2026-11', lt: 'LED19-EU', kk_sku: 'SKU-1', country: 'DE', sales: 100 },
    { day: '2026-11', lt: 'LED19-EU', kk_sku: 'SKU-1', country: 'FR', sales: 50 },
    { day: '2026-11', lt: 'LED19-EU', kk_sku: 'SKU-2', country: 'IT', sales: 80 },
  ];
  const s2Props = tableProps({
    pivotRenderer: 's2',
    data: hierarchicalData,
    groupbyRows: ['day', 'lt', 'kk_sku', 'country'],
    metrics: ['sales'],
    metricRatioComponents: {},
    metricAggregateFunctions: {},
    rowSubTotals: true,
    rowExpandDepth: 1,
  });
  const s2Model = createS2PivotModel(s2Props);
  expect(s2Model.options.hierarchyType).toBe('grid-tree');
  expect(s2Model.options.style?.rowCell?.expandDepth).toBe(1);

  const s2NoSubtotal = createS2PivotModel(
    tableProps({
      pivotRenderer: 's2',
      data: hierarchicalData,
      groupbyRows: ['day', 'lt', 'kk_sku', 'country'],
      metrics: ['sales'],
      metricRatioComponents: {},
      metricAggregateFunctions: {},
      rowSubTotals: false,
      rowExpandDepth: 1,
    }),
  );
  expect(s2NoSubtotal.options.style?.rowCell?.expandDepth).toBeNull();

  const htmlRef = createRef<TableRenderer>();
  const htmlProps = tableProps({
    pivotRenderer: 'table',
    data: hierarchicalData,
    groupbyRows: ['day', 'lt', 'kk_sku', 'country'],
    metrics: ['sales'],
    metricRatioComponents: {},
    metricAggregateFunctions: {},
    rowSubTotals: true,
    rowExpandDepth: 1,
  });
  render(<TableRenderer {...htmlProps} ref={htmlRef} />);
  expect(htmlRef.current!.state.collapsedRows).toEqual({
    ['2026-11\0LED19-EU']: true,
    ['2026-11\0LED19-EU\0SKU-1']: true,
    ['2026-11\0LED19-EU\0SKU-2']: true,
  });
});
