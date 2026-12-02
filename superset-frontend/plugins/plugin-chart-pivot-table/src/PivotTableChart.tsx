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
  useCallback,
  useMemo,
  useRef,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { MinusSquareOutlined, PlusSquareOutlined } from '@ant-design/icons';
import { t } from '@apache-superset/core/translation';
import {
  AdhocMetric,
  BinaryQueryObjectFilterClause,
  Currency,
  CurrencyFormatter,
  DataRecordValue,
  FeatureFlag,
  getColumnLabel,
  getNumberFormatter,
  getSelectedText,
  getTimeFormatter,
  hasMixedCurrencies,
  isAdhocColumn,
  isFeatureEnabled,
  isPhysicalColumn,
  normalizeCurrency,
  NumberFormatter,
  TimeGranularity,
} from '@superset-ui/core';
import { styled, useTheme } from '@apache-superset/core/theme';
import {
  aggregatorTemplates,
  naturalSort,
  PivotTable,
  sortAs,
} from './react-pivottable';
import {
  createCustomPeriodAggregator,
  unpivotCustomPeriodData,
  PERIOD_COLUMNS,
  PERIOD_KEY,
} from './plugin/customPeriodComparison';
import {
  FilterType,
  MetricsLayoutEnum,
  PivotTableProps,
  PivotTableStylesProps,
  SelectedFiltersType,
} from './types';
import {
  PIVOT_ABSOLUTE_RATIO_AGGREGATE_FUNCTION,
  PIVOT_CALENDAR_AVERAGE_FUNCTION,
  PIVOT_RATIO_AGGREGATE_FUNCTION,
  PIVOT_RATIO_DENOMINATOR_FIELD,
  PIVOT_RATIO_NUMERATOR_FIELD,
  unpivotPivotTableData,
} from './plugin/pivotRatioMetrics';

const Styles = styled.div<PivotTableStylesProps>`
  ${({ height, width, margin }) => `
      margin: ${margin}px;
      height: ${height - margin * 2}px;
      width: ${
        typeof width === 'string' ? parseInt(width, 10) : width - margin * 2
      }px;
 `}
`;

