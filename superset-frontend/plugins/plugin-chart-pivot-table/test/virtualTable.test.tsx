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
import { render, fireEvent, waitFor } from 'spec/helpers/testing-library';
import PivotTableChart from '../src/PivotTableChart';
import { MetricsLayoutEnum, type PivotTableProps } from '../src/types';
import { PIVOT_RATIO_AGGREGATE_FUNCTION } from '../src/plugin/pivotRatioMetrics';

test('a windowed table keeps full totals, repeated parent labels, frozen cells and last-row interactions', async () => {
  const context = jest.fn();
  const data = Array.from({ length: 1500 }, (_, index) => ({
    day: 'D',
    lt: `L${String(index).padStart(4, '0')}`,
    sales: index + 1,
    rate: (index + 1) / 2,
    num: index + 1,
    den: 2,
  }));
  const props = {
    data,
    groupbyRows: ['day', 'lt'],
    groupbyColumns: [],
    metrics: ['sales', 'rate'],
    height: 600,
    width: 900,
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
    valueFormat: '.0f',
    columnFormats: { rate: '.2f' },
    currencyFormats: {},
    verboseMap: {},
    metricAggregateFunctions: { rate: PIVOT_RATIO_AGGREGATE_FUNCTION },
    metricRatioComponents: {
      rate: { numeratorLabel: 'num', denominatorLabel: 'den' },
    },
    metricColorFormatters: [],
    dateFormatters: {},
    setDataMask: jest.fn(),
    onContextMenu: context,
    frozenColumnCount: 1,
  } as unknown as PivotTableProps;
  const view = render(
    <>
      <style>{`
        table tbody tr, table tbody td {
          height: 40px !important;
          min-height: 40px !important;
          padding: 6px 9px !important;
        }
        table tbody td > div { max-height: 20px; overflow: hidden; }
      `}</style>
      <PivotTableChart {...props} />
    </>,
  );
  const scroll = view.container.querySelector<HTMLDivElement>(
    '[data-personal-sort-scroll]',
  )!;
  const table = view.container.querySelector('table')!;
  const body = table.tBodies[0];
  expect(
    getComputedStyle(body.querySelector('tr[aria-hidden] td > div')!).maxHeight,
  ).toBe('none');
  scroll.getBoundingClientRect = () => ({ top: 0, height: 600 }) as DOMRect;
  body.getBoundingClientRect = () =>
    ({ top: 48 - scroll.scrollTop }) as DOMRect;
  expect(body.querySelectorAll('[role=gridcell]').length).toBeLessThan(100);
  expect(table).toHaveAttribute('aria-rowcount', '1504');
  expect(body.querySelector('tr.pvtRowTotals')).toHaveTextContent('1125750');
  expect(body.querySelector('tr.pvtRowTotals')).toHaveTextContent('375.25');
  await waitFor(() =>
    expect(table.querySelector('[data-pivot-frozen]')).toBeTruthy(),
  );
  scroll.scrollTop = 48048;
  fireEvent.scroll(scroll);
  await waitFor(() => expect(body).toHaveTextContent('L1499'));
  const first = body.querySelector<HTMLTableRowElement>(
    'tr[data-pivot-row-key]',
  )!;
  expect(first.querySelector('th')).toHaveTextContent('D');
  expect(first.querySelector('th')!.rowSpan).toBeLessThanOrEqual(
    body.querySelectorAll('tr[data-pivot-row-key]').length,
  );
  fireEvent.contextMenu(first.querySelector('td')!);
  expect(context).toHaveBeenLastCalledWith(
    0,
    0,
    expect.objectContaining({
      drillToDetail: expect.arrayContaining([
        expect.objectContaining({ col: 'day', val: 'D' }),
        expect.objectContaining({
          col: 'lt',
          val: first.querySelectorAll('th')[1].textContent,
        }),
      ]),
    }),
  );
  fireEvent.click(first.querySelector('.toggle')!);
  await waitFor(() =>
    expect(body.querySelectorAll('tr[data-pivot-row-key]')).toHaveLength(1),
  );
  expect(body.querySelector('tr.pvtRowTotals')).toHaveTextContent('1125750');
});
