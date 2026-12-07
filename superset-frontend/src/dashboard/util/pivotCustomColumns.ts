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
import { VizType, type QueryFormMetric } from '@superset-ui/core';
import type {
  PersonalChartLayout,
  PersonalChartTemplate,
} from 'src/dashboard/actions/personalChartLayout';
import { buildMetricDescriptors } from '../../../plugins/plugin-chart-pivot-table/src/metricLayout';

export const CUSTOMIZABLE_PIVOT_VIZ_TYPES = new Set<string>([
  VizType.PivotTable,
  'antv_s2_pivot',
]);

export function supportsPivotCustomColumns(vizType?: string | null): boolean {
  return Boolean(vizType && CUSTOMIZABLE_PIVOT_VIZ_TYPES.has(vizType));
}

export function extractChartDatasourceId(
  datasource?: string | null,
  datasourceId?: number | string | null,
): string | null {
  if (typeof datasourceId === 'number' && Number.isFinite(datasourceId) && datasourceId > 0) {
    return String(Math.trunc(datasourceId));
  }
  const candidate =
    typeof datasourceId === 'string' && datasourceId.trim()
      ? datasourceId.trim()
      : typeof datasource === 'string' && datasource.trim()
        ? datasource.trim()
        : '';
  if (!candidate) {
    return null;
  }
  const prefix = candidate.split('__')[0];
  const numeric = Number(prefix);
  if (!Number.isInteger(numeric) || numeric <= 0) {
    return null;
  }
  return String(numeric);
}

export function isTemplateCompatibleWithMetrics(
  template: PersonalChartTemplate,
  metrics: QueryFormMetric[],
): boolean {
  const orderedIds = template.layout?.ordered_metric_ids;
  if (!metrics.length || !Array.isArray(orderedIds) || !orderedIds.length) {
    return true;
  }
  const descriptors = buildMetricDescriptors(metrics);
  const currentIds = new Set<string>();
  descriptors.forEach(descriptor => {
    currentIds.add(descriptor.id);
    currentIds.add(descriptor.legacyId);
  });
  return orderedIds.some(metricId => currentIds.has(metricId));
}

export function findNewUnseenMetricIds(
  metrics: QueryFormMetric[],
  layout?: PersonalChartLayout | null,
): string[] {
  const orderedIds = layout?.ordered_metric_ids;
  if (!metrics.length || !Array.isArray(orderedIds) || !orderedIds.length) {
    return [];
  }
  const savedIds = new Set(orderedIds);
  return buildMetricDescriptors(metrics)
    .filter(
      descriptor =>
        !savedIds.has(descriptor.id) && !savedIds.has(descriptor.legacyId),
    )
    .map(descriptor => descriptor.id);
}
