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
import getFormDataWithExtraFilters, {
  CachedFormDataWithExtraControls,
  GetFormDataWithExtraFiltersArguments,
} from 'src/dashboard/util/charts/getFormDataWithExtraFilters';
import { ChartCustomizationType } from '@superset-ui/core';
import { sliceId as chartId } from 'spec/fixtures/mockChartQueries';

type ChartCustomizationItem = NonNullable<
  GetFormDataWithExtraFiltersArguments['chartCustomizationItems']
>[number];

function createChartCustomization(
  overrides: Partial<ChartCustomizationItem> = {},
): ChartCustomizationItem {
  return {
    id: 'CHART_CUSTOMIZATION-1',
    type: ChartCustomizationType.ChartCustomization,
    name: 'Dynamic Group By',
    filterType: 'chart_customization_dynamic_groupby',
    targets: [{ datasetId: 3, column: { name: 'status' } }],
    scope: { rootPath: [], excluded: [] },
    chartsInScope: [chartId],
    defaultDataMask: {},
    controlValues: {},
    ...overrides,
  };
}

const expectGroupBy = (
  result: CachedFormDataWithExtraControls,
  expected: unknown,
) => {
  expect('groupby' in result).toBe(true);
  if (!('groupby' in result)) {
    throw new Error('Expected groupby to be present in form data');
  }
  expect(result.groupby).toEqual(expected);
};

const expectGroupByLength = (
  result: CachedFormDataWithExtraControls,
  length: number,
) => {
  expect('groupby' in result).toBe(true);
  if (!('groupby' in result)) {
    throw new Error('Expected groupby to be present in form data');
  }
  expect(result.groupby).toHaveLength(length);
};

const getResultFilters = (result: CachedFormDataWithExtraControls) => {
  if (!('filters' in result) || !Array.isArray(result.filters)) {
    return [];
  }

  return result.filters.filter(
    (
      filter,
    ): filter is {
      col: string;
      val: unknown[];
    } =>
      typeof filter === 'object' &&
      filter !== null &&
      'col' in filter &&
      'val' in filter &&
      typeof filter.col === 'string' &&
      Array.isArray(filter.val),
  );
};

const filterId = 'native-filter-1';
const mockChart = {
  id: chartId,
  chartAlert: null,
  chartStatus: null,
  chartUpdateEndTime: null,
  chartUpdateStartTime: 1,
  lastRendered: 1,
  latestQueryFormData: {},
  sliceFormData: null,
  queryController: null,
  queriesResponse: null,
  triggerQuery: false,
  form_data: {
    viz_type: 'filter_select',
    filters: [
      {
        col: 'country_name',
        op: 'IN',
        val: ['United States'],
      },
    ],
    datasource: '123',
    url_params: {},
  },
};
const mockArgs: GetFormDataWithExtraFiltersArguments = {
  chartConfiguration: {},
  chart: mockChart,
  filters: {
    region: ['Spain'],
    color: ['pink', 'purple'],
  },
  sliceId: chartId,
  nativeFilters: {},
  dataMask: {
    [filterId]: {
      id: filterId,
      extraFormData: {},
      filterState: {},
      ownState: {},
    },
  },
  extraControls: {
    stack: 'Stacked',
  },
  allSliceIds: [chartId],
};

test('should include filters from the passed filters', () => {
  const result = getFormDataWithExtraFilters(mockArgs);
  expect(result.extra_filters).toHaveLength(2);
  expect(result.extra_filters[0]).toEqual({
    col: 'region',
    op: 'IN',
    val: ['Spain'],
  });
  expect(result.extra_filters[1]).toEqual({
    col: 'color',
    op: 'IN',
    val: ['pink', 'purple'],
  });
});

test('should compose extra control', () => {
  const result: CachedFormDataWithExtraControls =
    getFormDataWithExtraFilters(mockArgs);
  expect(result.stack).toEqual('Stacked');
});

