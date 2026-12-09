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
  DataMask,
  DataMaskStateWithId,
  DataRecordFilters,
  DataRecordValue,
  ensureIsArray,
  getColumnLabel,
  getCustomPeriodComparison,
  JsonObject,
  normalizePersonalSort,
  PartialFilters,
  PersonalChartSort,
  ChartCustomization,
  QueryFormColumn,
  QueryFormData,
  VizType,
} from '@superset-ui/core';
import {
  ChartConfiguration,
  ChartQueryPayload,
  ActiveFilters,
} from 'src/dashboard/types';
import { getExtraFormData } from 'src/dashboard/components/nativeFilters/utils';
import { isChartCustomization } from 'src/dashboard/components/nativeFilters/FiltersConfigModal/utils';
import { isEqual } from 'lodash';
import { areObjectsEqual } from 'src/reduxUtils';
import {
  isSingleColumnDimensionChart,
  limitColumnsForChartType,
  isChartWithoutGroupBy,
} from './chartTypeLimitations';
import getEffectiveExtraFilters from './getEffectiveExtraFilters';
import { getAllActiveFilters } from '../activeAllDashboardFilters';

interface CachedFormData {
  extra_form_data?: JsonObject;
  extra_filters: {
    col: string;
    op: string;
    val: DataRecordValue[];
  }[];
  own_color_scheme?: string;
  color_scheme?: string;
  color_namespace?: string;
  chart_id: number;
  label_colors?: Record<string, string>;
  shared_label_colors?: string[];
  map_label_colors?: Record<string, string>;
  chart_customization?: JsonObject;
  layer_filter_scope?: {
    [filterId: string]: number[];
  };
  filter_data_mapping?: {
    [filterId: string]: any[];
  };
}

export type CachedFormDataWithExtraControls = CachedFormData & {
  [key: string]: any;
};

const cachedFiltersByChart: Record<number, DataRecordFilters> = {};
const cachedFormdataByChart: Record<
  number,
  CachedFormData & {
    dataMask: DataMask;
    extraControls: Record<string, string | boolean | null | string[]>;
    nativeFilters: PartialFilters;
    chartCustomizationItems?: ChartCustomization[];
    personalRowLimit?: number;
    personalSortInput?: PersonalChartSort | null;
  }
> = {};

export interface GetFormDataWithExtraFiltersArguments {
  chartConfiguration: ChartConfiguration;
  chartCustomizationItems?: ChartCustomization[];
  chart: ChartQueryPayload;
  filters: DataRecordFilters;
  colorScheme?: string;
  ownColorScheme?: string;
  colorNamespace?: string;
  sliceId: number;
  dataMask: DataMaskStateWithId;
  nativeFilters: PartialFilters;
  extraControls: Record<string, string | boolean | null | string[]>;
  labelsColor?: Record<string, string>;
  labelsColorMap?: Record<string, string>;
  sharedLabelsColors?: string[];
  allSliceIds: number[];
  chartCustomization?: JsonObject;
  personalSort?: import('@superset-ui/core').PersonalChartSort | null;
  rowLimit?: number;
  activeFilters?: ActiveFilters;
}

const createFilterDataMapping = (
  dataMask: DataMaskStateWithId,
  filterIdsAppliedOnChart: string[],
): { [filterId: string]: any[] } => {
  const filterDataMapping: { [filterId: string]: any[] } = {};

  filterIdsAppliedOnChart.forEach(filterId => {
    const filterFormData = getExtraFormData(dataMask, [filterId]);
    if (filterFormData.filters && filterFormData.filters.length > 0) {
      filterDataMapping[filterId] = filterFormData.filters;
    }
  });

  return filterDataMapping;
};

function extractColumnNames(columns: unknown[]): string[] {
  const columnNames: string[] = [];
  if (Array.isArray(columns)) {
    columns.forEach((col: unknown) => {
      if (typeof col === 'string') {
        columnNames.push(col);
      } else if (col && typeof col === 'object' && 'column_name' in col) {
        columnNames.push((col as { column_name: string }).column_name);
      }
    });
  }
  return columnNames;
}

type DynamicDimensionTarget = 'auto' | 'groupby' | 'x_axis' | 'pivot_rows';

