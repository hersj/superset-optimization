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
  useEffect,
  useMemo,
  useRef,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { S2Event, type PivotSheet } from '@antv/s2';
import { t } from '@apache-superset/core/translation';
import AntvS2Chart from '../../../plugin-chart-antv-s2/src/AntvS2Chart';
import { TableRenderer, type TableRendererProps } from './TableRenderers';
import { createS2PivotModel } from './s2PivotModel';
import { PERIOD_KEY } from '../plugin/customPeriodComparison';

export default function S2TableRenderer(props: TableRendererProps) {
  const host = useRef<HTMLDivElement>(null);
  const model = useMemo(
    () => createS2PivotModel(props),
    [
      props.data,
      props.rows,
      props.cols,
      props.aggregatorName,
      props.aggregatorsFactory,
      props.defaultFormatter,
      props.customFormatters,
      props.customAggregatorNames,
      props.vals,
      props.rowOrder,
      props.colOrder,
      props.sorters,
      props.tableOptions,
      props.subtotalOptions,
      props.namesMapping,
      props.personalSort,
      props.personalSortOrder,
      props.frozenColumnCount,
      props.frozenColumnKey,
      props.freezeMetricAxis,
      props.freezeMetricIds,
      props.viewportWidth,
    ],
  );
  useEffect(() => {
    const node = host.current;
    const listener = (event: Event) => {
      (
        event as CustomEvent<{ data?: (string | number | null)[][] }>
      ).detail.data = model.exportRows();
    };
    node?.addEventListener('superset:pivot-export', listener);
    return () => node?.removeEventListener('superset:pivot-export', listener);
  }, [model]);
  const onReady = useMemo(
    () => (sheet: PivotSheet) => {
      sheet.on(S2Event.ROW_CELL_CLICK, event => {
        const target = event.target as unknown as {
          getAttribute?: (name: string) => unknown;
        };
        const name = target.getAttribute?.('name');
        if (typeof name === 'string' && name.includes('icon')) return;
        const meta = sheet.getCell(event.target)?.getMeta();
        if (!meta || meta.isTotals) return;
        const query = meta.query || {};
        const row = model.keys(props.rows, query);
        const field = props.rows[row.length - 1];
        if (field)
          props.tableOptions.clickRowHeaderCallback?.(
            event.originalEvent as unknown as ReactMouseEvent,
            row[row.length - 1],
            Object.fromEntries(row.map((value, i) => [props.rows[i], value])),
            model.pivot,
            false,
            false,
          );
      });
      sheet.on(S2Event.COL_CELL_CLICK, event => {
        const meta = sheet.getCell(event.target)?.getMeta();
        if (!meta || meta.isTotals) return;
        const query = meta.query || {};
        const col = model.keys(props.cols, query);
        const label = String(
          query[props.freezeMetricAxis || t('Metric')] || '',
        );
        if (label && props.onPersonalSortChange) {
          const field = props.freezeMetricIds?.[label] || label;
          const columnValues = col.filter(
            (_, i) =>
              props.cols[i] !== props.freezeMetricAxis &&
              props.cols[i] !== PERIOD_KEY,
          );
          props.onPersonalSortChange({
            mode: 'metric',
            field,
            columnValues,
            direction:
              props.personalSort?.mode === 'metric' &&
              props.personalSort.field === field &&
              props.personalSort.direction === 'asc'
                ? 'desc'
                : 'asc',
          });
        } else if (col.length)
          props.tableOptions.clickColumnHeaderCallback?.(
            event.originalEvent as unknown as ReactMouseEvent,
            col[col.length - 1],
            Object.fromEntries(col.map((value, i) => [props.cols[i], value])),
            model.pivot,
            false,
            false,
          );
      });
      sheet.on(S2Event.CORNER_CELL_CLICK, event => {
        const meta = sheet.getCell(event.target)?.getMeta();
        const field = meta?.field;
        if (
          typeof field === 'string' &&
          props.rows.includes(field) &&
          field !== props.freezeMetricAxis &&
          field !== PERIOD_KEY
        )
          props.onPersonalSortChange?.({
            mode: 'name',
            field,
            direction:
              props.personalSort?.mode === 'name' &&
              props.personalSort.field === field &&
              props.personalSort.direction === 'desc'
                ? 'asc'
                : 'desc',
          });
      });
      sheet.on(S2Event.DATA_CELL_CONTEXT_MENU, event => {
        const meta = sheet.getCell(event.target)?.getMeta();
        if (!meta) return;
        const query = meta.query || {};
        props.onContextMenu(
          event.originalEvent as unknown as ReactMouseEvent,
          model.keys(props.cols, query),
          model.keys(props.rows, query),
        );
      });
    },
    [
      model,
      props.rows,
      props.cols,
      props.tableOptions,
      props.onContextMenu,
      props.onPersonalSortChange,
      props.personalSort,
      props.freezeMetricAxis,
      props.freezeMetricIds,
    ],
  );
  // shortcut: S2 cannot pin a subset of row-header fields or render HTML; retain native rendering for those layouts.
  if (
    props.allowRenderHtml ||
    (model.requestedFrozenCount > 0 &&
      model.requestedFrozenCount < props.rows.length)
  )
    return <TableRenderer {...props} />;
  const width =
    props.viewportWidth ||
    props.scrollContainerRef?.current?.clientWidth ||
    1000;
  return (
    <div
      ref={host}
      data-pivot-s2="true"
      data-pivot-freeze-columns={JSON.stringify(model.freezeColumns)}
    >
      {model.frozenCount < model.requestedFrozenCount && (
        <div role="status">
          {t('冻结区过宽：当前冻结 %(count)s 列，原设置保留。', {
            count: model.frozenCount,
          })}
        </div>
      )}
      <AntvS2Chart
        width={width}
        height={Math.max(200, (props.viewportHeight || 600) - 40)}
        tree={false}
        dataConfig={model.dataConfig}
        options={model.options}
        onReady={onReady}
      />
    </div>
  );
}