test('should merge extraFormData from chart customizations', () => {
  const customizationId = 'CHART_CUSTOMIZATION-1';
  const argsWithCustomization: GetFormDataWithExtraFiltersArguments = {
    ...mockArgs,
    dataMask: {
      [customizationId]: {
        id: customizationId,
        extraFormData: {
          time_grain_sqla: 'PT1H',
        },
        filterState: {
          value: ['category1', 'category2'],
        },
        ownState: {},
      },
    },
    chartCustomizationItems: [
      createChartCustomization({
        id: customizationId,
        name: 'Time Grain Customization',
        filterType: 'chart_customization_time_grain',
        targets: [
          {
            datasetId: 123,
            column: { name: 'time_column' },
          },
        ],
        scope: {
          rootPath: [],
          excluded: [],
        },
        chartsInScope: [chartId],
        defaultDataMask: {},
        controlValues: {},
      }),
    ],
  };

  const result = getFormDataWithExtraFilters(argsWithCustomization);
  expect(result).toEqual(expect.objectContaining({ time_grain_sqla: 'PT1H' }));
});

test('should merge both filters and customization extraFormData', () => {
  const customizationId = 'CHART_CUSTOMIZATION-1';
  const argsWithBoth: GetFormDataWithExtraFiltersArguments = {
    ...mockArgs,
    activeFilters: {
      [filterId]: {
        targets: [
          {
            datasetId: 123,
            column: { name: 'country_name' },
          },
        ],
        scope: [chartId],
        values: {
          filters: [
            {
              col: 'country_name',
              op: 'IN',
              val: ['United States'],
            },
          ],
        },
      },
    },
    dataMask: {
      [filterId]: {
        id: filterId,
        extraFormData: {
          filters: [
            {
              col: 'country_name',
              op: 'IN',
              val: ['United States'],
            },
          ],
        },
        filterState: {},
        ownState: {},
      },
      [customizationId]: {
        id: customizationId,
        extraFormData: {
          time_grain_sqla: 'PT1H',
        },
        filterState: {
          value: ['category1'],
        },
        ownState: {},
      },
    },
    chartCustomizationItems: [
      createChartCustomization({
        id: customizationId,
        name: 'Time Grain Customization',
        filterType: 'chart_customization_time_grain',
        targets: [
          {
            datasetId: 123,
            column: { name: 'time_column' },
          },
        ],
        scope: {
          rootPath: [],
          excluded: [],
        },
        chartsInScope: [chartId],
        defaultDataMask: {},
        controlValues: {},
      }),
    ],
  };

  const result = getFormDataWithExtraFilters(argsWithBoth);
  expect(result).toEqual(expect.objectContaining({ time_grain_sqla: 'PT1H' }));
  expect(result.extra_form_data).toBeDefined();
});

const makeGroupByArgs = (
  selectedValue: string | string[],
  baseGroupby: string[] = [],
): GetFormDataWithExtraFiltersArguments => {
  const customizationId = 'CHART_CUSTOMIZATION-groupby-1';
  return {
    ...mockArgs,
    chart: {
      ...mockChart,
      form_data: {
        ...mockChart.form_data,
        viz_type: 'table',
        datasource: '3__table',
        groupby: baseGroupby,
      },
    },
    dataMask: {
      [customizationId]: {
        id: customizationId,
        extraFormData: {},
        filterState: { value: selectedValue },
        ownState: {},
      },
    },
    chartCustomizationItems: [
      createChartCustomization({
        id: customizationId,
      }),
    ],
  };
};

test('dynamic group by does not inject a filter using the selected column name as a value', () => {
  const result = getFormDataWithExtraFilters(makeGroupByArgs(['status']));
  const spuriousFilter = getResultFilters(result).find(
    filter => filter.col === 'status' && filter.val.includes('status'),
  );
  expect(spuriousFilter).toBeUndefined();
  expectGroupBy(result, ['status']);
});

test('dynamic group by still applies when the selected column is already in the base groupby', () => {
  const result = getFormDataWithExtraFilters(
    makeGroupByArgs(['status'], ['status']),
  );
  expectGroupBy(result, ['status']);
});

test('dynamic group by with no selection leaves the base groupby unchanged', () => {
  const result = getFormDataWithExtraFilters(makeGroupByArgs([], ['status']));
  expectGroupBy(result, ['status']);
});

test('dynamic group by ignores empty-string selections and keeps the base groupby', () => {
  const result = getFormDataWithExtraFilters(
    makeGroupByArgs(['', 'status'], ['original_column']),
  );
  expectGroupBy(result, ['status']);
});