const DEFAULT_DYNAMIC_SERIES_LIMIT = 10;
const DEFAULT_CATEGORICAL_X_AXIS_ROW_LIMIT = 20;
const DEFAULT_PIE_ROW_LIMIT = 15;
const DEFAULT_DYNAMIC_PIVOT_ROW_LIMIT = 10000;

const TEMPORAL_COLUMN_NAME_RE =
  /^(?:ds|dt|dttm|ts|date|datetime|day|week|month|quarter|year|biz_day|biz_date|biz_month|month_start|month_end|week_start|week_end|snapshot_month|snapshot_date|snapshot_at|stat_month|stat_date|.*_(?:date|day|month|week|time|at|dttm|ts|dt|month_start|week_start)|.*(?:日期|时间))$/i;

function isTemporalColumn(
  column: QueryFormColumn | undefined,
  formData: JsonObject | undefined,
): boolean {
  if (!column) return false;
  const name = getColumnLabel(column);
  if (!name) return false;
  if (formData?.temporal_columns_lookup?.[name]) return true;
  if (name === formData?.granularity_sqla) return true;
  const adhocFilters = [
    ...ensureIsArray(formData?.adhoc_filters),
    ...ensureIsArray(formData?.adhoc_filters_b),
  ];
  if (
    adhocFilters.some(
      (filter: any) =>
        filter?.operator === 'TEMPORAL_RANGE' && filter?.subject === name,
    )
  ) {
    return true;
  }
  return TEMPORAL_COLUMN_NAME_RE.test(name.trim());
}

function isAxisChartType(chartType: string | undefined): boolean {
  return Boolean(
    chartType?.startsWith('echarts_timeseries') ||
      chartType?.startsWith('echarts_area') ||
      chartType === 'mixed_timeseries',
  );
}

function buildExistingColumnsSet(
  chart: ChartQueryPayload,
  skipPivotColumns: boolean,
  skipXAxis: boolean,
): Set<string> {
  const existingColumns = new Set<string>();
  const chartType = chart.form_data?.viz_type;

  const xAxisColumn = chart.form_data?.x_axis;
  if (
    xAxisColumn &&
    !skipXAxis &&
    chartType !== 'heatmap' &&
    chartType !== 'heatmap_v2'
  ) {
    const xAxisLabel = getColumnLabel(xAxisColumn);
    if (xAxisLabel) {
      existingColumns.add(xAxisLabel);
    }
  }

  const metrics = chart.form_data?.metrics || [];
  metrics.forEach((metric: any) => {
    if (typeof metric === 'string') {
      existingColumns.add(metric);
    } else if (metric && typeof metric === 'object' && 'column' in metric) {
      const metricColumn = metric.column;
      if (typeof metricColumn === 'string') {
        existingColumns.add(metricColumn);
      } else if (
        metricColumn &&
        typeof metricColumn === 'object' &&
        'column_name' in metricColumn
      ) {
        existingColumns.add(metricColumn.column_name);
      }
    }
  });

  const seriesColumn = chart.form_data?.series;
  if (seriesColumn) existingColumns.add(seriesColumn);

  const entityColumn = chart.form_data?.entity;
  if (entityColumn) existingColumns.add(entityColumn);

  const targetColumn = chart.form_data?.target;
  if (targetColumn) existingColumns.add(targetColumn);

  if (chartType === 'box_plot') {
    const boxPlotColumns = extractColumnNames(chart.form_data?.columns || []);
    boxPlotColumns.forEach(col => existingColumns.add(col));
  }

  if (
    (chartType === 'pivot_table_v2' || chartType === 'antv_s2_pivot') &&
    !skipPivotColumns
  ) {
    const pivotColumns = extractColumnNames(
      chart.form_data?.groupbyColumns || [],
    );
    pivotColumns.forEach(col => existingColumns.add(col));
  }

  return existingColumns;
}

