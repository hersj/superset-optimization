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
  ChartProps,
  QueryFormData,
  getColumnLabel,
  getMetricLabel,
  getNumberFormatter,
  calculatePeriodDifference,
  CUSTOM_PERIOD_SUFFIX,
} from '@superset-ui/core';
import type { S2DataConfig } from '@antv/s2';
import pivotTransform from '../../plugin-chart-pivot-table/src/plugin/transformProps';
import {
  PERIOD_KEY,
  PERIOD_COLUMNS,
} from '../../plugin-chart-pivot-table/src/plugin/customPeriodComparison';

export default function transformProps(chartProps: ChartProps<QueryFormData>) {
  const pivot = pivotTransform(chartProps);
  const metrics = pivot.metrics.map(getMetricLabel) as string[];
  const rows = pivot.groupbyRows.map(getColumnLabel);
  const columns = pivot.groupbyColumns.map(getColumnLabel);
  const source = pivot.data as S2DataConfig['data'];
  const data = pivot.customPeriodComparison
    ? source.flatMap(record =>
        PERIOD_COLUMNS.map(operation => ({
          ...record,
          [PERIOD_KEY]: operation,
          ...Object.fromEntries(
            metrics.map(metric => {
              const current = record[metric];
              const comparison = record[`${metric}__${CUSTOM_PERIOD_SUFFIX}`];
              const difference = calculatePeriodDifference(current, comparison);
              return [
                metric,
                operation === '当前值'
                  ? current
                  : operation === '对比值'
                    ? comparison
                    : operation === '差额'
                      ? difference.valueDifference
                      : difference.percentDifferenceNum,
              ];
            }),
          ),
        })),
      )
    : source;
  const dataConfig: S2DataConfig = {
    fields: {
      rows,
      columns: [
        ...columns,
        ...(pivot.customPeriodComparison ? [PERIOD_KEY] : []),
      ],
      values: metrics,
      valueInCols: chartProps.formData.metricsLayout !== 'ROWS',
    },
    data,
    meta: [
      ...[...rows, ...columns].map(field => ({
        field,
        name: pivot.verboseMap[field] || field,
        formatter: (value: unknown) =>
          value == null
            ? '—'
            : pivot.dateFormatters[field]
              ? String(pivot.dateFormatters[field]!(value))
              : String(value),
      })),
      ...metrics.map(field => ({
        field,
        name: pivot.verboseMap[field] || field,
        formatter: (value: unknown, record?: Record<string, unknown>) =>
          value == null
            ? '—'
            : getNumberFormatter(
                record?.[PERIOD_KEY] === '变化率'
                  ? '.1%'
                  : pivot.columnFormats[field] ||
                      pivot.valueFormat ||
                      'SMART_NUMBER',
              )(Number(value)),
      })),
    ],
  };
  return {
    width: chartProps.width,
    height: chartProps.height,
    dataConfig,
    tree: Boolean(chartProps.formData.s2Tree),
  };
}