test('chord chart ignores dynamic group by selections and keeps the existing source unchanged', () => {
  const result = getFormDataWithExtraFilters({
    ...makeGroupByArgs(['payment_method'], ['status']),
    chart: {
      ...mockChart,
      form_data: {
        ...mockChart.form_data,
        viz_type: 'chord',
        datasource: '3__table',
        groupby: ['status'],
      },
    },
  });

  expectGroupBy(result, ['status']);
});

test('dynamic group by normalizes a single-select string value into a one-item groupby array', () => {
  const result = getFormDataWithExtraFilters(makeGroupByArgs('status'));
  expectGroupBy(result, ['status']);
});

test('structural conflict: metric column blocks groupby override (nonConflictingColumns guard)', () => {
  const customizationId = 'CHART_CUSTOMIZATION-groupby-conflict';
  const argsWithMetricConflict: GetFormDataWithExtraFiltersArguments = {
    ...mockArgs,
    chart: {
      ...mockChart,
      form_data: {
        ...mockChart.form_data,
        viz_type: 'table',
        datasource: '3__table',
        groupby: ['original_column'],
        metrics: ['revenue'],
      },
    },
    dataMask: {
      [customizationId]: {
        id: customizationId,
        extraFormData: {},
        filterState: { value: ['revenue'] },
        ownState: {},
      },
    },
    chartCustomizationItems: [
      createChartCustomization({
        id: customizationId,
        targets: [{ datasetId: 3, column: { name: 'revenue' } }],
      }),
    ],
  };

  const result = getFormDataWithExtraFilters(argsWithMetricConflict);
  expectGroupBy(result, ['original_column']);
});

test('multi-column selection: all selected columns appear in result groupby', () => {
  const result = getFormDataWithExtraFilters(
    makeGroupByArgs(['status', 'product_line']),
  );
  expectGroupBy(result, expect.arrayContaining(['status', 'product_line']));
  expectGroupByLength(result, 2);
});

test('dataset mismatch: display control for a different dataset does not affect the chart', () => {
  const customizationId = 'CHART_CUSTOMIZATION-wrong-dataset';
  const argsWrongDataset: GetFormDataWithExtraFiltersArguments = {
    ...mockArgs,
    chart: {
      ...mockChart,
      form_data: {
        ...mockChart.form_data,
        viz_type: 'table',
        datasource: '3__table',
        groupby: ['original_column'],
      },
    },
    dataMask: {
      [customizationId]: {
        id: customizationId,
        extraFormData: {},
        filterState: { value: ['status'] },
        ownState: {},
      },
    },
    chartCustomizationItems: [
      createChartCustomization({
        id: customizationId,
        targets: [{ datasetId: 999, column: { name: 'status' } }],
      }),
    ],
  };

  const result = getFormDataWithExtraFilters(argsWrongDataset);
  expectGroupBy(result, ['original_column']);
});

test('Scope boundary: display control with chartsInScope:[] does not affect the chart', () => {
  const customizationId = 'CHART_CUSTOMIZATION-groupby-out-of-scope';
  const argsOutOfScope: GetFormDataWithExtraFiltersArguments = {
    ...mockArgs,
    chart: {
      ...mockChart,
      form_data: {
        ...mockChart.form_data,
        viz_type: 'table',
        datasource: '3__table',
        groupby: ['original_column'],
      },
    },
    dataMask: {
      [customizationId]: {
        id: customizationId,
        extraFormData: {},
        filterState: { value: ['replacement_column'] },
        ownState: {},
      },
    },
    chartCustomizationItems: [
      createChartCustomization({
        id: customizationId,
        name: 'Out Of Scope Group By',
        chartsInScope: [],
      }),
    ],
  };

  const result = getFormDataWithExtraFilters(argsOutOfScope);
  expectGroupBy(result, ['original_column']);
});

test('AntV S2 dynamic grouping changes rows and preserves the column axis', () => {
  const args = makeGroupByArgs(['country']);
  args.chart = {
    ...args.chart,
    form_data: {
      ...args.chart.form_data,
      viz_type: 'antv_s2_pivot',
      groupbyRows: ['lt'],
      groupbyColumns: ['biz_day'],
    },
  };
  const result = getFormDataWithExtraFilters(args);
  expect(result).toEqual(
    expect.objectContaining({
      groupbyRows: ['country'],
      groupbyColumns: ['biz_day'],
    }),
  );
});

