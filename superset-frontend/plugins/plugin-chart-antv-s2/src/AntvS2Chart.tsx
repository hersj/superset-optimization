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
  onReady?: (sheet: PivotSheet) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const [error, setError] = useState<Error>();
  useEffect(() => {
    if (!container.current) return undefined;
    setLang('zh_CN');
    const sheet = new PivotSheet(container.current, dataConfig, {
      width,
      height,
      hierarchyType: tree ? 'tree' : 'grid',
      // SQL already aggregated each cell; summing rates or distinct counts again changes their meaning.
      totals: {
        row: { showGrandTotals: false, showSubTotals: false },
        col: { showGrandTotals: false, showSubTotals: false },
      },
      interaction: { copy: { enable: true } },
      style: { layoutWidthType: 'adaptive' },
      ...options,
    });
    sheet.setThemeCfg({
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
    onReady?.(sheet);
    let mounted = true;
    sheet.render().catch(renderError => {
      if (mounted) setError(renderError);
    });
    return () => {
      mounted = false;
      sheet.destroy();
    };
  }, [width, height, dataConfig, tree, theme, options, onReady]);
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
