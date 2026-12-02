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
import { useEffect, useRef, useState } from 'react';
import {
  PivotSheet,
  setLang,
  type S2Options,
  type S2DataConfig,
} from '@antv/s2';
import { useTheme } from '@apache-superset/core/theme';
import { t } from '@apache-superset/core/translation';
import '@antv/s2/dist/s2.min.css';
import AccumulatingPivotFacet from './AccumulatingPivotFacet';

export default function AntvS2Chart({
  width,
  height,
  dataConfig,
  tree,
  options,
  onReady,
}: {
  width: number;
  height: number;
  dataConfig: S2DataConfig;
  tree: boolean;
  options?: Partial<S2Options>;
  onReady?: (sheet: PivotSheet) => void | (() => void);
}) {
  const container = useRef<HTMLDivElement>(null);
  const initial = useRef({ width, height, dataConfig });
  const sheet = useRef<PivotSheet>();
  const previousData = useRef<S2DataConfig>();
  const previousExpandDepth = useRef<number | null | undefined>(undefined);
  const theme = useTheme();
  const [error, setError] = useState<Error>();
  const mounted = useRef(false);
  useEffect(() => {
    if (!container.current) return undefined;
    setLang('zh_CN');
    const first = initial.current;
    sheet.current = new PivotSheet(container.current, first.dataConfig, {
      width: first.width,
      height: first.height,
    });
    mounted.current = true;
    return () => {
      mounted.current = false;
      sheet.current?.destroy();
      sheet.current = undefined;
      previousData.current = undefined;
      previousExpandDepth.current = undefined;
    };
  }, []);
  useEffect(() => {
    if (!sheet.current) return undefined;
    return onReady?.(sheet.current);
  }, [onReady]);
  useEffect(() => {
    const instance = sheet.current;
    if (!instance) return;
    const reloadData = previousData.current !== dataConfig;
    if (reloadData) instance.setDataCfg(dataConfig, true);
    previousData.current = dataConfig;
    const nextExpandDepth = options?.style?.rowCell?.expandDepth ?? null;
    const expandDepthChanged =
      previousExpandDepth.current !== undefined &&
      previousExpandDepth.current !== nextExpandDepth;
    previousExpandDepth.current = nextExpandDepth;
    const shouldResetCollapse =
      expandDepthChanged || (reloadData && nextExpandDepth !== null);
    const mergedOptions: Partial<S2Options> = shouldResetCollapse
      ? {
          ...options,
          style: {
            ...options?.style,
            rowCell: {
              ...options?.style?.rowCell,
              collapseFields: null,
            },
          },
        }
      : options || {};
    // Merge into the same sheet to retain scroll offsets and collapsed tree nodes.
    instance.setOptions({
      hierarchyType: tree ? 'tree' : 'grid',
      // SQL already aggregated each cell; summing rates or distinct counts again changes their meaning.
      totals: {
        row: { showGrandTotals: false, showSubTotals: false },
        col: { showGrandTotals: false, showSubTotals: false },
      },
      interaction: { copy: { enable: true } },
      style: { layoutWidthType: 'adaptive' },
      facet: spreadsheet => new AccumulatingPivotFacet(spreadsheet),
      ...mergedOptions,
    });
    instance.changeSheetSize(width, height);
    instance.setThemeCfg({
      name: 'default',
      theme: {
        background: { color: theme.colorBgContainer },
        dataCell: {
          text: { fill: theme.colorText, fontFamily: theme.fontFamily },
          cell: { backgroundColor: theme.colorBgContainer },
        },
        rowCell: {
          text: { fill: theme.colorText, fontFamily: theme.fontFamily },
          cell: { backgroundColor: theme.colorBgContainer },
        },
        colCell: {
          text: { fill: theme.colorText, fontFamily: theme.fontFamily },
          cell: { backgroundColor: theme.colorFillAlter },
        },
        cornerCell: {
          text: { fill: theme.colorText, fontFamily: theme.fontFamily },
          cell: { backgroundColor: theme.colorFillAlter },
        },
      },
    });
    instance.render({ reloadData }).catch(renderError => {
      if (mounted.current) setError(renderError);
    });
  }, [width, height, dataConfig, tree, theme, options]);
  if (error) throw error;
  return (
    <div
      ref={container}
      role="region"
      aria-label={t('AntV S2 透视表')}
      style={{ width, height }}
    />
  );
}