function applyChartSpecificGroupBy(
  chartType: string,
  groupByColumns: string[],
  existingGroupBy: string[],
  xAxisColumn?: QueryFormColumn,
): any {
  const groupByFormData: any = {};

  if (groupByColumns.length === 0) return groupByFormData;

  const xAxisLabel = xAxisColumn ? getColumnLabel(xAxisColumn) : undefined;

  if (
    chartType?.startsWith('echarts_timeseries') ||
    chartType?.startsWith('echarts_area')
  ) {
    if (xAxisLabel) {
      const nonConflictingGroupByColumns = groupByColumns.filter(
        columnName => columnName !== xAxisLabel,
      );
      groupByFormData.groupby =
        nonConflictingGroupByColumns.length > 0
          ? nonConflictingGroupByColumns
          : existingGroupBy;
    } else {
      groupByFormData.groupby =
        groupByColumns.length > 0 ? groupByColumns : existingGroupBy;
    }
  } else if (chartType === 'mixed_timeseries') {
    const nonConflicting = xAxisLabel
      ? groupByColumns.filter(columnName => columnName !== xAxisLabel)
      : groupByColumns;
    if (nonConflicting.length > 0) {
      groupByFormData.groupby = nonConflicting;
      groupByFormData.groupby_b = nonConflicting;
    }
  } else if (chartType === 'pie') {
    groupByFormData.groupby = [groupByColumns[0]];
  } else if (chartType === 'word_cloud') {
    const { limitedColumns } = limitColumnsForChartType(
      chartType,
      groupByColumns,
    );
    groupByFormData.series = limitedColumns[0];
    groupByFormData.groupby = [];
  } else if (chartType === 'heatmap' || chartType === 'heatmap_v2') {
    groupByFormData.groupby =
      groupByColumns.length > 0
        ? [groupByColumns[0]]
        : existingGroupBy.filter(col => col !== xAxisLabel);
  } else if (chartType === 'waterfall') {
    const { limitedColumns } = limitColumnsForChartType(
      chartType,
      groupByColumns,
    );
    groupByFormData.groupby = [limitedColumns[0]];
  } else if (chartType === 'sunburst_v2') {
    groupByFormData.columns = groupByColumns;
    groupByFormData.groupby = [];
  } else if (chartType === 'graph_chart') {
    const { limitedColumns } = limitColumnsForChartType(
      chartType,
      groupByColumns,
    );
    groupByFormData.source = limitedColumns[0];
    if (limitedColumns.length > 1) {
      groupByFormData.target = limitedColumns[1];
    }
  } else if (chartType === 'sankey_v2') {
    const { limitedColumns } = limitColumnsForChartType(
      chartType,
      groupByColumns,
    );
    groupByFormData.source = limitedColumns[0];
    if (limitedColumns.length > 1) {
      groupByFormData.target = limitedColumns[1];
    }
  } else if (['chord'].includes(chartType)) {
    groupByFormData.groupby =
      groupByColumns.length > 0 ? [groupByColumns[0]] : existingGroupBy;
  } else if (chartType === 'bubble_v2') {
    const { limitedColumns } = limitColumnsForChartType(
      chartType,
      groupByColumns,
    );
    groupByFormData.series = limitedColumns[0];
    if (limitedColumns.length > 1) {
      groupByFormData.entity = limitedColumns[1];
    }
    groupByFormData.groupby = [];
  } else if (chartType === 'antv_s2_pivot') {
    groupByFormData.groupbyRows = groupByColumns;
  } else if (chartType === 'pivot_table_v2') {
    groupByFormData.groupbyColumns = groupByColumns;
  } else if (chartType === 'treemap_v2') {
    groupByFormData.groupby = groupByColumns;
  } else {
    groupByFormData.groupby = groupByColumns;
  }

  return groupByFormData;
}

function resolveSeriesLimitCap(
  existingLimit: unknown,
  cap: number,
): number | undefined {
  if (!Number.isFinite(cap) || cap <= 0) {
    return undefined;
  }
  const existingNum = Number(existingLimit);
  if (!Number.isFinite(existingNum) || existingNum <= 0 || existingNum > cap) {
    return cap;
  }
  return undefined;
}

