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
import { fireEvent, render } from 'spec/helpers/testing-library';
import { ChartProps, QueryFormData } from '@superset-ui/core';
import { supersetTheme } from '@apache-superset/core/theme';
import transformProps from '../src/plugin/transformProps';
import PivotTableChart from '../src/PivotTableChart';
import { MetricsLayoutEnum, type PivotTableProps } from '../src/types';

const props = {
  data: [
    { day: 'D1', lt: 'L1', country: 'US', shop: 'A', sales: 10 },
    { day: 'D1', lt: 'L2', country: 'US', shop: 'B', sales: 20 },
    { day: 'D2', lt: 'L1', country: 'CA', shop: 'C', sales: 30 },
    { day: 'D2', lt: 'L2', country: 'CA', shop: 'D', sales: 40 },
  ],
  groupbyRows: ['day', 'lt'],
  groupbyColumns: ['country', 'shop'],
  metrics: ['sales'],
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
  rowTotals: true,
  colSubTotals: true,
  rowSubTotals: true,
  valueFormat: '.0f',
  columnFormats: {},
  currencyFormats: {},
  verboseMap: {},
  metricAggregateFunctions: {},
  metricColorFormatters: [],
  dateFormatters: {},
  setDataMask: jest.fn(),
} as unknown as PivotTableProps;

test.each(
  Array.from({ length: 16 }, (_, flags) => ({
    rowSubTotals: Boolean(flags & 1),
    colSubTotals: Boolean(flags & 2),
    rowTotals: Boolean(flags & 4),
    colTotals: Boolean(flags & 8),
  })),
)('renders each summary combination: %j', flags => {
  const { container } = render(<PivotTableChart {...props} {...flags} />);
  expect(Boolean(container.querySelector('tbody .pvtSubtotalLabel'))).toBe(
    flags.rowSubTotals,
  );
  expect(Boolean(container.querySelector('thead .pvtSubtotalLabel'))).toBe(
    flags.colSubTotals,
  );
  expect(
    Boolean(container.querySelector('tbody tr:not(.pvtRowTotals) .pvtTotal')),
  ).toBe(flags.rowTotals);
  expect(Boolean(container.querySelector('.pvtRowTotals'))).toBe(
    flags.colTotals,
  );
  expect(container.querySelector('tbody')).toHaveTextContent('L1');
  expect(container.querySelector('tbody')).toHaveTextContent('L2');
});

test('hiding subtotals reveals collapsed details and restores both axes when reenabled', () => {
  const { container, rerender } = render(<PivotTableChart {...props} />);
  const row = container.querySelector('tbody .pvtRowLabel .toggle');
  const column = container.querySelector('thead .pvtColLabel .toggle');
  expect(row).not.toBeNull();
  expect(column).not.toBeNull();
  fireEvent.click(row!);
  fireEvent.click(column!);
  const collapsed = container.querySelector('table')!.textContent;
  rerender(
    <PivotTableChart {...props} rowSubTotals={false} colSubTotals={false} />,
  );
  expect(container.querySelector('.pvtSubtotalLabel')).toBeNull();
  expect(container.querySelector('tbody')).toHaveTextContent('L1');
  expect(container.querySelector('tbody')).toHaveTextContent('L2');
  expect(container.querySelector('thead')).toHaveTextContent('A');
  expect(container.querySelector('thead')).toHaveTextContent('B');
  rerender(<PivotTableChart {...props} />);
  expect(container.querySelector('table')!.textContent).toBe(collapsed);
});

const disabledBaseData = [
  { day: 'D1', lt: 'L1', sales: 10 },
  { day: 'D1', lt: 'L2', sales: 20 },
  { day: 'D2', lt: 'L1', sales: 30 },
];

test.each([['day'], ['day', 'lt']])(
  'runtime controls enable totals over disabled saved flags: %j',
  (...groupbyRows) => {
    const formData = {
      viz_type: 'pivot_table_v2',
      datasource: '1__table',
      groupbyRows,
      groupbyColumns: [],
      metrics: ['sales'],
      metricsLayout: MetricsLayoutEnum.COLUMNS,
      aggregateFunction: 'Sum',
      rowOrder: 'key_a_to_z',
      colOrder: 'key_a_to_z',
      combineMetric: true,
      valueFormat: '.0f',
      rowSubTotals: false,
      colSubTotals: false,
      rowTotals: false,
      colTotals: false,
    };
    const makeProps = (enabled: boolean) =>
      transformProps(
        new ChartProps<QueryFormData>({
          width: 800,
          height: 600,
          theme: supersetTheme,
          formData,
          queriesData: [
            {
              data: disabledBaseData,
              colnames: ['day', 'lt', 'sales'],
              coltypes: [1, 1, 0],
            },
          ],
          ownState: {
            pivot_table_totals: {
              rowSubTotals: enabled,
              colTotals: enabled,
              rowTotals: false,
              colSubTotals: false,
            },
          },
        }),
      );
    const off = makeProps(false);
    const { container, rerender } = render(
      <PivotTableChart
        {...off}
        margin={16}
        legacy_order_by={null}
        order_desc={false}
      />,
    );
    expect(container.querySelector('.pvtRowTotals')).toBeNull();
    expect(container.querySelector('tbody .pvtSubtotalLabel')).toBeNull();
    rerender(
      <PivotTableChart
        {...makeProps(true)}
        margin={16}
        legacy_order_by={null}
        order_desc={false}
      />,
    );
    const total = container.querySelector('.pvtRowTotals');
    expect(total).not.toBeNull();
    expect(total!.querySelector('.pvtRowTotal')).toHaveTextContent('60');
    expect(container.querySelectorAll('tbody .pvtSubtotalLabel').length).toBe(
      groupbyRows.length > 1 ? 2 : 0,
    );
    expect(formData.rowSubTotals).toBe(false);
    expect(formData.colTotals).toBe(false);
  },
);