const PivotTableWrapper = styled.div`
  ${({ theme }) => `
    height: 100%;
    max-width: inherit;
    overflow: auto;

    &:has(> [data-pivot-s2]) {
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    > [role="note"] { flex-shrink: 0; }

    /* Chrome/Safari/Edge webkit scrollbar styling */
    &::-webkit-scrollbar {
      width: 8px;
      height: 8px;
    }

    &::-webkit-scrollbar-track {
      background: ${theme.colorFillQuaternary};
    }

    &::-webkit-scrollbar-thumb {
      background: ${theme.colorFillSecondary};
      border-radius: ${theme.borderRadiusSM}px;

      &:hover {
        background: ${theme.colorFillTertiary};
      }
    }

    &::-webkit-scrollbar-corner {
      background: ${theme.colorFillQuaternary};
    }

    /* Firefox scrollbar styling */
    scrollbar-width: thin;
    scrollbar-color: ${theme.colorFillSecondary} ${theme.colorFillQuaternary};
  `}
`;

const METRIC_KEY = t('Metric');
const vals = ['value'];

const StyledPlusSquareOutlined = styled(PlusSquareOutlined)`
  stroke: ${({ theme }) => theme.colorBorderSecondary};
  stroke-width: 16px;
`;

const StyledMinusSquareOutlined = styled(MinusSquareOutlined)`
  stroke: ${({ theme }) => theme.colorBorderSecondary};
  stroke-width: 16px;
`;

/** Aggregator with currency tracking support */
interface CurrencyTrackingAggregator {
  getCurrencies?: () => string[];
}

type BaseFormatter = NumberFormatter | CurrencyFormatter;

/** Create formatter that handles AUTO mode with per-cell currency detection */
const createCurrencyAwareFormatter = (
  baseFormatter: BaseFormatter,
  currencyConfig: Currency | undefined,
  d3Format: string,
  fallbackCurrency?: string,
  nullValue?: string,
): ((value: number, aggregator?: CurrencyTrackingAggregator) => string) => {
  const isAutoMode = currencyConfig?.symbol === 'AUTO';

  return (value: number, aggregator?: CurrencyTrackingAggregator): string => {
    if (value === null || value === undefined) {
      // Saved progress labels describe missing values, not a running update.
      return !nullValue || nullValue === '待更新' ? '-' : nullValue;
    }

    // If not AUTO mode, use base formatter directly
    if (!isAutoMode) {
      return baseFormatter(value);
    }

    // AUTO mode: check aggregator for currency tracking
    if (aggregator && typeof aggregator.getCurrencies === 'function') {
      const currencies = aggregator.getCurrencies();

      if (currencies && currencies.length > 0) {
        if (hasMixedCurrencies(currencies)) {
          return getNumberFormatter(d3Format)(value);
        }

        const detectedCurrency = normalizeCurrency(currencies[0]);
        if (detectedCurrency && currencyConfig) {
          const cellFormatter = new CurrencyFormatter({
            currency: {
              symbol: detectedCurrency,
              symbolPosition: currencyConfig.symbolPosition,
            },
            d3Format,
          });
          return cellFormatter(value);
        }
      }
    }

    // Fallback: use detected_currency from API response if available
    if (fallbackCurrency && currencyConfig) {
      const normalizedFallback = normalizeCurrency(fallbackCurrency);
      if (normalizedFallback) {
        const fallbackFormatter = new CurrencyFormatter({
          currency: {
            symbol: normalizedFallback,
            symbolPosition: currencyConfig.symbolPosition,
          },
          d3Format,
        });
        return fallbackFormatter(value);
      }
    }

    // Final fallback to neutral format
    return getNumberFormatter(d3Format)(value);
  };
};

const aggregatorsFactory = (
  formatter: NumberFormatter,
  preserveNulls = false,
) => ({
  Count: aggregatorTemplates.count(formatter),
  'Count Unique Values': aggregatorTemplates.countUnique(formatter),
  'List Unique Values': aggregatorTemplates.listUnique(', ', formatter),
  Sum: aggregatorTemplates.sum(formatter, preserveNulls),
  Average: aggregatorTemplates.average(formatter),
  [PIVOT_RATIO_AGGREGATE_FUNCTION]: () =>
    aggregatorTemplates.sumOverSum(formatter)([
      PIVOT_RATIO_NUMERATOR_FIELD,
      PIVOT_RATIO_DENOMINATOR_FIELD,
    ]),
  [PIVOT_CALENDAR_AVERAGE_FUNCTION]: () =>
    aggregatorTemplates.sumOverSum(
      formatter,
      false,
      true,
    )([PIVOT_RATIO_NUMERATOR_FIELD, PIVOT_RATIO_DENOMINATOR_FIELD]),
  'Calendar days': () =>
    aggregatorTemplates.sumOverSum(
      formatter,
      false,
      'count',
    )(['value', 'value']),
  [PIVOT_ABSOLUTE_RATIO_AGGREGATE_FUNCTION]: () =>
    aggregatorTemplates.sumOverSum(
      formatter,
      true,
    )([PIVOT_RATIO_NUMERATOR_FIELD, PIVOT_RATIO_DENOMINATOR_FIELD]),
  Median: aggregatorTemplates.median(formatter),
  'Sample Variance': aggregatorTemplates.var(1, formatter),
  'Sample Standard Deviation': aggregatorTemplates.stdev(1, formatter),
  Minimum: aggregatorTemplates.min(formatter),
  Maximum: aggregatorTemplates.max(formatter),
  First: aggregatorTemplates.first(formatter),
  Last: aggregatorTemplates.last(formatter),
  'Sum as Fraction of Total': aggregatorTemplates.fractionOf(
    aggregatorTemplates.sum(),
    'total',
    formatter,
  ),
  'Sum as Fraction of Rows': aggregatorTemplates.fractionOf(
    aggregatorTemplates.sum(),
    'row',
    formatter,
  ),
  'Sum as Fraction of Columns': aggregatorTemplates.fractionOf(
    aggregatorTemplates.sum(),
    'col',
    formatter,
  ),
  'Count as Fraction of Total': aggregatorTemplates.fractionOf(
    aggregatorTemplates.count(),
    'total',
    formatter,
  ),
  'Count as Fraction of Rows': aggregatorTemplates.fractionOf(
    aggregatorTemplates.count(),
    'row',
    formatter,
  ),
  'Count as Fraction of Columns': aggregatorTemplates.fractionOf(
    aggregatorTemplates.count(),
    'col',
    formatter,
  ),
});

/* If you change this logic, please update the corresponding Python
 * function (https://github.com/apache/superset/blob/master/superset/charts/post_processing.py),
 * or reach out to @betodealmeida.
 */
export default function PivotTableChart(props: PivotTableProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const {
    data,
    queryData,
    pivotRenderer,
    height,
    width,
    groupbyRows: groupbyRowsRaw,
    groupbyColumns: groupbyColumnsRaw,
    metrics,
    colOrder,
    rowOrder,
    aggregateFunction,
    transposePivot,
    combineMetric,
    rowSubtotalPosition,
    colSubtotalPosition,
    colTotals,
    colSubTotals,
    rowTotals,
    rowSubTotals,
    rowExpandDepth,
    valueFormat,
    currencyFormat,
    currencyCodeColumn,
    detectedCurrency,
    emitCrossFilters,
    setDataMask,
    selectedFilters,
    verboseMap,
    columnFormats,
    currencyFormats,
    metricAggregateFunctions,
    metricRatioComponents = {},
    calendarTimeColumn,
    customPeriodComparison = false,
    customPeriodComparisonLabel,
    customPeriodTemporalDimensions = [],
    customPeriodInline = false,
    customPeriod,
    customPeriodTimeGrain,
    periodAggregation,
    metricsLayout,
    metricColorFormatters,
    dateFormatters,
    onContextMenu,
    timeGrainSqla,
    allowRenderHtml,
    pivotNumberFormatRules,
    pivotNullValue,
    dimensionLabelOverrides = {},
    frozenColumnCount = 0,
    frozenColumnKey,
    columnWidths,
    freezeMetricIds = {},
    personalSort,
    personalSortEnabled = false,
    personalSortOrder,
    ownState = {},
  } = props;

  const theme = useTheme();

  // Base formatter without currency-awareness (for non-AUTO mode or as fallback)
  const baseFormatter = useMemo(
    () =>
      currencyFormat?.symbol && currencyFormat.symbol !== 'AUTO'
        ? new CurrencyFormatter({
            currency: currencyFormat,
            d3Format: valueFormat,
          })
        : getNumberFormatter(valueFormat),
    [valueFormat, currencyFormat],
  );

  // Currency-aware formatter for AUTO mode support
  const defaultFormatter = useMemo(
    () =>
      createCurrencyAwareFormatter(
        baseFormatter,
        currencyFormat,
        valueFormat,
        detectedCurrency ?? undefined,
        pivotNullValue,
      ),
    [
      baseFormatter,
      currencyFormat,
      valueFormat,
      detectedCurrency,
      pivotNullValue,
    ],
  );
  const customFormatsArray = useMemo(
    () =>
      Array.from(
        new Set([
          ...Object.keys(columnFormats || {}),
          ...Object.keys(currencyFormats || {}),
        ]),
      ).map(metricName => [
        metricName,
        columnFormats[metricName] || valueFormat,
        currencyFormats[metricName] || currencyFormat,
      ]),
    [columnFormats, currencyFormat, currencyFormats, valueFormat],
  );
  const hasCustomMetricFormatters = customFormatsArray.length > 0;
  const metricAggregatorNames = useMemo(() => {
    if (customPeriodComparison) {
      return {
        [METRIC_KEY]: Object.fromEntries(
          metrics.map(metric => {
            const name =
              typeof metric === 'string' ? metric : (metric.label as string);
            return [name, `Custom period: ${name}`];
          }),
        ),
      };
    }
    const aggregateEntries = Object.entries(
      metricAggregateFunctions || {},
    ).filter(([, aggregateName]) => Boolean(aggregateName));
    return aggregateEntries.length
      ? {
          [METRIC_KEY]: Object.fromEntries(aggregateEntries),
        }
      : undefined;
  }, [metricAggregateFunctions, customPeriodComparison, metrics]);
  const metricFormatters = useMemo(
    () =>
      hasCustomMetricFormatters
        ? {
            [METRIC_KEY]: Object.fromEntries(
              customFormatsArray.map(([metric, d3Format, currency]) => {
                // Create base formatter
                const metricBaseFormatter =
                  currency && (currency as Currency).symbol !== 'AUTO'
                    ? new CurrencyFormatter({
                        currency: currency as Currency,
                        d3Format: d3Format as string,
                      })
                    : getNumberFormatter(d3Format as string);

                // Wrap with currency-aware formatter for AUTO mode support
                return [
                  metric,
                  createCurrencyAwareFormatter(
                    metricBaseFormatter,
                    currency as Currency | undefined,
                    d3Format as string,
                    detectedCurrency ?? undefined,
                    pivotNullValue,
                  ),
                ];
              }),
            ),
          }
        : undefined,
    [
      customFormatsArray,
      hasCustomMetricFormatters,
      detectedCurrency,
      pivotNullValue,
    ],
  );

  const metricNames = useMemo(
    () =>
      metrics.map((metric: string | AdhocMetric) =>
        typeof metric === 'string' ? metric : (metric.label as string),
      ),
    [metrics],
  );

  const comparisonAggregatorsFactory = useMemo(
    () => (formatter: NumberFormatter) => ({
      ...aggregatorsFactory(formatter, pivotNullValue !== undefined),
      'Custom period': () =>
        createCustomPeriodAggregator(formatter, false, false, false, {
          inline: customPeriodInline,
          metricKey: METRIC_KEY,
        }),
      ...Object.fromEntries(
        metricNames.map(name => [
          `Custom period: ${name}`,
          () =>
            createCustomPeriodAggregator(
              formatter,
              Boolean(metricRatioComponents[name]),
              metricAggregateFunctions?.[name] ===
                PIVOT_ABSOLUTE_RATIO_AGGREGATE_FUNCTION,
              String(columnFormats[name] || valueFormat).includes('%'),
              {
                ...periodAggregation?.[name],
                inline: customPeriodInline,
                metricKey: METRIC_KEY,
              },
            ),
        ]),
      ),
    }),
    [
      pivotNullValue,
      metricNames,
      metricRatioComponents,
      metricAggregateFunctions,
      columnFormats,
      valueFormat,
      customPeriodInline,
      periodAggregation,
    ],
  );

  const unpivotedData = useMemo(() => {
    const dimensions =
      pivotRenderer === 's2'
        ? [...groupbyRowsRaw, ...groupbyColumnsRaw]
            .map(getColumnLabel)
            .concat(currencyCodeColumn ? [currencyCodeColumn] : [])
        : undefined;
    return customPeriodComparison
      ? unpivotCustomPeriodData(
          data,
          metricNames,
          metricRatioComponents,
          METRIC_KEY,
          currencyCodeColumn,
          calendarTimeColumn,
          dimensions,
          customPeriodInline,
          periodAggregation,
        )
      : unpivotPivotTableData(
          data,
          metricNames,
          metricRatioComponents,
          METRIC_KEY,
          currencyCodeColumn,
          calendarTimeColumn,
          dimensions,
          pivotNullValue !== undefined,
        );
  }, [
    data,
    pivotNullValue,
    metricNames,
    pivotRenderer,
    groupbyRowsRaw,
    groupbyColumnsRaw,
    currencyCodeColumn,
    metricRatioComponents,
    periodAggregation,
    customPeriodComparison,
    customPeriodInline,
    calendarTimeColumn,
  ]);
  const groupbyRows = useMemo(
    () => groupbyRowsRaw.map(getColumnLabel),
    [groupbyRowsRaw],
  );
  const groupbyColumns = useMemo(
    () => groupbyColumnsRaw.map(getColumnLabel),
    [groupbyColumnsRaw],
  );
  const namesMapping = useMemo(
    () => ({ ...verboseMap, ...dimensionLabelOverrides }),
    [dimensionLabelOverrides, verboseMap],
  );

  const sorters = useMemo(
    () => ({
      [METRIC_KEY]: sortAs(metricNames),
      ...(customPeriodComparison
        ? {
            [PERIOD_KEY]: sortAs(PERIOD_COLUMNS),
            ...Object.fromEntries(
              customPeriodTemporalDimensions.map(name => [name, naturalSort]),
            ),
          }
        : {}),
    }),
    [metricNames, customPeriodComparison, customPeriodTemporalDimensions],
  );

  const [rows, cols] = useMemo(() => {
    let [rows_, cols_] = transposePivot
      ? [groupbyColumns, groupbyRows]
      : [groupbyRows, groupbyColumns];

    if (metricsLayout === MetricsLayoutEnum.ROWS) {
      rows_ = combineMetric ? [...rows_, METRIC_KEY] : [METRIC_KEY, ...rows_];
    } else {
      cols_ = combineMetric ? [...cols_, METRIC_KEY] : [METRIC_KEY, ...cols_];
    }
    if (customPeriodComparison && !customPeriodInline) {
      if (metricsLayout === MetricsLayoutEnum.ROWS)
        rows_.splice(rows_.indexOf(METRIC_KEY) + 1, 0, PERIOD_KEY);
      else cols_.splice(cols_.indexOf(METRIC_KEY) + 1, 0, PERIOD_KEY);
    }
    return [rows_, cols_];
  }, [
    combineMetric,
    customPeriodComparison,
    customPeriodInline,
    groupbyColumns,
    groupbyRows,
    metricsLayout,
    transposePivot,
  ]);

  const normalizeTemporalFilterValue = useCallback(
    (value: unknown): string | number | boolean => {
      if (typeof value === 'number' && Number.isFinite(value)) {
        return getTimeFormatter(undefined, TimeGranularity.DAY)(value);
      }
      if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
        const parsed = Number(value.trim());
        if (Number.isFinite(parsed)) {
          return getTimeFormatter(undefined, TimeGranularity.DAY)(parsed);
        }
      }
      return value as string | number | boolean;
    },
    [],
  );

  const handleChange = useCallback(
    (filters: SelectedFiltersType) => {
      const filterKeys = Object.keys(filters);
      const groupby = [...groupbyRowsRaw, ...groupbyColumnsRaw];
      setDataMask({
        extraFormData: {
          filters:
            filterKeys.length === 0
              ? undefined
              : filterKeys.map(key => {
                  const val = filters?.[key];
                  const col =
                    groupby.find(item => {
                      if (isPhysicalColumn(item)) {
                        return item === key;
                      }
                      if (isAdhocColumn(item)) {
                        return item.label === key;
                      }
                      return false;
                    }) ?? '';
                  if (val === null || val === undefined)
                    return {
                      col,
                      op: 'IS NULL',
                    };
                  const isTemporalCol = Boolean(dateFormatters[key]);
                  return {
                    col,
                    op: 'IN',
                    val: isTemporalCol
                      ? val.map(v => normalizeTemporalFilterValue(v))
                      : (val as (string | number | boolean)[]),
                    ...(isTemporalCol && timeGrainSqla
                      ? { grain: timeGrainSqla }
                      : {}),
                  };
                }),
        },
        filterState: {
          value:
            filters && Object.keys(filters).length
              ? Object.values(filters)
              : null,
          selectedFilters:
            filters && Object.keys(filters).length ? filters : null,
        },
      });
    },
    [
      dateFormatters,
      groupbyColumnsRaw,
      groupbyRowsRaw,
      normalizeTemporalFilterValue,
      setDataMask,
      timeGrainSqla,
    ],
  );

  const isActiveFilterValue = useCallback(
    (key: string, val: DataRecordValue) => {
      if (!selectedFilters || !selectedFilters[key]) return false;
      return selectedFilters[key].some((filterVal: DataRecordValue) => {
        if (filterVal === val) return true;
        if (filterVal instanceof Date && val instanceof Date) {
          return filterVal.getTime() === val.getTime();
        }
        return false;
      });
    },
    [selectedFilters],
  );

  const getCrossFilterDataMask = useCallback(
    (value: { [key: string]: string }) => {
      if (!value) {
        return undefined;
      }

      const [key, val] = Object.entries(value)[0];
      if (
        customPeriodComparison &&
        (key === PERIOD_KEY ||
          key === METRIC_KEY ||
          customPeriodTemporalDimensions.includes(key))
      )
        return undefined;
      let values = { ...selectedFilters };
      if (isActiveFilterValue(key, val)) {
        values = {};
      } else {
        values = { [key]: [val] };
      }

      const filterKeys = Object.keys(values);
      const groupby = [...groupbyRowsRaw, ...groupbyColumnsRaw];
      return {
        dataMask: {
          extraFormData: {
            filters:
              filterKeys.length === 0
                ? undefined
                : filterKeys.map(key => {
                    const val = values?.[key];
                    const col =
                      groupby.find(item => {
                        if (isPhysicalColumn(item)) {
                          return item === key;
                        }
                        if (isAdhocColumn(item)) {
                          return item.label === key;
                        }
                        return false;
                      }) ?? '';
                    if (val === null || val === undefined)
                      return {
                        col,
                        op: 'IS NULL' as const,
                      };
                    const isTemporalCol = Boolean(dateFormatters[key]);
                    return {
                      col,
                      op: 'IN' as const,
                      val: isTemporalCol
                        ? val.map(v => normalizeTemporalFilterValue(v))
                        : (val as (string | number | boolean)[]),
                      ...(isTemporalCol && timeGrainSqla
                        ? { grain: timeGrainSqla }
                        : {}),
                    };
                  }),
          },
          filterState: {
            value:
              values && Object.keys(values).length
                ? Object.values(values)
                : null,
            selectedFilters:
              values && Object.keys(values).length ? values : null,
          },
        },
        isCurrentValueSelected: isActiveFilterValue(key, val),
      };
    },
    [
      dateFormatters,
      groupbyColumnsRaw,
      groupbyRowsRaw,
      isActiveFilterValue,
      normalizeTemporalFilterValue,
      selectedFilters,
      customPeriodComparison,
      customPeriodTemporalDimensions,
      timeGrainSqla,
    ],
  );

  const toggleFilter = useCallback(
    (
      e: ReactMouseEvent,
      value: string,
      filters: FilterType,
      pivotData: Record<string, any>,
      isSubtotal: boolean,
      isGrandTotal: boolean,
    ) => {
      if (isSubtotal || isGrandTotal || !emitCrossFilters) {
        return;
      }

      // allow selecting text in a cell
      if (getSelectedText()) {
        return;
      }

      const filtersCopy = { ...filters };
      delete filtersCopy[METRIC_KEY];
      if (customPeriodComparison) {
        delete filtersCopy[PERIOD_KEY];
        customPeriodTemporalDimensions.forEach(key => {
          delete filtersCopy[key];
        });
      }

      const filtersEntries = Object.entries(filtersCopy);
      if (filtersEntries.length === 0) {
        return;
      }

      const [key, val] = filtersEntries[filtersEntries.length - 1];
      const isMultiSelect = e.metaKey || e.ctrlKey;

      let updatedFilters = { ...selectedFilters };
      if (isMultiSelect) {
        if (isActiveFilterValue(key, val)) {
          updatedFilters[key] = (selectedFilters?.[key] || []).filter(
            (x: DataRecordValue) => {
              if (x === val) return false;
              if (x instanceof Date && val instanceof Date) {
                return x.getTime() !== val.getTime();
              }
              return true;
            },
          );
        } else {
          updatedFilters[key] = [...(selectedFilters?.[key] || []), val];
        }
      } else if (isActiveFilterValue(key, val)) {
        updatedFilters = {};
      } else {
        updatedFilters = {
          [key]: [val],
        };
      }
      if (
        Array.isArray(updatedFilters[key]) &&
        updatedFilters[key].length === 0
      ) {
        delete updatedFilters[key];
      }
      handleChange(updatedFilters);
    },
    [
      emitCrossFilters,
      isActiveFilterValue,
      selectedFilters,
      handleChange,
      customPeriodComparison,
      customPeriodTemporalDimensions,
    ],
  );

  const tableOptions = useMemo(
    () => ({
      clickRowHeaderCallback: toggleFilter,
      clickColumnHeaderCallback: toggleFilter,
      colTotals,
      colSubTotals,
      rowTotals,
      rowSubTotals,
      rowExpandDepth,
      highlightHeaderCellsOnHover:
        emitCrossFilters ||
        isFeatureEnabled(FeatureFlag.DrillBy) ||
        isFeatureEnabled(FeatureFlag.DrillToDetail),
      highlightedHeaderCells: selectedFilters,
      omittedHighlightHeaderGroups: [
        METRIC_KEY,
        ...(customPeriodComparison
          ? [PERIOD_KEY, ...customPeriodTemporalDimensions]
          : []),
      ],
      cellColorFormatters: { [METRIC_KEY]: metricColorFormatters },
      dateFormatters,
      cellBackgroundColor: theme.colorBgBase,
      cellTextColor: theme.colorPrimaryText,
      activeHeaderBackgroundColor: theme.colorPrimaryBg,
      pivotNumberFormatRules,
      customPeriodComparison,
      customPeriodInline,
      customPeriod,
      customPeriodTimeGrain,
      customPeriodTemporalDimensions,
    }),
    [
      colTotals,
      colSubTotals,
      customPeriodComparison,
      customPeriodInline,
      customPeriod,
      customPeriodTimeGrain,
      customPeriodTemporalDimensions,
      dateFormatters,
      emitCrossFilters,
      metricColorFormatters,
      pivotNumberFormatRules,
      rowTotals,
      rowSubTotals,
      rowExpandDepth,
      selectedFilters,
      theme.colorBgBase,
      theme.colorPrimaryBg,
      theme.colorPrimaryText,
      toggleFilter,
    ],
  );

  const subtotalOptions = useMemo(
    () => ({
      colSubtotalDisplay: { displayOnTop: colSubtotalPosition },
      rowSubtotalDisplay: { displayOnTop: rowSubtotalPosition },
      arrowCollapsed: <StyledPlusSquareOutlined />,
      arrowExpanded: <StyledMinusSquareOutlined />,
    }),
    [colSubtotalPosition, rowSubtotalPosition],
  );

  const handleContextMenu = useCallback(
    (
      e: ReactMouseEvent,
      colKey?: string[],
      rowKey?: string[],
      dataPoint?: { [key: string]: string },
    ) => {
      if (onContextMenu) {
        e.preventDefault();
        e.stopPropagation();
        const drillToDetailFilters: BinaryQueryObjectFilterClause[] = [];
        if (colKey && colKey.length > 1) {
          colKey.forEach((val, i) => {
            const col = cols[i];
            const formatter = dateFormatters[col];
            const formattedVal = formatter?.(Number(val)) || String(val);
            if (
              i > 0 &&
              (!customPeriodComparison ||
                (col !== METRIC_KEY &&
                  col !== PERIOD_KEY &&
                  !customPeriodTemporalDimensions.includes(col)))
            ) {
              drillToDetailFilters.push({
                col,
                op: '==',
                val: formatter ? normalizeTemporalFilterValue(val) : val,
                formattedVal,
                grain: formatter ? timeGrainSqla : undefined,
              });
            }
          });
        }
        if (rowKey) {
          rowKey.forEach((val, i) => {
            const col = rows[i];
            if (
              customPeriodComparison &&
              (col === METRIC_KEY ||
                col === PERIOD_KEY ||
                customPeriodTemporalDimensions.includes(col))
            )
              return;
            const formatter = dateFormatters[col];
            const formattedVal = formatter?.(Number(val)) || String(val);
            drillToDetailFilters.push({
              col,
              op: '==',
              val: formatter ? normalizeTemporalFilterValue(val) : val,
              formattedVal,
              grain: formatter ? timeGrainSqla : undefined,
            });
          });
        }
        const drillDataPoint =
          customPeriodComparison &&
          dataPoint &&
          Object.keys(dataPoint).some(
            col =>
              col === METRIC_KEY ||
              col === PERIOD_KEY ||
              customPeriodTemporalDimensions.includes(col),
          )
            ? undefined
            : dataPoint;
        const drillByCol = drillDataPoint
          ? Object.keys(drillDataPoint)[0]
          : undefined;
        const drillByRawVal = drillDataPoint
          ? Object.values(drillDataPoint)[0]
          : undefined;
        const drillByIsTemporal = Boolean(
          drillByCol && dateFormatters[drillByCol],
        );
        onContextMenu(e.clientX, e.clientY, {
          drillToDetail: drillToDetailFilters,
          crossFilter: dataPoint
            ? getCrossFilterDataMask(dataPoint)
            : undefined,
          drillBy: drillDataPoint &&
            drillByCol && {
              filters: [
                {
                  col: drillByCol,
                  op: '==',
                  val: drillByIsTemporal
                    ? normalizeTemporalFilterValue(drillByRawVal)
                    : drillByRawVal,
                  ...(drillByIsTemporal && timeGrainSqla
                    ? { grain: timeGrainSqla }
                    : {}),
                },
              ],
              groupbyFieldName: rowKey ? 'groupbyRows' : 'groupbyColumns',
            },
        });
      }
    },
    [
      cols,
      dateFormatters,
      getCrossFilterDataMask,
      customPeriodComparison,
      customPeriodTemporalDimensions,
      normalizeTemporalFilterValue,
      onContextMenu,
      rows,
      timeGrainSqla,
    ],
  );

  return (
    <Styles height={height} width={width} margin={theme.sizeUnit * 4}>
      <PivotTableWrapper
        ref={scrollContainerRef}
        data-personal-sort-scroll="pivot"
      >
        {customPeriodComparison && (
          <div role="note">
            {customPeriodComparisonLabel && (
              <div>{customPeriodComparisonLabel}</div>
            )}
          </div>
        )}
        <PivotTable
          renderer={pivotRenderer}
          scrollContainerRef={scrollContainerRef}
          viewportHeight={height}
          viewportWidth={
            (typeof width === 'number' ? width : parseInt(width, 10)) - 32
          }
          personalSort={personalSort}
          personalSortOrder={personalSortOrder}
          onPersonalSortChange={
            personalSortEnabled
              ? spec =>
                  setDataMask({ ownState: { ...ownState, personalSort: spec } })
              : undefined
          }
          frozenColumnCount={frozenColumnCount}
          frozenColumnKey={frozenColumnKey}
          columnWidths={columnWidths}
          onColumnWidthsChange={widths =>
            setDataMask({
              ownState: { ...ownState, pivotColumnWidths: widths },
            })
          }
          freezeMetricIds={freezeMetricIds}
          freezeMetricAxis={METRIC_KEY}
          data={unpivotedData}
          sortData={queryData || data}
          sortKey={JSON.stringify([
            rows,
            cols,
            metricNames,
            rowOrder,
            colOrder,
            aggregateFunction,
            customPeriod,
            customPeriodTimeGrain,
            rowTotals,
            colTotals,
            rowSubTotals,
            rowExpandDepth,
            colSubTotals,
            rowSubtotalPosition,
            colSubtotalPosition,
          ])}
          rows={rows}
          cols={cols}
          aggregatorsFactory={
            customPeriodComparison || pivotNullValue !== undefined
              ? comparisonAggregatorsFactory
              : aggregatorsFactory
          }
          defaultFormatter={defaultFormatter}
          customFormatters={metricFormatters}
          customAggregatorNames={metricAggregatorNames}
          aggregatorName={
            customPeriodComparison ? 'Custom period' : aggregateFunction
          }
          vals={vals}
          colOrder={colOrder}
          rowOrder={rowOrder}
          sorters={sorters}
          tableOptions={tableOptions}
          subtotalOptions={subtotalOptions}
          namesMapping={namesMapping}
          onContextMenu={handleContextMenu}
          allowRenderHtml={allowRenderHtml}
        />
      </PivotTableWrapper>
    </Styles>
  );
}