function processGroupByCustomizations(
  chartCustomizationItems: ChartCustomization[],
  chart: ChartQueryPayload,
  groupByState: Record<
    string,
    { selectedValues: string[]; hasInteracted: boolean }
  >,
): {
  groupby?: string[];
  groupby_b?: string[];
  order_by_cols?: string[];
  x_axis?: string;
  x_axis_sort?: string;
  series?: string;
  columns?: string[];
  entity?: string;
  source?: string;
  target?: string;
  groupbyColumns?: QueryFormColumn[];
  groupbyRows?: QueryFormColumn[];
  series_limit?: number;
  series_limit_b?: number;
  row_limit?: number;
  row_limit_b?: number;
} {
  if (!chartCustomizationItems || chartCustomizationItems.length === 0) {
    return {};
  }

  const chartDataset = chart.form_data?.datasource;
  if (!chartDataset) {
    return {};
  }

  const chartDatasetParts = String(chartDataset).split('__');
  const chartDatasetId = chartDatasetParts[0];

  const matchingCustomizations = chartCustomizationItems.filter(item => {
    if (item.removed) return false;

    const targetDataset = item.targets?.[0]?.datasetId;
    if (!targetDataset) return false;

    const targetDatasetId = String(targetDataset);
    const crossDataset =
      item.controlValues?.crossDatasetByColumnName === true;
    const datasetMatches = crossDataset || chartDatasetId === targetDatasetId;
    const chartMatches =
      item.chartsInScope == null || item.chartsInScope.includes(chart.id);

    return datasetMatches && chartMatches;
  });

  if (matchingCustomizations.length === 0) {
    return {};
  }

  const chartType = chart.form_data?.viz_type;
  if (
    isChartWithoutGroupBy(chartType) ||
    chartType === 'chord' ||
    (chartType === 'table' && chart.form_data?.query_mode === 'raw')
  ) {
    return {};
  }

  const explicitTarget = matchingCustomizations.find(
    item =>
      typeof item.controlValues?.dimensionTarget === 'string' &&
      item.controlValues.dimensionTarget.length > 0,
  )?.controlValues?.dimensionTarget as DynamicDimensionTarget | undefined;

  const isPivotChart =
    chartType === 'pivot_table_v2' || chartType === 'antv_s2_pivot';
  const replacePivotRows =
    (isPivotChart &&
      (explicitTarget === 'auto' || explicitTarget === 'pivot_rows')) ||
    ((chartType === 'antv_s2_pivot' ||
      (chartType === 'pivot_table_v2' &&
        chart.form_data?.pivot_renderer === 's2')) &&
      matchingCustomizations.some(
        item => item.controlValues?.replaceS2Rows === true,
      ));

  const xAxisColumn = chart.form_data?.x_axis;
  const xAxisIsTemporal = isTemporalColumn(xAxisColumn, chart.form_data);
  const replaceXAxis =
    isAxisChartType(chartType) &&
    Boolean(xAxisColumn) &&
    (explicitTarget === 'x_axis' ||
      (explicitTarget === 'auto' && !xAxisIsTemporal));

  const existingColumns = buildExistingColumnsSet(
    chart,
    replacePivotRows,
    replaceXAxis,
  );
  const existingGroupBy = ensureIsArray(chart.form_data?.groupby);

  const groupByColumns: string[] = [];
  let orderByConfig: string[] | undefined;
  let heatmapColumnAdded = false;

  matchingCustomizations.forEach(item => {
    if (!item.targets?.[0]) return;

    const groupById = item.id;
    const groupByInfo = groupByState[groupById];

    if (!groupByInfo) {
      return;
    }

    const selectedValues = (groupByInfo.selectedValues || []).filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
    const columnNames =
      item.controlValues?.canSelectMultiple === false
        ? selectedValues.slice(0, 1)
        : selectedValues;

    if (columnNames.length === 0) {
      return;
    }

    const nonConflictingColumns = columnNames.filter(
      columnName => !existingColumns.has(columnName),
    );

    if (nonConflictingColumns.length === 0) {
      return;
    }

    if (isSingleColumnDimensionChart(chartType)) {
      if (!heatmapColumnAdded && nonConflictingColumns.length > 0) {
        const firstColumn = nonConflictingColumns[0];
        if (!groupByColumns.includes(firstColumn)) {
          groupByColumns.push(firstColumn);
          heatmapColumnAdded = true;
        }
      }
      if (nonConflictingColumns.length > 1) {
        limitColumnsForChartType(chartType, nonConflictingColumns);
      }
    } else {
      nonConflictingColumns.forEach(columnName => {
        if (!groupByColumns.includes(columnName)) {
          groupByColumns.push(columnName);
        }
      });
    }

    const sortMetric = item.controlValues?.sortMetric;
    const sortAscending = item.controlValues?.sortAscending;
    if (sortMetric) {
      orderByConfig = [JSON.stringify([sortMetric, !sortAscending])];
    }
  });

  if (groupByColumns.length === 0) {
    return {};
  }

  let groupByFormData: any;
  if (replaceXAxis) {
    const nextXAxis = groupByColumns[0];
    const oldXAxisLabel = getColumnLabel(xAxisColumn);
    groupByFormData = { x_axis: nextXAxis };
    if (existingGroupBy.some(col => getColumnLabel(col) === nextXAxis)) {
      groupByFormData.groupby = existingGroupBy.filter(
        col => getColumnLabel(col) !== nextXAxis,
      );
    }
    if (chartType === 'mixed_timeseries') {
      const existingGroupByB = ensureIsArray(chart.form_data?.groupby_b);
      if (existingGroupByB.some(col => getColumnLabel(col) === nextXAxis)) {
        groupByFormData.groupby_b = existingGroupByB.filter(
          col => getColumnLabel(col) !== nextXAxis,
        );
      }
    }
    if (
      chart.form_data?.x_axis_sort &&
      oldXAxisLabel &&
      chart.form_data.x_axis_sort === oldXAxisLabel
    ) {
      groupByFormData.x_axis_sort = nextXAxis;
    }
    const existingRowLimit = Number(chart.form_data?.row_limit);
    if (
      !Number.isFinite(existingRowLimit) ||
      existingRowLimit <= 0 ||
      existingRowLimit > 30
    ) {
      groupByFormData.row_limit = DEFAULT_CATEGORICAL_X_AXIS_ROW_LIMIT;
      if (chartType === 'mixed_timeseries') {
        groupByFormData.row_limit_b = DEFAULT_CATEGORICAL_X_AXIS_ROW_LIMIT;
      }
    }
  } else {
    groupByFormData = applyChartSpecificGroupBy(
      chartType,
      groupByColumns,
      existingGroupBy,
      xAxisColumn,
    );
  }

  if (groupByColumns.length && replacePivotRows) {
    // Keep the time axis while replacing business dimensions on pivot rows.
    const timeRows = ensureIsArray<QueryFormColumn>(
      chart.form_data?.groupbyRows,
    ).filter(column => isTemporalColumn(column, chart.form_data));
    const timeNames = new Set(timeRows.map(getColumnLabel));
    groupByFormData.groupbyRows = [
      ...timeRows,
      ...groupByColumns.filter(column => !timeNames.has(column)),
    ];
    groupByFormData.groupbyColumns = ensureIsArray<QueryFormColumn>(
      chart.form_data?.groupbyColumns,
    ).filter(column => !groupByColumns.includes(getColumnLabel(column)));
    // Switching a low-cardinality pivot (e.g. department, row_limit=500) to a
    // finer dimension (e.g. lt / sku) must not immediately truncate or abort
    // custom period comparisons; personalRowLimit still overrides if set.
    const existingRowLimit = Number(chart.form_data?.row_limit);
    if (
      !Number.isFinite(existingRowLimit) ||
      existingRowLimit <= 0 ||
      existingRowLimit < DEFAULT_DYNAMIC_PIVOT_ROW_LIMIT
    ) {
      groupByFormData.row_limit = DEFAULT_DYNAMIC_PIVOT_ROW_LIMIT;
    }
  }

  // Apply Top-N series guard on temporal line/bar/mixed series splits & pies
  const configuredSeriesLimit = matchingCustomizations.find(
    item => typeof item.controlValues?.seriesLimit === 'number',
  )?.controlValues?.seriesLimit as number | undefined;
  const effectiveSeriesLimit =
    configuredSeriesLimit !== undefined
      ? configuredSeriesLimit
      : explicitTarget
        ? DEFAULT_DYNAMIC_SERIES_LIMIT
        : 0;

  if (
    effectiveSeriesLimit > 0 &&
    !replaceXAxis &&
    isAxisChartType(chartType) &&
    ensureIsArray(groupByFormData.groupby).length > 0
  ) {
    const cappedA = resolveSeriesLimitCap(
      chart.form_data?.series_limit ?? chart.form_data?.limit,
      effectiveSeriesLimit,
    );
    if (cappedA !== undefined) {
      groupByFormData.series_limit = cappedA;
    }
    if (chartType === 'mixed_timeseries') {
      const cappedB = resolveSeriesLimitCap(
        chart.form_data?.series_limit_b ?? chart.form_data?.limit_b,
        effectiveSeriesLimit,
      );
      if (cappedB !== undefined) {
        groupByFormData.series_limit_b = cappedB;
      }
    }
  }

  if (chartType === 'pie' && explicitTarget) {
    const existingPieLimit = Number(chart.form_data?.row_limit);
    if (
      !Number.isFinite(existingPieLimit) ||
      existingPieLimit <= 0 ||
      existingPieLimit > 20
    ) {
      groupByFormData.row_limit = DEFAULT_PIE_ROW_LIMIT;
    }
  }

  if (orderByConfig) {
    groupByFormData.order_by_cols = orderByConfig;
  }

  return groupByFormData;
}

