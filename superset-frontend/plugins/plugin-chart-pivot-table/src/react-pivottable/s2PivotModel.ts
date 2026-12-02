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
  DataCell,
  renderText,
  type S2DataConfig,
  type S2Options,
  type SortParams,
} from '@antv/s2';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { t } from '@apache-superset/core/translation';
import { PivotData, flatKey, type PivotRecord } from './utilities';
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
import {
  PeriodComparisonDetails,
  periodChange,
  periodDates,
} from './PeriodComparison';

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
  const formatValue = (
    record: Record<string, unknown>,
    value: string | number | null,
  ) => {
    const rowKey = keys(rows, record);
    const colKey = keys(cols, record);
    const agg = pivot.getAggregator(rowKey, colKey);
    const formatted = formatPivotValueWithRules({
      value,
      rowAttrs: rows,
      rowKey,
      colAttrs: cols,
      colKey,
      rules: tableOptions.pivotNumberFormatRules,
      customPeriodComparison: tableOptions.customPeriodComparison,
      dateFormatters: tableOptions.dateFormatters,
      defaultFormatter: () => agg.format(value, agg),
    });
    return value == null && (formatted === 'null' || formatted === 'undefined')
      ? '-'
      : formatted;
  };
  const format = (record: Record<string, unknown>) =>
    formatValue(record, aggregator(record).value());
  const label = (field: string, value: string) =>
    tableOptions.dateFormatters?.[field]?.(value) ??
    namesMapping[value] ??
    value;
  const colors = new WeakMap<
    Record<string, unknown>,
    ReturnType<typeof getCellColor>
  >();
  const color = (record: Record<string, unknown>) => {
    const cached = colors.get(record);
    if (cached) return cached;
    const rowKey = keys(rows, record);
    const colKey = keys(cols, record);
    const result = getCellColor(
      [...rowKey, ...colKey],
      aggregator(record).value(),
      tableOptions.cellColorFormatters,
      tableOptions.cellBackgroundColor,
      tableOptions.customPeriodComparison
        ? getPeriodOperation(rows, rowKey, cols, colKey)
        : undefined,
    );
    colors.set(record, result);
    return result;
  };
  const changeShapes = new WeakMap<DataCell, ReturnType<typeof renderText>>();
  class PeriodDataCell extends DataCell {
    drawTextShape() {
      super.drawTextShape();
      if (this.isShallowRender()) return;
      const record = this.getMeta().query || {};
      const value = aggregator(record).getPeriodValues?.();
      if (!value) {
        changeShapes.get(this)?.remove();
        changeShapes.delete(this);
        return;
      }
      const current = this.getTextShape();
      const x = Number(current.attr('x'));
      const y = Number(current.attr('y'));
      current.attr('y', y - 9);
      const change = periodChange(value.percentDifferenceNum);
      const cellColor = color(record);
      const changeShape = renderText({
        group: this,
        textShape: changeShapes.get(this),
        style: {
          ...this.getTextStyle(),
          x,
          y: y + 9,
          text: change.text,
          fill: cellColor.backgroundColor ? cellColor.color : change.color,
          fontSize: 11,
          wordWrapWidth: this.getMaxTextWidth() + 1,
        },
      });
      changeShapes.set(this, changeShape);
      this.addTextShape(changeShape);
    }
  }
  const makeRecord = (row: string[], col: string[]) => {
    const record: Record<string, unknown> = {};
    for (let i = 0; i < row.length; i += 1) record[rows[i]] = row[i];
    for (let i = 0; i < col.length; i += 1) record[cols[i]] = col[i];
    return record;
  };
  // Emit S2 rows directly in pre-sorted (leafRows x leafCols) order so PivotDataSet
  // preserves exact per-parent row order in O(N) insertion order without sortParams
  // triggering S2's O(M*K) sortByCustom loop across every parent group.
  const s2Data: Record<string, unknown>[] = [];
  const sortParams: SortParams = [];
  const flatColKeys = leafCols.map(flatKey);
  if (rows.length > 0 && cols.length > 0) {
    const seenColIndices = new Set<number>();
    let lastFirstSeenColIndex = -1;
    let colsOutOfOrder = false;
    for (let ri = 0; ri < leafRows.length; ri += 1) {
      const rowKey = leafRows[ri];
      const rowBucket = pivot.tree[flatKey(rowKey)];
      if (!rowBucket) continue;
      for (let ci = 0; ci < leafCols.length; ci += 1) {
        const agg = rowBucket[flatColKeys[ci]];
        if (!agg) continue;
        if (!seenColIndices.has(ci)) {
          seenColIndices.add(ci);
          if (ci < lastFirstSeenColIndex) colsOutOfOrder = true;
          else lastFirstSeenColIndex = ci;
        }
        const item = makeRecord(rowKey, leafCols[ci]);
        item.value = agg.value();
        s2Data.push(item);
      }
    }
    if (colsOutOfOrder) {
      cols.forEach((field, index) => {
        const groups = new Map<string, Set<string>>();
        leafCols.forEach(path => {
          const prefix = JSON.stringify(path.slice(0, index));
          let values = groups.get(prefix);
          if (!values) {
            values = new Set<string>();
            groups.set(prefix, values);
          }
          values.add(path[index]);
        });
        groups.forEach((values, prefix) =>
          sortParams.push({
            sortFieldId: field,
            sortBy: Array.from(values),
            query: Object.fromEntries(
              (JSON.parse(prefix) as string[]).map((value, i) => [
                cols[i],
                value,
              ]),
            ),
          }),
        );
      });
    }
  } else if (rows.length === 0 && cols.length > 0) {
    for (let ci = 0; ci < leafCols.length; ci += 1) {
      const agg = pivot.colTotals[flatColKeys[ci]];
      if (!agg) continue;
      const item = makeRecord([], leafCols[ci]);
      item.value = agg.value();
      s2Data.push(item);
    }
  } else if (cols.length === 0 && rows.length > 0) {
    for (let ri = 0; ri < leafRows.length; ri += 1) {
      const rowKey = leafRows[ri];
      const agg = pivot.rowTotals[flatKey(rowKey)];
      if (!agg) continue;
      const item = makeRecord(rowKey, []);
      item.value = agg.value();
      s2Data.push(item);
    }
  } else if ((props.data as PivotRecord[]).length > 0) {
    s2Data.push({ value: pivot.allTotal.value() });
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
    data: s2Data,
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
  const columnWidth = (
    key: string,
    measure: (text: string) => number,
    allRows = true,
  ) => {
    const index = freezeColumns.findIndex(column => column.key === key);
    if (index < 0) return 96;
    const column = freezeColumns[index];
    let width = measure(column.label);
    const paths = allRows
      ? tableOptions.rowSubTotals
        ? rowKeys
        : leafRows
      : leafRows.slice(0, 20);
    if (index < rows.length) {
      const values = new Set(
        paths
          .filter(row => row.length > index)
          .map(row => label(rows[index], row[index])),
      );
      values.forEach(value => {
        width = Math.max(width, measure(String(value)));
      });
    } else {
      const col = leafCols[index - rows.length];
      for (const row of [...paths, ...(tableOptions.colTotals ? [[]] : [])]) {
        const record = makeRecord(row, col);
        width = Math.max(width, measure(String(format(record))));
        const values =
          tableOptions.customPeriodInline &&
          aggregator(record).getPeriodValues?.();
        if (values)
          width = Math.max(
            width,
            measure(periodChange(values.percentDifferenceNum).text),
          );
      }
    }
    return Math.max(64, Math.min(600, Math.ceil(width + 28)));
  };
  // shortcut: Initial widths sample 20 rows; double-click measures the entire column.
  const defaultWidths = Object.fromEntries(
    freezeColumns.map(column => [
      column.key,
      columnWidth(
        column.key,
        text =>
          Array.from(text).reduce(
            (width, char) => width + (char.charCodeAt(0) > 255 ? 13 : 7),
            0,
          ),
        false,
      ),
    ]),
  );
  // S2's types omit nullable totals; keep the existing aggregator's NULL values.
  const calcFunc = (query: Record<string, unknown>) =>
    aggregator(query).value() as number;
  const rowExpandDepth =
    tableOptions.rowSubTotals &&
    rows.length > 1 &&
    typeof tableOptions.rowExpandDepth === 'number' &&
    Number.isInteger(tableOptions.rowExpandDepth) &&
    tableOptions.rowExpandDepth >= 0
      ? tableOptions.rowExpandDepth
      : null;
  const realSubtotalFields = (fields: string[]) =>
    fields
      .slice(0, -1)
      .filter(
        field => field !== props.freezeMetricAxis && field !== PERIOD_KEY,
      );
  const options: Partial<S2Options> = {
    hierarchyType: tableOptions.rowSubTotals ? 'grid-tree' : 'grid',
    ...(tableOptions.customPeriodInline
      ? {
          dataCell: (meta, sheet) => new PeriodDataCell(meta, sheet),
          tooltip: {
            enable: true,
            autoAdjustBoundary: 'body',
            dataCell: {
              content: cell => {
                const record = cell?.getMeta()?.query || {};
                const agg = aggregator(record);
                if (!agg.getPeriodValues) return '';
                const col = keys(cols, record);
                const total =
                  cols.length === 1 &&
                  cols[0] === (props.freezeMetricAxis || t('Metric'))
                    ? pivot.getAggregator([], col)
                    : undefined;
                const temporal = (
                  tableOptions.customPeriodTemporalDimensions || []
                )
                  .filter(field => field in record)
                  .map(field => String(record[field]));
                return renderToStaticMarkup(
                  createElement(
                    'div',
                    { style: { padding: 12 } },
                    createElement(PeriodComparisonDetails, {
                      aggregate: agg,
                      format: value => formatValue(record, value),
                      total,
                      dates: periodDates(
                        tableOptions.customPeriod,
                        tableOptions.customPeriodTimeGrain,
                        temporal,
                      ),
                    }),
                  ),
                );
              },
            },
          },
        }
      : {
          dataCell: (meta, sheet) => new DataCell(meta, sheet),
          tooltip: { enable: false, dataCell: { content: null } },
        }),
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
  const layout = ({
    viewportWidth = 1000,
    columnWidths = {},
    frozenColumnCount = 0,
    frozenColumnKey,
  }: Pick<
    TableRendererProps,
    'viewportWidth' | 'columnWidths' | 'frozenColumnCount' | 'frozenColumnKey'
  >) => {
    const widths = freezeColumns.map(
      column => columnWidths[column.key] ?? defaultWidths[column.key],
    );
    const requestedFrozenCount =
      frozenColumnKey === undefined
        ? frozenColumnCount
        : freezeColumns.find(column => column.key === frozenColumnKey)?.count ||
          0;
    let frozenCount = requestedFrozenCount;
    const totalWidth = widths.reduce((sum, width) => sum + width, 0);
    if (
      requestedFrozenCount >= rows.length &&
      requestedFrozenCount > 0 &&
      totalWidth > viewportWidth
    ) {
      let used = widths
        .slice(0, rows.length)
        .reduce((sum, width) => sum + width, 0);
      frozenCount =
        used + (widths[rows.length] || 96) > viewportWidth - 12
          ? 0
          : rows.length;
      if (frozenCount) {
        for (
          let i = rows.length;
          i < Math.min(requestedFrozenCount, widths.length);
          i += 1
        ) {
          if (used + widths[i] + (widths[i + 1] || 96) > viewportWidth - 12)
            break;
          used += widths[i];
          frozenCount += 1;
        }
      }
    }
    const rowWidths = Object.fromEntries(
      rows.map((field, i) => [field, widths[i]]),
    );
    const leafWidths = new Map(
      freezeColumns
        .slice(rows.length)
        .map((column, i) => [column.key, widths[rows.length + i]]),
    );
    const result: Partial<S2Options> = {
      ...options,
      frozen: {
        rowHeader: frozenCount >= rows.length && rows.length > 0,
        colCount: Math.max(0, frozenCount - rows.length),
      },
      interaction: {
        overscrollBehavior: 'contain',
        hoverFocus: { duration: tableOptions.customPeriodInline ? 200 : 800 },
        resize: {
          colCellHorizontal: true,
          cornerCellHorizontal: true,
          colResizeType: 'current',
          minCellWidth: 48,
        },
      },
      style: {
        layoutWidthType: 'compact',
        rowCell: {
          widthByField: rowWidths,
          height: tableOptions.customPeriodInline ? 56 : 32,
          expandDepth: rowExpandDepth,
        },
        colCell: {
          hideValue: true,
          widthByField: null,
          width: node =>
            node
              ? (leafWidths.get(
                  pivotFreezeKey(
                    cols,
                    keys(cols, node.query || {}),
                    props.freezeMetricAxis || t('Metric'),
                    props.freezeMetricIds || {},
                  ),
                ) ?? 96)
              : 96,
          height: 40,
        },
        dataCell: { height: tableOptions.customPeriodInline ? 56 : 32 },
      },
    };
    return { options: result, frozenCount, requestedFrozenCount };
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
          (() => {
            const record = makeRecord(row, col);
            const current = format(record);
            const values =
              tableOptions.customPeriodInline &&
              aggregator(record).getPeriodValues?.();
            return values
              ? `${current}\n${periodChange(values.percentDifferenceNum).text}`
              : current;
          })(),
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
    ...layout(props),
    layout,
    columnWidth,
    freezeColumns,
    exportRows,
  };
}
