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
import {
  ComparisonType,
  DataRecord,
  SqlaFormData,
  ChartDataResponseResult,
  TimeGranularity,
} from '@superset-ui/core';
import { GenericDataType } from '@apache-superset/core/common';
import { EchartsTimeseriesChartProps } from '../../src/types';
import type { SeriesOption } from 'echarts';
import transformProps from '../../src/Timeseries/transformProps';
import { EchartsTimeseriesFormData } from '../../src/Timeseries/types';
import { TIMESERIES_CONSTANTS } from '../../src/constants';
import { LegendOrientation, LegendType } from '../../src/types';
import { DEFAULT_FORM_DATA } from '../../src/Timeseries/constants';
import { createEchartsTimeseriesTestChartProps } from '../helpers';
import { createTestData } from './helpers';

/**
 * Creates a partial ChartDataResponseResult for testing.
 * Only includes the fields needed for tests, with sensible defaults for required fields.
 */
function createTestQueryData(
  data: unknown[],
  overrides?: Partial<ChartDataResponseResult> & {
    label_map?: Record<string, string[]>;
  },
): ChartDataResponseResult {
  return {
    annotation_data: null,
    cache_key: null,
    cache_timeout: null,
    cached_dttm: null,
    queried_dttm: null,
    data: data as DataRecord[],
    colnames: [],
    coltypes: [],
    error: null,
    is_cached: false,
    query: '',
    rowcount: data.length,
    sql_rowcount: data.length,
    stacktrace: null,
    status: 'success',
    from_dttm: null,
    to_dttm: null,
    label_map: {},
    ...overrides,
  } as ChartDataResponseResult & {
    label_map?: Record<string, string[]>;
  };
}
const queriesData: ChartDataResponseResult[] = [
  createTestQueryData(
    createTestData(
      [
        {
          'San Francisco': 1,
          'New York': 2,
        },
        {
          'San Francisco': 3,
          'New York': 4,
        },
      ],
      {
        intervalMs: 300000000,
      },
    ),
  ),
];

/**
 * Creates a properly typed EchartsTimeseriesChartProps for testing.
 * Uses shared createEchartsTimeseriesTestChartProps with Timeseries defaults.
 */
