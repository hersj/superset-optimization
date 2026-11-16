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
  useLayoutEffect,
  useState,
  useRef,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  S2Event,
  type PivotSheet,
  type EmitterType,
  type ResizeInfo,
} from '@antv/s2';
import { t } from '@apache-superset/core/translation';
import AntvS2Chart from '../../../plugin-chart-antv-s2/src/AntvS2Chart';
import { TableRenderer, type TableRendererProps } from './TableRenderers';
import { createS2PivotModel } from './s2PivotModel';
import { pivotFreezeKey } from './freezePivotColumns';

export default function S2TableRenderer(props: TableRendererProps) {
  const host = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const resizeTarget = useRef<ResizeInfo>();
  const boundaryPressed = useRef(false);
  const [columnWidths, setColumnWidths] = useState(props.columnWidths || {});
  const [viewport, setViewport] = useState({
    width: props.viewportWidth || 1000,
    height: Math.max(1, (props.viewportHeight || 600) - 32),
  });
  useEffect(
    () => setColumnWidths(props.columnWidths || {}),
    [props.columnWidths],
  );
  useLayoutEffect(() => {
    const node = slot.current;
    if (!node) return undefined;
    const resize = () => {
      const { width, height } = node.getBoundingClientRect();
      if (width > 0 && height > 0)
        setViewport(previous =>
          previous.width === width && previous.height === height
            ? previous
            : { width, height },
        );
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [
    props.allowRenderHtml,
    props.frozenColumnKey,
    props.frozenColumnCount,
    props.rows,
    props.cols,
  ]);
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
      props.freezeMetricAxis,
      props.freezeMetricIds,
    ],
  );
  const layout = useMemo(
    () =>
      model.layout({
        viewportWidth: viewport.width,
        columnWidths,
        frozenColumnCount: props.frozenColumnCount,
        frozenColumnKey: props.frozenColumnKey,
      }),
    [
      model,
      viewport.width,
      columnWidths,
      props.frozenColumnCount,
      props.frozenColumnKey,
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
      const onRowClick: EmitterType[S2Event.ROW_CELL_CLICK] = event => {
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
      };
      const columnKey = (meta: ResizeInfo['meta']) =>
        typeof meta.field === 'string' && props.rows.includes(meta.field)
          ? JSON.stringify(['dimension', meta.field])
          : pivotFreezeKey(
              props.cols,
              model.keys(props.cols, meta.query || {}),
              props.freezeMetricAxis || t('Metric'),
              props.freezeMetricIds || {},
            );
      const saveWidth = (meta: ResizeInfo['meta'], width: number) => {
        const widths = {
          ...columnWidths,
          [columnKey(meta)]: Math.max(48, Math.min(600, Math.round(width))),
        };
        setColumnWidths(widths);
        props.onColumnWidthsChange?.(widths);
      };
      const onResize: EmitterType[S2Event.LAYOUT_RESIZE] = ({ info }) => {
        if (
          info.type === 'col' &&
          info.resizedWidth !== undefined &&
          info.resizedWidth !== info.width
        )
          saveWidth(info.meta, info.resizedWidth);
      };
      const canvas = sheet.getCanvasElement();
      const onPointerDown = (event: PointerEvent) => {
        if (event.target === canvas) boundaryPressed.current = false;
      };
      const onMouseDown = (event: MouseEvent) => {
        if (event.detail === 1 && !boundaryPressed.current)
          resizeTarget.current = undefined;
      };
      const onResizeStart: EmitterType[S2Event.LAYOUT_RESIZE_MOUSE_DOWN] =
        event => {
          boundaryPressed.current = true;
          resizeTarget.current = (
            event.target as unknown as { appendInfo?: ResizeInfo }
          ).appendInfo;
        };
      // S2 resize events omit click counts; use the canvas dblclick after capturing its boundary target.
      const onAutoFit = () => {
        const info = resizeTarget.current;
        if (!info?.isResizeArea || info.type !== 'col') return;
        const key = columnKey(info.meta);
        const font =
          typeof info.meta.field === 'string' &&
          props.rows.includes(info.meta.field)
            ? sheet.theme.rowCell.text
            : sheet.theme.dataCell.text;
        saveWidth(
          info.meta,
          model.columnWidth(key, text => sheet.measureTextWidth(text, font)),
        );
      };
      const onContextMenu: EmitterType[S2Event.DATA_CELL_CONTEXT_MENU] =
        event => {
          const meta = sheet.getCell(event.target)?.getMeta();
          if (!meta) return;
          const query = meta.query || {};
          props.onContextMenu(
            event.originalEvent as unknown as ReactMouseEvent,
            model.keys(props.cols, query),
            model.keys(props.rows, query),
          );
        };
      sheet.on(S2Event.ROW_CELL_CLICK, onRowClick);
      sheet.on(S2Event.DATA_CELL_CONTEXT_MENU, onContextMenu);
      sheet.on(S2Event.LAYOUT_RESIZE, onResize);
      sheet.on(S2Event.LAYOUT_RESIZE_MOUSE_DOWN, onResizeStart);
      window.addEventListener('pointerdown', onPointerDown, true);
      canvas.addEventListener('mousedown', onMouseDown, true);
      canvas.addEventListener('dblclick', onAutoFit);
      return () => {
        sheet.off(S2Event.ROW_CELL_CLICK, onRowClick);
        sheet.off(S2Event.DATA_CELL_CONTEXT_MENU, onContextMenu);
        sheet.off(S2Event.LAYOUT_RESIZE, onResize);
        sheet.off(S2Event.LAYOUT_RESIZE_MOUSE_DOWN, onResizeStart);
        window.removeEventListener('pointerdown', onPointerDown, true);
        canvas.removeEventListener('mousedown', onMouseDown, true);
        canvas.removeEventListener('dblclick', onAutoFit);
      };
    },
    [
      model,
      columnWidths,
      props.onColumnWidthsChange,
      props.rows,
      props.cols,
      props.tableOptions,
      props.onContextMenu,
      props.freezeMetricAxis,
      props.freezeMetricIds,
    ],
  );
  // shortcut: S2 cannot pin a subset of row-header fields or render HTML; retain native rendering for those layouts.
  if (
    props.allowRenderHtml ||
    (layout.requestedFrozenCount > 0 &&
      layout.requestedFrozenCount < props.rows.length)
  )
    return <TableRenderer {...props} />;
  return (
    <div
      ref={host}
      data-pivot-s2="true"
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
        overflow: 'hidden',
      }}
      data-pivot-freeze-columns={JSON.stringify(model.freezeColumns)}
    >
      {layout.frozenCount < layout.requestedFrozenCount && (
        <div role="status" style={{ flexShrink: 0 }}>
          {t('冻结区过宽：当前冻结 %(count)s 列，原设置保留。', {
            count: layout.frozenCount,
          })}
        </div>
      )}
      <div ref={slot} style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <AntvS2Chart
          width={viewport.width}
          height={viewport.height}
          tree={false}
          dataConfig={model.dataConfig}
          options={layout.options}
          onReady={onReady}
        />
      </div>
    </div>
  );
}
