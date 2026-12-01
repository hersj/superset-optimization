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
  calculatePeriodDifference,
  CUSTOM_PERIOD_SUFFIX,
  getMetricLabel,
  type QueryFormMetric,
} from '@superset-ui/core';
import type {
  PivotRatioColumnConfig,
  PivotRatioComponentLabels,
} from './pivotRatioMetrics';

export const PERIOD_KEY = '期间对比';
export const PERIOD_COLUMNS = ['当前值', '对比值', '差额', '变化率'];
export const PERIOD_PRESENT = '__pivot_period_present';

export type PeriodAggregation = {
  strictValue?: boolean;
  strictNumerator?: boolean;
  strictDenominator?: boolean;
  calendar?: boolean;
  calendarDays?: boolean;
  calendarRatio?: string;
};

export function getPeriodOperation(
  rowAttrs: string[],
  rowKey: string[],
  colAttrs: string[],
  colKey: string[],
) {
  return (
    rowKey[rowAttrs.indexOf(PERIOD_KEY)] || colKey[colAttrs.indexOf(PERIOD_KEY)]
  );
}

const number = (value: unknown): number | null => {
  if (
    value === null ||
    value === undefined ||
    value === '' ||
    typeof value === 'boolean'
  )
    return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

// Only a complete outer SUM/COUNT can be rolled up from grouped result rows.
function isAdditiveSql(expression: string): boolean {
  const sql = expression.trim().replace(/::\s*numeric\s*$/i, '');
  const prefix = /^(SUM|COUNT)\s*\(/i.exec(sql);
  if (!prefix || /^\s*DISTINCT\b/i.test(sql.slice(prefix[0].length)))
    return false;
  let depth = 1;
  let quote = '';
  for (let index = prefix[0].length; index < sql.length; index += 1) {
    const char = sql[index];
    if (quote) {
      if (char === '\\' || (char === quote && sql[index + 1] === quote))
        index += 1;
      else if (char === quote) quote = '';
    } else if (["'", '"', '`'].includes(char)) quote = char;
    else if (
      sql.slice(index, index + 2) === '--' ||
      sql.slice(index, index + 2) === '/*'
    )
      return false;
    else if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0)
        return (
          index === sql.length - 1 &&
          sql.slice(prefix[0].length, index).trim().length > 0
        );
    }
  }
  return false;
}