test.each(['pivot_table_v2', 'antv_s2_pivot'])(
  '%s replaces S2 business rows with the selection while retaining the time axis',
  vizType => {
    const makeArgs = (selection: string[]) => {
      const args = makeGroupByArgs(selection);
      args.chart.form_data = {
        ...args.chart.form_data,
        viz_type: vizType,
        pivot_renderer: 's2',
        groupbyRows: ['biz_day', 'lt'],
        groupbyColumns: ['country'],
        temporal_columns_lookup: { biz_day: true },
      };
      args.chartCustomizationItems![0].controlValues.replaceS2Rows = true;
      return args;
    };
    expect(getFormDataWithExtraFilters(makeArgs(['asin']))).toEqual(
      expect.objectContaining({
        groupbyRows: ['biz_day', 'asin'],
        groupbyColumns: ['country'],
      }),
    );
    expect(
      getFormDataWithExtraFilters(makeArgs(['biz_day', 'country', 'asin'])),
    ).toEqual(
      expect.objectContaining({
        groupbyRows: ['biz_day', 'country', 'asin'],
        groupbyColumns: [],
      }),
    );
    expect(getFormDataWithExtraFilters(makeArgs(['lt']))).toEqual(
      expect.objectContaining({
        groupbyRows: ['biz_day', 'lt'],
        groupbyColumns: ['country'],
      }),
    );
    expect(getFormDataWithExtraFilters(makeArgs([]))).toEqual(
      expect.objectContaining({
        groupbyRows: ['biz_day', 'lt'],
        groupbyColumns: ['country'],
      }),
    );
  },
);

test('native pivot keeps its existing column-grouping behavior', () => {
  const args = makeGroupByArgs(['asin']);
  args.chart.form_data = {
    ...args.chart.form_data,
    viz_type: 'pivot_table_v2',
    pivot_renderer: 'native',
    groupbyRows: ['biz_day', 'lt'],
    groupbyColumns: [],
  };
  expect(getFormDataWithExtraFilters(args)).toEqual(
    expect.objectContaining({
      groupbyRows: ['biz_day', 'lt'],
      groupbyColumns: ['asin'],
    }),
  );
});

test('single-select S2 grouping normalizes a saved multi-selection to one business dimension', () => {
  const args = makeGroupByArgs(['asin', 'country']);
  args.chart.form_data = {
    ...args.chart.form_data,
    viz_type: 'pivot_table_v2',
    pivot_renderer: 's2',
    groupbyRows: ['biz_day', 'lt'],
    groupbyColumns: [],
    temporal_columns_lookup: { biz_day: true },
  };
  args.chartCustomizationItems![0].controlValues.canSelectMultiple = false;
  args.chartCustomizationItems![0].controlValues.replaceS2Rows = true;
  expect(getFormDataWithExtraFilters(args)).toEqual(
    expect.objectContaining({
      groupbyRows: ['biz_day', 'asin'],
      groupbyColumns: [],
    }),
  );
});

test('S2 without the replacement setting retains its existing grouping', () => {
  const args = makeGroupByArgs(['asin']);
  args.chart.form_data = {
    ...args.chart.form_data,
    viz_type: 'pivot_table_v2',
    pivot_renderer: 's2',
    groupbyRows: ['biz_day', 'lt'],
    groupbyColumns: [],
  };
  expect(getFormDataWithExtraFilters(args)).toEqual(
    expect.objectContaining({
      groupbyRows: ['biz_day', 'lt'],
      groupbyColumns: ['asin'],
    }),
  );
});

test('auto dimensionTarget replaces categorical x_axis on bar charts and caps large row_limit', () => {
  const args = makeGroupByArgs(['lt']);
  args.chart.form_data = {
    ...args.chart.form_data,
    viz_type: 'echarts_timeseries_bar',
    x_axis: 'department_label',
    granularity_sqla: 'biz_day',
    temporal_columns_lookup: { biz_day: true },
    groupby: [],
    x_axis_sort: '配送销售额',
    row_limit: 1000,
  };
  args.chartCustomizationItems![0].controlValues.dimensionTarget = 'auto';
  const result = getFormDataWithExtraFilters(args);
  expect(result).toEqual(
    expect.objectContaining({
      x_axis: 'lt',
      x_axis_sort: '配送销售额',
      row_limit: 20,
    }),
  );
});