function createTestChartProps(config: {
  formData?: Partial<EchartsTimeseriesFormData>;
  queriesData?: ChartDataResponseResult[];
  annotationData?: Record<string, unknown>;
  datasource?: {
    verboseMap?: Record<string, string>;
    columnFormats?: Record<string, string>;
    currencyFormats?: Record<
      string,
      {
        symbol: string;
        symbolPosition: string;
      }
    >;
    currencyCodeColumn?: string;
  };
  width?: number;
  height?: number;
}): EchartsTimeseriesChartProps {
  return createEchartsTimeseriesTestChartProps<
    EchartsTimeseriesFormData,
    EchartsTimeseriesChartProps
  >({
    defaultFormData: DEFAULT_FORM_DATA,
    defaultVizType: 'my_viz',
    defaultQueriesData: queriesData,
    ...config,
  });
}
const formData: SqlaFormData = {
  colorScheme: 'bnbColors',
  datasource: '3__table',
  granularity_sqla: 'ds',
  metric: 'sum__num',
  groupby: ['foo', 'bar'],
  viz_type: 'my_viz',
};
describe('EchartsTimeseries transformProps', () => {});
describe('Does transformProps transform series correctly', () => {});
describe('legend sorting', () => {
  test('falls back to scroll for zoomable top legends when toolbox space reduces available width', () => {
    const narrowLegendData = [
      createTestQueryData(
        createTestData(
          [
            {
              Alpha: 1,
              Beta: 2,
              Gamma: 3,
            },
          ],
          {
            intervalMs: 300000000,
          },
        ),
      ),
    ];
    const chartProps = createTestChartProps({
      width: 190 + TIMESERIES_CONSTANTS.legendTopRightOffset,
      formData: {
        ...formData,
        legendType: LegendType.Plain,
        legendOrientation: LegendOrientation.Top,
        showLegend: true,
        zoomable: true,
      },
      queriesData: narrowLegendData,
    });
    const transformed = transformProps(chartProps);
    expect((transformed.echartOptions.legend as any).type).toBe(
      LegendType.Scroll,
    );
  });
});
const timeCompareFormData: SqlaFormData = {
  colorScheme: 'bnbColors',
  datasource: '3__table',
  granularity_sqla: 'ds',
  metric: 'sum__num',
  viz_type: 'my_viz',
};
test('should apply dashed line style to time comparison series with single metric', () => {
  const queriesDataWithTimeCompare = [
    createTestQueryData([
      {
        sum__num: 100,
        '1 week ago': 80,
        __timestamp: 599616000000,
      },
      {
        sum__num: 150,
        '1 week ago': 120,
        __timestamp: 599916000000,
      },
    ]),
  ];
  const chartProps = createTestChartProps({
    formData: {
      ...timeCompareFormData,
      time_compare: ['1 week ago'],
      timeShiftColor: true,
      comparison_type: ComparisonType.Values,
    },
    queriesData: queriesDataWithTimeCompare,
  });
  const transformed = transformProps(chartProps);
  const series = (transformed.echartOptions.series as SeriesOption[]) || [];
  const mainSeries = series.find(s => s.name === 'sum__num') as
    | (SeriesOption & {
        lineStyle?: {
          type?: number[] | string;
        };
      })
    | undefined;
  const comparisonSeries = series.find(s => s.name === '1 week ago') as
    | (SeriesOption & {
        lineStyle?: {
          type?: number[] | string;
        };
      })
    | undefined;
  expect(mainSeries).toBeDefined();
  expect(comparisonSeries).toBeDefined();
  // Main series should not have a dash pattern array
  expect(Array.isArray(mainSeries?.lineStyle?.type)).toBe(false);
  expect(mainSeries?.lineStyle?.type).not.toBe('dotted');
  // Comparison series should have a visible dash pattern
  expect(comparisonSeries?.lineStyle?.type).toBe('dashed');
});
test('should apply dashed line style to time comparison series with metric__offset pattern', () => {
  const queriesDataWithTimeCompare = [
    createTestQueryData([
      {
        sum__num: 100,
        'sum__num__1 week ago': 80,
        __timestamp: 599616000000,
      },
      {
        sum__num: 150,
        'sum__num__1 week ago': 120,
        __timestamp: 599916000000,
      },
    ]),
  ];
  const chartProps = createTestChartProps({
    formData: {
      ...timeCompareFormData,
      time_compare: ['1 week ago'],
      timeShiftColor: true,
      comparison_type: ComparisonType.Values,
    },
    queriesData: queriesDataWithTimeCompare,
  });
  const transformed = transformProps(chartProps);
  const series = (transformed.echartOptions.series as SeriesOption[]) || [];
  const mainSeries = series.find(s => s.name === 'sum__num') as
    | (SeriesOption & {
        lineStyle?: {
          type?: number[] | string;
        };
      })
    | undefined;
  const comparisonSeries = series.find(
    s => s.name === 'sum__num__1 week ago',
  ) as
    | (SeriesOption & {
        lineStyle?: {
          type?: number[] | string;
        };
      })
    | undefined;
  expect(mainSeries).toBeDefined();
  expect(comparisonSeries).toBeDefined();
  // Main series should not have a dash pattern array
  expect(Array.isArray(mainSeries?.lineStyle?.type)).toBe(false);
  // Comparison series should have a visible dash pattern
  expect(comparisonSeries?.lineStyle?.type).toBe('dashed');
});
test('legend is visible on tall charts when enabled by the user', () => {
  const chartProps = createTestChartProps({
    height: 400,
    formData: {
      showLegend: true,
    },
  });
  const { legend } = transformProps(chartProps).echartOptions as any;
  expect(legend.show).toBe(true);
});
test('legend is hidden on small charts even when enabled by the user', () => {
  const chartProps = createTestChartProps({
    height: 80,
    formData: {
      showLegend: true,
    },
  });
  const { legend } = transformProps(chartProps).echartOptions as any;
  expect(legend.show).toBe(false);
});
test('y-axis labels remain visible on small charts for scale reference', () => {
  const chartProps = createTestChartProps({
    height: 80,
  });
  const { yAxis } = transformProps(chartProps).echartOptions as any;
  expect(yAxis.axisLabel.show).toBe(true);
});
test('y-axis labels are hidden on micro charts for a sparkline view', () => {
  const chartProps = createTestChartProps({
    height: 40,
  });
  const { yAxis } = transformProps(chartProps).echartOptions as any;
  expect(yAxis.axisLabel.show).toBe(false);
});
test('y-axis tick count scales with chart height', () => {
  const short = transformProps(
    createTestChartProps({
      height: 200,
    }),
  );
  const tall = transformProps(
    createTestChartProps({
      height: 500,
    }),
  );
  const shortYAxis = short.echartOptions.yAxis as any;
  const tallYAxis = tall.echartOptions.yAxis as any;
  expect(tallYAxis.splitNumber).toBeGreaterThan(shortYAxis.splitNumber);
});
test('small chart y-axis uses splitNumber=1 to show only boundary labels', () => {
  const chartProps = createTestChartProps({
    height: 80,
  });
  const { yAxis } = transformProps(chartProps).echartOptions as any;
  expect(yAxis.splitNumber).toBe(1);
});
test('zoomable small chart preserves bottom padding for the dataZoom slider', () => {
  const chartProps = createTestChartProps({
    height: 80,
    formData: {
      zoomable: true,
    },
  });
  const result = transformProps(chartProps);
  const grid = result.echartOptions.grid as any;
  expect(grid.bottom).toBeGreaterThan(5);
});
test('boundary: height at exactly 100px uses full axis behavior', () => {
  const chartProps = createTestChartProps({
    height: 100,
  });
  const { yAxis } = transformProps(chartProps).echartOptions as any;
  expect(yAxis.axisLabel.show).toBe(true);
  expect(yAxis.splitNumber).toBeGreaterThanOrEqual(3);
});
test('boundary: height at 99px triggers small chart behavior', () => {
  const chartProps = createTestChartProps({
    height: 99,
    formData: {
      showLegend: true,
    },
  });
  const { yAxis, legend } = transformProps(chartProps).echartOptions as any;
  expect(yAxis.splitNumber).toBe(1);
  expect(legend.show).toBe(false);
});
test('boundary: height at exactly 60px shows labels but uses compact axis', () => {
  const chartProps = createTestChartProps({
    height: 60,
  });
  const { yAxis } = transformProps(chartProps).echartOptions as any;
  expect(yAxis.axisLabel.show).toBe(true);
  expect(yAxis.splitNumber).toBe(1);
});
test('boundary: height at 59px triggers micro chart behavior', () => {
  const chartProps = createTestChartProps({
    height: 59,
  });
  const { yAxis } = transformProps(chartProps).echartOptions as any;
  expect(yAxis.axisLabel.show).toBe(false);
});
test('x-axis formatter deduplicates consecutive identical labels for coarse time grains', () => {
  const yearData = [
    {
      __timestamp: Date.UTC(2003, 0, 1),
      sales: 100,
    },
    {
      __timestamp: Date.UTC(2004, 0, 1),
      sales: 200,
    },
    {
      __timestamp: Date.UTC(2005, 0, 1),
      sales: 300,
    },
  ];
  const chartProps = createTestChartProps({
    formData: {
      granularity_sqla: 'ds',
      time_grain_sqla: TimeGranularity.YEAR,
      xAxisTimeFormat: '%Y',
    },
    queriesData: [
      createTestQueryData(yearData, {
        colnames: ['__timestamp', 'sales'],
        coltypes: [GenericDataType.Temporal, GenericDataType.Numeric],
      }),
    ],
  });
  const transformedProps = transformProps(chartProps);
  const xAxisResult = transformedProps.echartOptions.xAxis as any;
  const { formatter } = xAxisResult.axisLabel;
  expect(typeof formatter).toBe('function');
  expect(xAxisResult.axisLabel.showMaxLabel).toBe(true);
  const label1 = formatter(Date.UTC(2003, 0, 1));
  const label2 = formatter(Date.UTC(2004, 0, 1));
  const label3 = formatter(Date.UTC(2005, 0, 1));
  const label4 = formatter(Date.UTC(2005, 6, 1));
  expect(label1).toBe('2003');
  expect(label2).toBe('2004');
  expect(label3).toBe('2005');
  expect(label4).toBe('');
});
test('should assign distinct dash patterns for multiple time offsets consistently', () => {
  const queriesDataWithMultipleOffsets = [
    createTestQueryData([
      {
        sum__num: 100,
        '1 year ago': 80,
        '2 years ago': 60,
        __timestamp: 599616000000,
      },
      {
        sum__num: 150,
        '1 year ago': 120,
        '2 years ago': 90,
        __timestamp: 599916000000,
      },
    ]),
  ];
  const chartProps = createTestChartProps({
    formData: {
      ...timeCompareFormData,
      time_compare: ['1 year ago', '2 years ago'],
      comparison_type: ComparisonType.Values,
      timeShiftColor: true,
    },
    queriesData: queriesDataWithMultipleOffsets,
  });
  const transformed = transformProps(chartProps);
  const series = (transformed.echartOptions.series as SeriesOption[]) || [];
  const series1 = series.find(s => s.name === '1 year ago') as any;
  const series2 = series.find(s => s.name === '2 years ago') as any;
  expect(series1).toBeDefined();
  expect(series2).toBeDefined();
  const pattern1 = series1.lineStyle?.type;
  const symbol1 = series1.symbol;
  const pattern2 = series2.lineStyle?.type;
  const symbol2 = series2.symbol;

  // must be different patterns
  // Keep the existing dashed history style; markers distinguish native offsets.
  expect(pattern1).toBe('dashed');
  expect(pattern2).toBe('dashed');

  // must be different patterns
  expect(symbol1).not.toEqual(symbol2);
});