// this function merge chart's formData with dashboard filters value,
// and generate a new formData which will be used in the new query.
// filters param only contains those applicable to this chart.
export default function getFormDataWithExtraFilters({
  chart,
  filters,
  nativeFilters,
  chartConfiguration,
  chartCustomizationItems,
  colorScheme,
  ownColorScheme,
  colorNamespace,
  sliceId,
  dataMask,
  extraControls,
  labelsColor,
  labelsColorMap,
  sharedLabelsColors,
  allSliceIds,
  chartCustomization,
  rowLimit,
  personalSort,
  activeFilters: passedActiveFilters,
}: GetFormDataWithExtraFiltersArguments) {
  const cachedFormData = cachedFormdataByChart[sliceId];
  const dataMaskEqual = areObjectsEqual(cachedFormData?.dataMask, dataMask, {
    ignoreUndefined: true,
  });
  const nativeFiltersEqual = areObjectsEqual(
    cachedFormData?.nativeFilters,
    nativeFilters,
    { ignoreUndefined: true },
  );
  if (
    areObjectsEqual(
      cachedFormData?.temporal_columns_lookup,
      chart.form_data?.temporal_columns_lookup,
      { ignoreUndefined: true },
    ) &&
    areObjectsEqual(
      cachedFormData?.personalSortInput,
      personalSort ?? null,
    ) &&
    cachedFormData?.personalRowLimit === rowLimit &&
    cachedFiltersByChart[sliceId] === filters &&
    areObjectsEqual(cachedFormData?.own_color_scheme, ownColorScheme) &&
    areObjectsEqual(cachedFormData?.color_scheme, colorScheme) &&
    areObjectsEqual(cachedFormData?.color_namespace, colorNamespace, {
      ignoreUndefined: true,
    }) &&
    areObjectsEqual(cachedFormData?.label_colors, labelsColor, {
      ignoreUndefined: true,
    }) &&
    areObjectsEqual(cachedFormData?.map_label_colors, labelsColorMap, {
      ignoreUndefined: true,
    }) &&
    isEqual(cachedFormData?.shared_label_colors, sharedLabelsColors) &&
    !!cachedFormData &&
    dataMaskEqual &&
    nativeFiltersEqual &&
    areObjectsEqual(cachedFormData?.extraControls, extraControls, {
      ignoreUndefined: true,
    }) &&
    areObjectsEqual(cachedFormData?.chart_customization, chartCustomization, {
      ignoreUndefined: true,
    }) &&
    areObjectsEqual(
      cachedFormData?.chartCustomizationItems,
      chartCustomizationItems,
      { ignoreUndefined: true },
    )
  ) {
    return cachedFormData;
  }

  const activeFilters: ActiveFilters =
    passedActiveFilters ||
    getAllActiveFilters({
      chartConfiguration,
      nativeFilters,
      dataMask,
      allSliceIds,
    });

  let extraData: JsonObject = {};
  const filterIdsAppliedOnChart = Object.entries(activeFilters)
    .filter(([, activeFilter]) => activeFilter.scope.includes(chart.id))
    .map(([filterId]) => filterId);

  if (filterIdsAppliedOnChart.length) {
    const aggregatedFormData = getExtraFormData(
      dataMask,
      filterIdsAppliedOnChart,
    );
    extraData = {
      extra_form_data: aggregatedFormData,
    };

    const isDeckMultiChart = chart.form_data?.viz_type === 'deck_multi';
    const hasLayerScopeInActiveFilters =
      passedActiveFilters &&
      Object.values(passedActiveFilters).some(filter => filter.layerScope);

    if (isDeckMultiChart || hasLayerScopeInActiveFilters) {
      const filterDataMapping = createFilterDataMapping(
        dataMask,
        filterIdsAppliedOnChart,
      );
      extraData.filter_data_mapping = filterDataMapping;
    }
  }

  let layerFilterScope: { [filterId: string]: number[] } | undefined;

  const isDeckMultiChart = chart.form_data?.viz_type === 'deck_multi';
  const hasLayerScopeInActiveFilters =
    passedActiveFilters &&
    Object.values(passedActiveFilters).some(filter => filter.layerScope);

  if (isDeckMultiChart || hasLayerScopeInActiveFilters) {
    layerFilterScope = {};

    Object.entries(activeFilters).forEach(([filterId, activeFilter]) => {
      if (activeFilter.layerScope?.[chart.id]) {
        layerFilterScope![filterId] = activeFilter.layerScope[chart.id];
      }
    });

    if (Object.keys(layerFilterScope).length === 0) {
      layerFilterScope = undefined;
    }
  }

  const groupByState: Record<
    string,
    { selectedValues: string[]; hasInteracted: boolean }
  > = {};
  const customizationIds: string[] = [];
  Object.entries(dataMask).forEach(([key, mask]) => {
    if (isChartCustomization(key)) {
      const customization = chartCustomizationItems?.find(
        item => item.id === key,
      );
      const isInScope =
        customization &&
        (customization.chartsInScope == null ||
          customization.chartsInScope.includes(chart.id));

      if (isInScope) {
        customizationIds.push(key);
      }

      const selectedValues = mask.filterState?.value;
      groupByState[key] = {
        selectedValues: Array.isArray(selectedValues)
          ? selectedValues
          : typeof selectedValues === 'string'
            ? [selectedValues]
            : [],
        hasInteracted: mask.filterState?.value !== undefined,
      };
    }
  });

  const groupByCustomizations =
    chartCustomizationItems?.filter(
      item => item.filterType === 'chart_customization_dynamic_groupby',
    ) || [];

  const groupByFormData = processGroupByCustomizations(
    groupByCustomizations,
    chart,
    groupByState,
  );

  const customizationExtraFormData =
    customizationIds.length > 0
      ? getExtraFormData(dataMask, customizationIds)
      : {};

  const formData: CachedFormDataWithExtraControls = {
    ...chart.form_data,
    chart_id: chart.id,
    label_colors: labelsColor,
    shared_label_colors: sharedLabelsColors,
    map_label_colors: labelsColorMap,
    ...(colorScheme && { color_scheme: colorScheme }),
    ...(ownColorScheme && {
      own_color_scheme: ownColorScheme,
    }),
    extra_filters: getEffectiveExtraFilters(filters),
    ...extraData,
    ...extraControls,
    ...groupByFormData,
    ...customizationExtraFormData,
    ...(chartCustomization && { chart_customization: chartCustomization }),
    ...(layerFilterScope && { layer_filter_scope: layerFilterScope }),
  };

  formData.personal_sort =
    normalizePersonalSort(personalSort, formData as unknown as QueryFormData) ??
    null;

  if (Number.isInteger(rowLimit) && rowLimit! > 0) {
    formData.row_limit = rowLimit;
    if (formData.viz_type === 'mixed_timeseries')
      formData.row_limit_b = rowLimit;
  }

  /**
   * 功能审计（可重写规格）：看板对比开关的最终表单覆盖
   * - 功能目的与触发方式：看板右上角关闭对比后，在图表查询表单完成全部筛选与自定义项合并时执行。
   * - 输入契约：extraControls 显式含 time_compare 时代表用户操作；值为偏移字符串、字符串数组或空数组。
   * - 输出契约：返回表单的顶层 time_compare 与 extra_form_data.time_compare 都等于该显式值。
   * - 处理流程：先合并图表配置、原生筛选器、图表自定义项和其他控制，再由看板控制做最后覆盖。
   * - 业务规则：只有显式存在的 time_compare 才覆盖；空数组表示关闭对比，未提供时保留原有配置。
   * - 状态与副作用：只改变本次查询表单及其内存缓存，不写数据库、图表配置或用户偏好。
   * - 外部依赖：时序查询构造读取 extra_form_data.time_compare，必须与顶层值保持一致。
   * - 异常与边界：没有原生筛选器或自定义项时仍可写入空数组；其他控制字段不受影响。
   * - 不变量与约束：最终覆盖优先级高于所有筛选器和自定义项，数字显示和图例状态不在此处处理。
   * - 验证方式：测试覆盖原生偏移及图表自定义项再次写入偏移时仍保持空数组。
   * - 点选边界：TEMPORAL_RANGE 数组保留并集；先应用显式关闭，再将启用的比较规范为“上一选中区间”。
   *   只有绑定日期确实为时间轴/行维度时保留比较，无时间轴的合计图清空比较；混合图两查询同步关闭。
   *   不以默认 granularity_sqla 单独证明存在时间轴，不修改保存的图表参数；定向测试覆盖卡片、饼图、时序和关闭状态。
   */
  if (Object.prototype.hasOwnProperty.call(extraControls, 'time_compare')) {
    formData.time_compare = extraControls.time_compare;
    formData.extra_form_data = {
      ...(formData.extra_form_data as JsonObject | undefined),
      time_compare: extraControls.time_compare,
    };
    if (
      !ensureIsArray(extraControls.time_compare).length &&
      [VizType.BigNumber, VizType.BigNumberTotal].includes(formData.viz_type)
    ) {
      formData.comparison_enabled = false;
      formData.compare_lag = 0;
    }
    if (
      !ensureIsArray(extraControls.time_compare).length &&
      formData.extra_form_data.custom_form_data?.custom_period_comparison
    ) {
      formData.extra_form_data.custom_form_data = {
        ...formData.extra_form_data.custom_form_data,
        custom_period_comparison: null,
      };
    }
  }
  const customPeriod = getCustomPeriodComparison(formData);
  const timeComparisonCharts: string[] = [
    VizType.Area,
    VizType.Timeseries,
    VizType.Bar,
    VizType.Line,
    VizType.SmoothLine,
    VizType.Scatter,
    VizType.Step,
    VizType.MixedTimeseries,
  ];
  if (customPeriod && timeComparisonCharts.includes(formData.viz_type)) {
    // Keep each chart's comparison_type; only replace its comparison period.
    const comparison = [customPeriod.comparisonTimeRange];
    formData.time_compare = comparison;
    formData.extra_form_data = {
      ...formData.extra_form_data,
      time_compare: comparison,
    };
    if (formData.viz_type === VizType.MixedTimeseries) {
      formData.time_compare_b = comparison;
    }
  }
  const pointFilters = formData.extra_form_data?.filters?.filter(
    (filter: { op?: string; val?: unknown }) =>
      filter.op === 'TEMPORAL_RANGE' && Array.isArray(filter.val),
  );
  if (pointFilters?.length) {
    // 无时间轴的饼图/指标卡只显示并集合计；不能把合计伪装为B/A比较。
    const axes = [
      formData.x_axis,
      ...(formData.is_timeseries || formData.viz_type === 'mixed_timeseries'
        ? [formData.granularity_sqla]
        : []),
      ...ensureIsArray(formData.groupbyRows),
    ];
    const hasSelectedTimeAxis = pointFilters.some((filter: { col: string }) =>
      axes.some(
        axis =>
          axis === filter.col ||
          (axis &&
            typeof axis === 'object' &&
            axis.sqlExpression === filter.col),
      ),
    );
    const enabled =
      ensureIsArray(
        formData.extra_form_data?.time_compare ?? formData.time_compare,
      ).length > 0;
    const comparison = hasSelectedTimeAxis && enabled ? ['上一选中区间'] : [];
    formData.time_compare = comparison;
    if (formData.viz_type === 'mixed_timeseries') {
      formData.time_compare_b =
        Object.prototype.hasOwnProperty.call(extraControls, 'time_compare_b') &&
        !ensureIsArray(extraControls.time_compare_b).length
          ? []
          : comparison;
    }
    formData.extra_form_data = {
      ...formData.extra_form_data,
      time_compare: comparison,
    };
  }
  cachedFiltersByChart[sliceId] = filters;
  cachedFormdataByChart[sliceId] = {
    ...formData,
    personalRowLimit: rowLimit,
    personalSortInput: personalSort ?? null,
    dataMask,
    extraControls,
    nativeFilters,
    chartCustomizationItems,
    ...(chartCustomization && { chart_customization: chartCustomization }),
  };

  return formData;
}