test('auto dimensionTarget splits both groupby and groupby_b with series_limit on temporal mixed_timeseries', () => {
  const args = makeGroupByArgs(['shop_name']);
  args.chart.form_data = {
    ...args.chart.form_data,
    viz_type: 'mixed_timeseries',
    x_axis: 'biz_day',
    granularity_sqla: 'biz_day',
    temporal_columns_lookup: { biz_day: true },
    groupby: [],
    groupby_b: [],
    row_limit: 10000,
  };
  args.chartCustomizationItems![0].controlValues.dimensionTarget = 'auto';
  args.chartCustomizationItems![0].controlValues.seriesLimit = 10;
  const result = getFormDataWithExtraFilters(args);
  expect(result).toEqual(
    expect.objectContaining({
      x_axis: 'biz_day',
      groupby: ['shop_name'],
      groupby_b: ['shop_name'],
      series_limit: 10,
      series_limit_b: 10,
    }),
  );
});

test('auto dimensionTarget replaces business rows on table-rendered pivot_table_v2 while preserving time rows', () => {
  const args = makeGroupByArgs(['main_pl']);
  args.chart.form_data = {
    ...args.chart.form_data,
    viz_type: 'pivot_table_v2',
    pivot_renderer: 'table',
    groupbyRows: ['biz_day', 'department_label'],
    groupbyColumns: [],
    temporal_columns_lookup: { biz_day: true },
  };
  args.chartCustomizationItems![0].controlValues.dimensionTarget = 'auto';
  const result = getFormDataWithExtraFilters(args);
  expect(result).toEqual(
    expect.objectContaining({
      groupbyRows: ['biz_day', 'main_pl'],
      groupbyColumns: [],
    }),
  );
});

test('raw-mode table skips dynamic groupby safely and crossDatasetByColumnName matches other datasets in scope', () => {
  const rawTableArgs = makeGroupByArgs(['lt']);
  rawTableArgs.chart.form_data = {
    ...rawTableArgs.chart.form_data,
    viz_type: 'table',
    query_mode: 'raw',
    groupby: [],
  };
  rawTableArgs.chartCustomizationItems![0].controlValues.dimensionTarget =
    'auto';
  expect(getFormDataWithExtraFilters(rawTableArgs).groupby).toEqual([]);

  const crossDsArgs = makeGroupByArgs(['lt']);
  crossDsArgs.chart.form_data = {
    ...crossDsArgs.chart.form_data,
    datasource: '185__table',
    viz_type: 'echarts_timeseries_line',
    x_axis: 'biz_day',
    granularity_sqla: 'biz_day',
    temporal_columns_lookup: { biz_day: true },
    groupby: [],
  };
  crossDsArgs.chartCustomizationItems![0].controlValues.dimensionTarget = 'auto';
  crossDsArgs.chartCustomizationItems![0].controlValues.crossDatasetByColumnName =
    true;
  expect(getFormDataWithExtraFilters(crossDsArgs)).toEqual(
    expect.objectContaining({
      groupby: ['lt'],
      series_limit: 10,
    }),
  );
});

