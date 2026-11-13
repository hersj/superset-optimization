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
import { t } from '@apache-superset/core/translation';
import { ChartMetadata, ChartPlugin } from '@superset-ui/core';
import controlPanel from './controlPanel';
import transformProps from './transformProps';
import buildQuery from '../../plugin-chart-pivot-table/src/plugin/buildQuery';
import thumbnail from '../../plugin-chart-pivot-table/src/images/thumbnail.png';
import thumbnailDark from '../../plugin-chart-pivot-table/src/images/thumbnail-dark.png';

export default class AntvS2ChartPlugin extends ChartPlugin {
  constructor() {
    super({
      metadata: new ChartMetadata({
        name: 'AntV S2 透视表',
        description: t('Canvas pivot table with grouped rows and columns'),
        category: t('Table'),
        tags: ['AntV S2', t('Table')],
        thumbnail,
        thumbnailDark,
      }),
      controlPanel,
      buildQuery,
      transformProps,
      loadChart: () => import('./AntvS2Chart'),
    });
  }
}
