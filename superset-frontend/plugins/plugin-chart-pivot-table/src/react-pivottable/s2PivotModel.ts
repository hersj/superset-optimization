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

import type { S2DataConfig, S2Options, SortParams } from '@antv/s2';
import { t } from '@apache-superset/core/translation';
import { PivotData, type PivotRecord } from './utilities';
import {
  applyPivotPersonalSort,
  getCellColor,
  type TableRendererProps,
} from './TableRenderers';
import { pivotFreezeKey, type PivotFreezeColumn } from './freezePivotColumns';
import {
  PERIOD_KEY,
  getPeriodOperation,
} from '../plugin/customPeriodComparison';
import { formatPivotValueWithRules } from '../utils/numberFormatRules';

export function createS2PivotModel(props: TableRendererProps) {
  const {
    rows,
    cols,
    tableOptions,
    subtotalOptions,
    namesMapping = {},
  } = props;
  const pivot = new PivotData(props, {
    rowEnabled: tableOptions.rowSubTotals,
    colEnabled: tableOptions.colSubTotals,
    rowPartialOnTop: subtotalOptions?.rowSubtotalDisplay?.displayOnTop,
    colPartialOnTop: subtotalOptions?.colSubtotalDisplay?.displayOnTop,
  });
  const rowKeys = applyPivotPersonalSort(
    props,
    pivot.getRowKeys(),
    Boolean(subtotalOptions?.rowSubtotalDisplay?.displayOnTop),
  );
  const colKeys = pivot.getColKeys();
  const leafRows = rowKeys.filter(key => key.length === rows.length);
  const leafCols = colKeys.filter(key => key.length === cols.length);
  const keys = (attrs: string[], record: Record<string, unknown>) => {
    const result: string[] = [];
    for (const field of attrs) {
      if (!(field in record)) break;
      result.push(String(record[field]));
    }
    return result;
  };
  const aggregator = (record: Record<string, unknown>) =>
    pivot.getAggregator(keys(rows, record), keys(cols, record));
  const format = (record: Record<string, unknown>) => {
    const rowKey = keys(rows, record);
    const colKey = keys(cols, record);
    const agg = pivot.getAggregator(rowKey, colKey);
    return formatPivotValueWithRules({
      value: agg.value(),
      rowAttrs: rows,
      rowKey,
      colAttrs: cols,
      colKey,
      rules: tableOptions.pivotNumberFormatRules,
      customPeriodComparison: tableOptions.customPeriodComparison,
      dateFormatters: tableOptions.dateFormatters,
      defaultFormatter: () => agg.format(agg.value(), agg),
    });
  };
  const label = (field: string, value: string) =>
    tableOptions.dateFormatters?.[field]?.(value) ??
    namesMapping[value] ??
    value;
  const color = (record: Record<string, unknown>) => {
    const rowKey = keys(rows, record);
    const colKey = keys(cols, record);
    return getCellColor(
      [...rowKey, ...colKey],
      aggregator(record).value(),
      tableOptions.cellColorFormatters,
      tableOptions.cellBackgroundColor,
      tableOptions.customPeriodComparison
        ? getPeriodOperation(rows, rowKey, cols, colKey)
        : undefined,
    );
  };
  const sortParams: SortParams = [];
  for (const [attrs, paths] of [
    [rows, leafRows],
    [cols, leafCols],
  ] as const) {
    attrs.forEach((field, index) => {
      const groups = new Map<string, string[]>();
      paths.forEach(path => {
        const prefix = JSON.stringify(path.slice(0, index));
        if (!groups.has(prefix)) groups.set(prefix, []);
        const values = groups.get(prefix)!;
        if (!values.includes(path[index])) values.push(path[index]);
      });
      groups.forEach((sortBy, prefix) =>
        sortParams.push({
          sortFieldId: field,
          sortBy,
          query: Object.fromEntries(
            (JSON.parse(prefix) as string[]).map((value, i) => [
              attrs[i],
              value,
            ]),
          ),
        }),
      );
    });
  }
  // S2 passes CellData wrappers; cell metadata supplies the complete subtotal query.
  const cellRecord = (
    data: unknown,
    meta?: { query?: Record<string, unknown> } | null,
  ) =>
    meta?.query ??
    (data as { raw?: Record<string, unknown> } | undefined)?.raw ??
    (data as Record<string, unknown> | undefined);
  const dataConfig: S2DataConfig = {
    fields: { rows, columns: cols, values: ['value'] },
    data: (props.data as PivotRecord[]).map(record => {
      const dimensions = Object.fromEntries(
        [...rows, ...cols].map(field => [
          field,
          field in record ? String(record[field]) : 'null',
        ]),
      );
      return { ...dimensions, value: aggregator(dimensions).value() };
    }),
    sortParams,
    meta: [
      ...[...rows, ...cols].map(field => ({
        field,
        name: namesMapping[field] || field,
        formatter: (value: unknown) => label(field, String(value)),
      })),
      {
        field: 'value',
        name: '',
        formatter: (_value, data, meta) => {
          const record = cellRecord(data, meta);
          return record ? format(record) : String(_value ?? '');
        },
      },
    ],
  };
  const freezeColumns: PivotFreezeColumn[] = [
    ...rows.map((field, i) => ({
      key: JSON.stringify(['dimension', field]),
      label: namesMapping[field] || field,
      count: i + 1,
    })),
    ...leafCols.map((key, i) => ({
      key: pivotFreezeKey(
        cols,
        key,
        props.freezeMetricAxis || t('Metric'),
        props.freezeMetricIds || {},
      ),
      label: key.map((v, j) => label(cols[j], v)).join(' / '),
      count: rows.length + i + 1,
      metricId:
        props.freezeMetricIds?.[
          key[cols.indexOf(props.freezeMetricAxis || t('Metric'))]
        ],
    })),
  ];
  const requestedFrozenCount =
    props.frozenColumnKey === undefined
      ? props.frozenColumnCount || 0
      : freezeColumns.find(col => col.key === props.frozenColumnKey)?.count ||
        0;
  const cellWidth = 128;
  const rowWidths = Object.fromEntries(
    rows.map(field => [
      field,
      tableOptions.dateFormatters?.[field] ? 188 : cellWidth,
    ]),
  );
  const rowHeaderWidth = Object.values(rowWidths).reduce((a, b) => a + b, 0);
  const viewportWidth =
    props.viewportWidth || props.scrollContainerRef?.current?.clientWidth || 1000;
  let frozenCount = requestedFrozenCount;
  if (
    requestedFrozenCount > 0 &&
    requestedFrozenCount >= rows.length &&
    rowHeaderWidth + leafCols.length * cellWidth > viewportWidth
  ) {
    // Leave one full data column scrollable without rewriting the saved boundary.
    const availableWidth = viewportWidth - rowHeaderWidth - cellWidth;
    frozenCount =
      availableWidth < 0
        ? 0
        : Math.min(
            requestedFrozenCount,
            rows.length + Math.floor(availableWidth / cellWidth),
          );
  }
  // S2's types omit nullable totals; keep the existing aggregator's NULL values.
  const calcFunc = (query: Record<string, unknown>) =>
    aggregator(query).value() as number;
  const realSubtotalFields = (fields: string[]) =>
    fields
      .slice(0, -1)
      .filter(
        field => field !== props.freezeMetricAxis && field !== PERIOD_KEY,
      );
  const options: Partial<S2Options> = {
    hierarchyType: tableOptions.rowSubTotals ? 'grid-tree' : 'grid',
    frozen: {
      rowHeader: frozenCount >= rows.length && rows.length > 0,
      colCount: Math.max(0, frozenCount - rows.length),
    },
    totals: {
      row: {
        showGrandTotals: Boolean(tableOptions.colTotals),
        showSubTotals: Boolean(tableOptions.rowSubTotals),
        subTotalsDimensions: realSubtotalFields(rows),
        reverseSubTotalsLayout:
          subtotalOptions?.rowSubtotalDisplay?.displayOnTop,
        grandTotalsLabel: t('总计'),
        subTotalsLabel: t('小计'),
        calcGrandTotals: { calcFunc },
        calcSubTotals: { calcFunc },
      },
      col: {
        showGrandTotals: Boolean(tableOptions.rowTotals),
        showSubTotals: Boolean(tableOptions.colSubTotals),
        subTotalsDimensions: realSubtotalFields(cols),
        reverseSubTotalsLayout:
          subtotalOptions?.colSubtotalDisplay?.displayOnTop,
        calcGrandTotals: { calcFunc },
        calcSubTotals: { calcFunc },
      },
    },
    style: {
      layoutWidthType: 'compact',
      rowCell: {
        widthByField: rowWidths,
        height: 32,
      },
      colCell: { hideValue: true, width: cellWidth, height: 40 },
      dataCell: { width: cellWidth, height: 32 },
    },
    conditions: {
      background: [
        {
          field: 'value',
          mapping: (_value, data, cell) => {
            const c = color(cellRecord(data, cell.getMeta()) || {});
            return c.backgroundColor ? { fill: c.backgroundColor } : undefined;
          },
        },
      ],
      text: [
        {
          field: 'value',
          mapping: (_value, data, cell) => {
            const c = color(cellRecord(data, cell.getMeta()) || {});
            return c.color ? { fill: c.color } : undefined;
          },
        },
      ],
    },
  };
  const exportRows = () => {
    const result: (string | number | null)[][] = [
      [
        ...rows.map(field => namesMapping[field] || field),
        ...leafCols.map(path =>
          path.map((v, i) => label(cols[i], v)).join(' / '),
        ),
      ],
    ];
    const displayedRows = tableOptions.rowSubTotals ? rowKeys : leafRows;
    for (const row of [
      ...displayedRows,
      ...(tableOptions.colTotals ? [[]] : []),
    ]) {
      result.push([
        ...rows.map((field, i) =>
          row.length === 0
            ? i === 0
              ? t('总计')
              : ''
            : i < row.length
              ? label(field, row[i])
              : i === row.length
                ? t('小计')
                : '',
        ),
        ...leafCols.map(col =>
          format(
            Object.fromEntries([
              ...row.map((v, i) => [rows[i], v]),
              ...col.map((v, i) => [cols[i], v]),
            ]),
          ),
        ),
      ]);
    }
    return result;
  };
  return {
    pivot,
    keys,
    format,
    dataConfig,
    options,
    freezeColumns,
    frozenCount,
    requestedFrozenCount,
    exportRows,
  };
}