test('auto dimensionTarget detects temporal x_axis even when temporal_columns_lookup and granularity_sqla are absent', () => {
  const bizDayArgs = makeGroupByArgs(['department_label']);
  bizDayArgs.chart.form_data = {
    ...bizDayArgs.chart.form_data,
    viz_type: 'mixed_timeseries',
    x_axis: 'biz_day',
    groupby: [],
    groupby_b: [],
    adhoc_filters: [
      { subject: 'biz_day', operator: 'TEMPORAL_RANGE', comparator: 'No filter' },
    ],
  };
  bizDayArgs.chartCustomizationItems![0].controlValues.dimensionTarget = 'auto';
  bizDayArgs.chartCustomizationItems![0].controlValues.seriesLimit = 10;
  expect(getFormDataWithExtraFilters(bizDayArgs)).toEqual(
    expect.objectContaining({
      x_axis: 'biz_day',
      groupby: ['department_label'],
      groupby_b: ['department_label'],
      series_limit: 10,
      series_limit_b: 10,
    }),
  );

  const monthArgs = makeGroupByArgs(['site']);
  monthArgs.chart.form_data = {
    ...monthArgs.chart.form_data,
    viz_type: 'echarts_timeseries_bar',
    x_axis: 'snapshot_month',
    groupby: ['competitor'],
  };
  monthArgs.chartCustomizationItems![0].controlValues.dimensionTarget = 'auto';
  monthArgs.chartCustomizationItems![0].controlValues.seriesLimit = 10;
  expect(getFormDataWithExtraFilters(monthArgs)).toEqual(
    expect.objectContaining({
      x_axis: 'snapshot_month',
      groupby: ['site'],
      series_limit: 10,
    }),
  );

  const monthStartArgs = makeGroupByArgs(['lt']);
  monthStartArgs.chart.form_data = {
    ...monthStartArgs.chart.form_data,
    viz_type: 'echarts_timeseries_line',
    x_axis: 'month_start',
    groupby: [],
  };
  monthStartArgs.chartCustomizationItems![0].controlValues.dimensionTarget =
    'auto';
  expect(getFormDataWithExtraFilters(monthStartArgs)).toEqual(
    expect.objectContaining({
      x_axis: 'month_start',
      groupby: ['lt'],
      series_limit: 10,
    }),
  );

  const sqlCategoricalArgs = makeGroupByArgs(['main_pl']);
  sqlCategoricalArgs.chart.form_data = {
    ...sqlCategoricalArgs.chart.form_data,
    viz_type: 'echarts_timeseries_bar',
    x_axis: {
      expressionType: 'SQL',
      label: 'SKU',
      sqlExpression: "COALESCE(kk_sku, '未归属SKU')",
    },
    groupby: [],
    row_limit: 50,
  };
  sqlCategoricalArgs.chartCustomizationItems![0].controlValues.dimensionTarget =
    'auto';
  expect(getFormDataWithExtraFilters(sqlCategoricalArgs)).toEqual(
    expect.objectContaining({
      x_axis: 'main_pl',
      row_limit: 20,
    }),
  );
});

test('replacePivotRows raises small saved row_limit to 10000 while respecting larger limits and personal rowLimit', () => {
  const smallLimitArgs = makeGroupByArgs(['lt']);
  smallLimitArgs.sliceId = 9001;
  smallLimitArgs.chart.id = 9001;
  smallLimitArgs.chartCustomizationItems![0].chartsInScope = [9001];
  smallLimitArgs.chart.form_data = {
    ...smallLimitArgs.chart.form_data,
    viz_type: 'pivot_table_v2',
    pivot_renderer: 'table',
    groupbyRows: ['biz_day', 'department_label'],
    groupbyColumns: [],
    row_limit: 500,
    temporal_columns_lookup: { biz_day: true },
  };
  smallLimitArgs.chartCustomizationItems![0].controlValues.dimensionTarget =
    'auto';
  expect(getFormDataWithExtraFilters(smallLimitArgs)).toEqual(
    expect.objectContaining({
      groupbyRows: ['biz_day', 'lt'],
      row_limit: 10000,
    }),
  );

  const largeLimitArgs = makeGroupByArgs(['lt']);
  largeLimitArgs.sliceId = 9002;
  largeLimitArgs.chart.id = 9002;
  largeLimitArgs.chartCustomizationItems![0].chartsInScope = [9002];
  largeLimitArgs.chart.form_data = {
    ...smallLimitArgs.chart.form_data,
    row_limit: 50000,
  };
  largeLimitArgs.chartCustomizationItems![0].controlValues.dimensionTarget =
    'auto';
  expect(getFormDataWithExtraFilters(largeLimitArgs)).toEqual(
    expect.objectContaining({
      row_limit: 50000,
    }),
  );

  const personalLimitArgs = makeGroupByArgs(['lt']);
  personalLimitArgs.sliceId = 9003;
  personalLimitArgs.chart.id = 9003;
  personalLimitArgs.chartCustomizationItems![0].chartsInScope = [9003];
  personalLimitArgs.chart.form_data = {
    ...smallLimitArgs.chart.form_data,
    row_limit: 500,
  };
  personalLimitArgs.rowLimit = 2000;
  personalLimitArgs.chartCustomizationItems![0].controlValues.dimensionTarget =
    'auto';
  expect(getFormDataWithExtraFilters(personalLimitArgs)).toEqual(
    expect.objectContaining({
      row_limit: 2000,
    }),
  );
});
