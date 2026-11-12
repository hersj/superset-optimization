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
import { GenericDataType } from '@apache-superset/core/common';
import { ChartProps, QueryFormData } from '@superset-ui/core';
import { supersetTheme } from '@apache-superset/core/theme';
import controlPanel from './controlPanel';
import transformProps from './transformProps';

test('formats date-only row dimensions with a Chinese weekday', () => {
  const transformed = transformProps({
    width: 400,
    height: 300,
    formData: {
      dateFormat: '%Y-%m-%d（%a）',
      groupbyRows: ['配送日期'],
      groupbyColumns: [],
      metrics: [],
    },
    rawFormData: {},
    queriesData: [
      {
        data: [{ 配送日期: '2026-08-02' }],
        colnames: ['配送日期'],
        coltypes: [GenericDataType.Temporal],
      },
    ],
    hooks: {},
    filterState: {},
    datasource: {},
  } as any) as any;

  expect(transformed.dateFormatters.配送日期('2026-08-02')).toBe(
    '2026-08-02（周日）',
  );
});

test('formats millisecond date timestamps with a Chinese weekday', () => {
  const transformed = transformProps({
    width: 400,
    height: 300,
    formData: {
      dateFormat: '%Y-%m-%d（%a）',
      groupbyRows: ['配送日期'],
      groupbyColumns: [],
      metrics: [],
    },
    rawFormData: { time_grain_sqla: 'P1D' },
    queriesData: [
      {
        data: [{ 配送日期: 1785600000000 }],
        colnames: ['配送日期'],
        coltypes: [GenericDataType.Temporal],
      },
    ],
    hooks: {},
    filterState: {},
    datasource: {},
  } as any) as any;

  expect(transformed.dateFormatters.配送日期(1785600000000)).toBe(
    '2026-08-02（周日）',
  );
});

test('formats the selected D3 weekday value after form-data key conversion', () => {
  const transformed = transformProps(
    new ChartProps<QueryFormData>({
      width: 400,
      height: 300,
      formData: {
        date_format: '%Y-%m-%d（%a）',
        time_grain_sqla: 'P1D',
        groupbyRows: ['配送日期'],
        groupbyColumns: [],
        metrics: [],
      } as any,
      queriesData: [
        {
          data: [{ 配送日期: 1766505600000 }],
          colnames: ['配送日期'],
          coltypes: [GenericDataType.Temporal],
        },
      ],
      hooks: {},
      filterState: {},
      datasource: {},
    }),
  ) as any;

  expect(transformed.dateFormatters.配送日期(1766505600000)).toBe(
    '2025-12-24（周三）',
  );
});

test('formats date dimensions when the query reports epoch values as numeric', () => {
  const chartProps = new ChartProps<QueryFormData>({
    width: 400,
    height: 300,
    formData: {
      date_format: '%Y-%m-%d（%a）',
      time_grain_sqla: 'P1D',
      groupbyRows: ['配送日期'],
      groupbyColumns: [],
      metrics: [],
    } as any,
    queriesData: [
      {
        data: [{ 配送日期: 1766505600000 }],
        colnames: ['配送日期'],
        coltypes: [GenericDataType.Numeric],
      },
    ],
    hooks: {},
    filterState: {},
    datasource: {
      columns: [{ column_name: '配送日期', is_dttm: true }],
    },
  });

  expect(chartProps.datasource.columns).toEqual([
    { column_name: '配送日期', is_dttm: true },
  ]);

  const transformed = transformProps(chartProps) as any;

  expect(transformed.dateFormatters.配送日期(1766505600000)).toBe(
    '2025-12-24（周三）',
  );
});

test('uses the custom filter extra time grain instead of the saved daily grain', () => {
  const chartProps = new ChartProps<QueryFormData>({
    width: 400,
    height: 300,
    formData: {
      date_format: '%Y-%m-%d（%a）',
      time_grain_sqla: 'P1D',
      extra_form_data: { time_grain_sqla: 'P3M_FISCAL' },
      groupbyRows: ['配送日期'],
      groupbyColumns: [],
      metrics: [],
    } as any,
    queriesData: [
      {
        data: [{ 配送日期: 1766505600000 }],
        colnames: ['配送日期'],
        coltypes: [GenericDataType.Temporal],
      },
    ],
    hooks: {},
    filterState: {},
    datasource: {},
  });
  const transformed = transformProps(chartProps) as any;

  expect(transformed.dateFormatters.配送日期(1766505600000)).toBe('2025年Q3');
});

test('offers the Chinese weekday date format', () => {
  const config = controlPanel as any;
  const dateFormatControl =
    config.controlPanelSections[2].controlSetRows[2][0].config;

  expect(dateFormatControl.choices).toContainEqual([
    '%Y-%m-%d（%a）',
    'YYYY-MM-DD（周几）',
  ]);
});

test('chart-local summary flags override saved defaults, including explicit false', () => {
  const formData: QueryFormData = {
    viz_type: 'pivot_table_v2',
    datasource: '',
    groupbyRows: [],
    groupbyColumns: [],
    metrics: ['sales'],
    rowSubTotals: true,
    colSubTotals: true,
    rowTotals: false,
    colTotals: false,
  };
  const chartProps = new ChartProps<QueryFormData>({
    width: 400,
    height: 300,
    formData,
    theme: supersetTheme,
    queriesData: [
      { data: [{ sales: 10 }], colnames: ['sales'], coltypes: [0] },
    ],
    ownState: {
      pivot_table_totals: {
        rowSubTotals: false,
        colSubTotals: false,
        rowTotals: true,
        colTotals: true,
      },
    },
  });
  expect(transformProps(chartProps)).toEqual(
    expect.objectContaining({
      rowSubTotals: false,
      colSubTotals: false,
      rowTotals: true,
      colTotals: true,
    }),
  );
  expect(formData.rowSubTotals).toBe(true);
  expect(
    transformProps(
      new ChartProps<QueryFormData>({
        width: 400,
        height: 300,
        theme: supersetTheme,
        formData,
        queriesData: [
          { data: [{ sales: 10 }], colnames: ['sales'], coltypes: [0] },
        ],
      }),
    ),
  ).toEqual(
    expect.objectContaining({
      rowSubTotals: true,
      colSubTotals: true,
      rowTotals: false,
      colTotals: false,
    }),
  );
});