function isGuardedAdditiveSql(expression: string): boolean {
  const guard =
    /CASE\s+WHEN\s+COUNT\s*\(\s*("(?:[^"]|"")+"|[\w.]+)\s*\)\s*=\s*COUNT\s*\(\s*\*\s*\)\s+THEN\s+SUM\s*\(\s*\1\s*\)\s+END/gi;
  let count = 0;
  const rest = expression.replace(guard, () => {
    count += 1;
    return '1';
  });
  if (!count || !/^[\s()+\-1]+$/.test(rest)) return false;
  let depth = 0;
  for (const char of rest) {
    if (char === '(') depth += 1;
    if (char === ')') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

const isRollupSafe = (sql: string) =>
  isAdditiveSql(sql) || isGuardedAdditiveSql(sql);

export function validateCustomPeriodMetrics(
  metrics: QueryFormMetric[],
  columnConfig: Record<
    string,
    PivotRatioColumnConfig & { pivotAggregateFunction?: string }
  >,
  savedMetrics: Array<{
    metric_name?: string;
    metricName?: string;
    expression?: string | null;
    sqlExpression?: string | null;
  }>,
  aggregateFunction: string,
) {
  const result: Record<string, PeriodAggregation> = {};
  const selectedNames = new Set(metrics.map(getMetricLabel));
  metrics.forEach(metric => {
    const name = getMetricLabel(metric);
    const config = columnConfig[name];
    if (config?.pivotRatioNumerator && config?.pivotRatioDenominator) {
      const calendar = Boolean(config.pivotRatioTotalDenominator);
      if (
        !isRollupSafe(config.pivotRatioNumerator) ||
        (!calendar && !isRollupSafe(config.pivotRatioDenominator))
      ) {
        throw new Error(
          `自定义期间对比：${name} 的分子分母不可加，请使用 SUM/COUNT 聚合。`,
        );
      }
      result[name] = {
        strictNumerator: isGuardedAdditiveSql(config.pivotRatioNumerator),
        strictDenominator:
          calendar || isGuardedAdditiveSql(config.pivotRatioDenominator),
        calendar,
      };
      return;
    }
    const definition =
      typeof metric === 'string'
        ? savedMetrics.find(
            item => (item.metric_name || item.metricName) === metric,
          )
        : metric;
    const expression =
      (definition && 'sqlExpression' in definition
        ? definition.sqlExpression
        : undefined) ||
      (definition && 'expression' in definition
        ? definition.expression
        : undefined);
    if (config?.pivotAggregateFunction === 'Calendar days') {
      const calendarRatio = Object.entries(columnConfig).find(
        ([ratioName, ratioConfig]) =>
          selectedNames.has(ratioName) &&
          ratioConfig.pivotRatioNumerator &&
          ratioConfig.pivotRatioTotalDenominator &&
          expression &&
          ratioConfig.pivotRatioDenominator?.trim() === expression.trim(),
      );
      if (!calendarRatio) {
        throw new Error(
          `自定义期间对比：${name} 需要对应的日均指标来计算完整期间天数。`,
        );
      }
      result[name] = {
        calendar: true,
        calendarDays: true,
        calendarRatio: calendarRatio[0],
      };
      return;
    }
    if ((config?.pivotAggregateFunction || aggregateFunction) !== 'Sum') {
      throw new Error(
        `自定义期间对比：${name} 目前仅支持 Sum 或分子分母配置。`,
      );
    }
    if (typeof metric !== 'string' && metric.expressionType === 'SIMPLE') {
      if (['SUM', 'COUNT'].includes(metric.aggregate || '')) {
        result[name] = {};
        return;
      }
      throw new Error(`自定义期间对比：${name} 是不可加指标。`);
    }
    if (!expression)
      throw new Error(
        `自定义期间对比：缺少 ${name} 的指标定义，无法核对合计。`,
      );
    if (!isRollupSafe(expression))
      throw new Error(
        `自定义期间对比：${name} 是不可加指标，请配置分子分母或使用 SUM/COUNT。`,
      );
    result[name] = { strictValue: isGuardedAdditiveSql(expression) };
  });
  return result;
}

export function unpivotCustomPeriodData(
  data: Record<string, unknown>[],
  metricNames: string[],
  ratios: Record<string, PivotRatioComponentLabels>,
  metricKey: string,
  currencyCodeColumn?: string,
  calendarTimeColumn?: string,
  dimensionFields?: string[],
  inline = false,
  aggregations?: Record<string, PeriodAggregation>,
) {
  const operations: (string | undefined)[] = inline
    ? [undefined]
    : PERIOD_COLUMNS;
  const metricCount = metricNames.length;
  const opCount = operations.length;
  const dimLen = dimensionFields ? dimensionFields.length : 0;
  const ratioMeta = metricNames.map(name => {
    const ratio = ratios[name];
    const calendarRatio = aggregations?.[name]?.calendarRatio;
    const totalLabel =
      ratio?.totalDenominatorLabel ??
      (calendarRatio
        ? ratios[calendarRatio]?.totalDenominatorLabel
        : undefined);
    return {
      name,
      comparisonKey: `${name}__${CUSTOM_PERIOD_SUFFIX}`,
      numKey: ratio?.numeratorLabel,
      denKey: ratio?.denominatorLabel,
      compNumKey: ratio
        ? `${ratio.numeratorLabel}__${CUSTOM_PERIOD_SUFFIX}`
        : undefined,
      compDenKey: ratio
        ? `${ratio.denominatorLabel}__${CUSTOM_PERIOD_SUFFIX}`
        : undefined,
      totalLabel,
      compTotalLabel: totalLabel
        ? `${totalLabel}__${CUSTOM_PERIOD_SUFFIX}`
        : undefined,
    };
  });
  const periodPresentCompKey = `${PERIOD_PRESENT}__${CUSTOM_PERIOD_SUFFIX}`;
  const result: Record<string, unknown>[] = [];
  for (let rowIndex = 0; rowIndex < data.length; rowIndex += 1) {
    const record = data[rowIndex];
    const currentPresent = record[PERIOD_PRESENT];
    const compPresent = record[periodPresentCompKey];
    for (let m = 0; m < metricCount; m += 1) {
      const meta = ratioMeta[m];
      const currentVal = record[meta.name];
      const compVal = record[meta.comparisonKey];
      const curNum = meta.numKey ? record[meta.numKey] : undefined;
      const curDen = meta.denKey ? record[meta.denKey] : undefined;
      const compNum = meta.compNumKey ? record[meta.compNumKey] : undefined;
      const compDen = meta.compDenKey ? record[meta.compDenKey] : undefined;
      const curTotal = meta.totalLabel ? record[meta.totalLabel] : undefined;
      const compTotal = meta.compTotalLabel
        ? record[meta.compTotalLabel]
        : undefined;
      for (let o = 0; o < opCount; o += 1) {
        const operation = operations[o];
        const entry: Record<string, unknown> = dimensionFields
          ? {}
          : { ...record };
        if (dimensionFields) {
          for (let d = 0; d < dimLen; d += 1) {
            const field = dimensionFields[d];
            if (field in record) {
              entry[field] = record[field];
            }
          }
        }
        entry[metricKey] = meta.name;
        if (operation) {
          entry[PERIOD_KEY] = operation;
        }
        entry.value = currentVal;
        entry.__periodCurrent = currentVal;
        entry.__periodComparison = compVal;
        entry.__periodCurrentPresent = currentPresent;
        entry.__periodComparisonPresent = compPresent;
        entry.__periodCurrentNum = curNum;
        entry.__periodCurrentDen = curDen;
        entry.__periodComparisonNum = compNum;
        entry.__periodComparisonDen = compDen;
        entry.__periodCurrentTotalDen = curTotal;
        entry.__periodComparisonTotalDen = compTotal;
        entry.__pivotRatioCalendarColumn = calendarTimeColumn;
        entry.__currencyColumn = currencyCodeColumn;
        result.push(entry);
      }
    }
  }
  return result;
}

export function createCustomPeriodAggregator(
  formatter: (
    value: number,
    aggregator?: { getCurrencies: () => string[] },
  ) => string,
  ratio = false,
  absoluteNumerator = false,
  percentageMetric = false,
  options: PeriodAggregation & { inline?: boolean; metricKey?: string } = {},
) {
  return (_pivotData: unknown, rowKey: string[], colKey: string[]) => {
    const pivotProps = (
      _pivotData as { props?: { rows?: string[]; cols?: string[] } } | null
    )?.props;
    const operation = pivotProps
      ? getPeriodOperation(
          pivotProps.rows || [],
          rowKey,
          pivotProps.cols || [],
          colKey,
        )
      : [...rowKey, ...colKey].find(key => PERIOD_COLUMNS.includes(key));
    const sums: Record<string, number> = {};
    const counts: Record<string, number> = {};
    const invalid = new Set<string>();
    const currencies = new Set<string>();
    const constrainedDimensions = pivotProps
      ? [
          ...(pivotProps.rows || []).slice(0, rowKey.length),
          ...(pivotProps.cols || []).slice(0, colKey.length),
        ]
      : [];
    const enabled =
      operation ||
      (options.inline &&
        constrainedDimensions.includes(options.metricKey || ''));
    const fields = ratio
      ? [
          '__periodCurrentNum',
          '__periodCurrentDen',
          '__periodComparisonNum',
          '__periodComparisonDen',
        ]
      : ['__periodCurrent', '__periodComparison'];
    const sum = (field: string) =>
      counts[field] && !invalid.has(field) ? sums[field] : null;
    const periodValue = (side: 'Current' | 'Comparison') => {
      if (!ratio) return sum(`__period${side}`);
      const numerator = sum(`__period${side}Num`);
      const denominator = sum(`__period${side}Den`);
      return numerator === null || denominator === null || denominator === 0
        ? null
        : (absoluteNumerator ? Math.abs(numerator) : numerator) / denominator;
    };
    return {
      push(record: Record<string, unknown>) {
        if (!enabled) return;
        fields.forEach(field => {
          const comparison = field.startsWith('__periodComparison');
          const present =
            record[
              comparison
                ? '__periodComparisonPresent'
                : '__periodCurrentPresent'
            ];
          if (present === null || present === false || present === 0) return;
          const denominator = field.endsWith('Den');
          const source =
            options.calendar &&
            (denominator || options.calendarDays) &&
            !constrainedDimensions.includes(
              String(record.__pivotRatioCalendarColumn),
            )
              ? options.calendarDays
                ? `${field}TotalDen`
                : field.replace(/Den$/, 'TotalDen')
              : field;
          const parsed = number(record[source]);
          const strict = ratio
            ? denominator
              ? options.strictDenominator
              : options.strictNumerator
            : options.strictValue;
          if (parsed === null && strict) invalid.add(field);
          if (parsed !== null) {
            sums[field] =
              options.calendar && (denominator || options.calendarDays)
                ? Math.max(sums[field] || 0, parsed)
                : (sums[field] || 0) + parsed;
            counts[field] = (counts[field] || 0) + 1;
          }
        });
        const code = record[String(record.__currencyColumn)];
        if (typeof code === 'string') currencies.add(code);
      },
      value() {
        if (!enabled) return null;
        const current = periodValue('Current');
        const comparison = periodValue('Comparison');
        if (options.inline || operation === '当前值') return current;
        if (operation === '对比值') return comparison;
        const difference = calculatePeriodDifference(current, comparison);
        return operation === '差额'
          ? difference.valueDifference
          : difference.percentDifferenceNum;
      },
      getPeriodValues() {
        if (!enabled) return null;
        const current = periodValue('Current');
        const comparison = periodValue('Comparison');
        return {
          current,
          comparison,
          ...calculatePeriodDifference(current, comparison),
        };
      },
      isPercentageMetric: percentageMetric,
      isRatio: ratio || Boolean(options.calendarDays),
      format(value: number | null) {
        if (value === null) return '-';
        if (operation === '变化率')
          return `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)}%`;
        if (operation === '差额' && percentageMetric)
          return `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)} 个百分点`;
        return `${operation === '差额' && value > 0 ? '+' : ''}${formatter(value, { getCurrencies: () => Array.from(currencies) })}`;
      },
      getCurrencies: () => Array.from(currencies),
      numInputs: 0,
    };
  };
}
