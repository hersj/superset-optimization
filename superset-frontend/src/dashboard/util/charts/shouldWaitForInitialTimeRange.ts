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
  NO_TIME_RANGE,
  VizType,
  type AdhocFilter,
  type ExtraFormData,
  type Filters,
  type DataMask,
  type DataMaskStateWithId,
  type QueryObjectFilterClause,
} from '@superset-ui/core';
import { DEFAULT_PRESETS } from 'src/filters/components/CustomTime/types';
import { getChartIdsInFilterScope } from '../getChartIdsInFilterScope';
import type { LayoutItem } from '../../types';
import type { CachedFormDataWithExtraControls } from './getFormDataWithExtraFilters';

const hasRange = (value: unknown) =>
  typeof value === 'string' && !!value.trim() && value.trim() !== NO_TIME_RANGE;

const hasTemporalFilter = (filters?: QueryObjectFilterClause[]) =>
  filters?.some(
    f => f.op === 'TEMPORAL_RANGE' && (Array.isArray(f.val) || hasRange(f.val)),
  );

const hasAdhocRange = (filters?: AdhocFilter[] | null) =>
  filters?.some(
    f =>
      f.clause === 'WHERE' &&
      f.expressionType === 'SIMPLE' &&
      f.operator === 'TEMPORAL_RANGE' &&
      hasRange(f.comparator),
  );

export function hasCustomTimeSelection(
  filter: Filters[string],
  mask?: DataMask,
): boolean {
  if (!('filterType' in filter) || filter.filterType !== 'filter_custom_time')
    return false;
  const selected = mask?.filterState?.value;
  // An explicitly cleared calendar takes precedence over its configured preset.
  return selected === undefined
    ? DEFAULT_PRESETS.some(
        preset => preset.key === filter.controlValues?.defaultPreset,
      ) ||
        hasRange(mask?.extraFormData?.time_range) ||
        hasTemporalFilter(mask?.extraFormData?.filters) ||
        hasRange(filter.defaultDataMask?.filterState?.value)
    : hasRange(selected);
}

// Only delay an unbounded first read. The calendar owns preset resolution,
// including its dataset's latest date and the gaps in a point selection.
export default function shouldWaitForInitialTimeRange(
  chartId: number,
  layoutItem: LayoutItem | undefined,
  filters: Filters | undefined,
  dataMask: DataMaskStateWithId,
  form: CachedFormDataWithExtraControls,
): boolean {
  const hasCalendarSelection = Object.values(filters ?? {}).some(filter => {
    if (!hasCustomTimeSelection(filter, dataMask[filter.id])) return false;
    if (filter.scope?.excluded?.includes(chartId)) return false;
    if (filter.chartsInScope) return filter.chartsInScope.includes(chartId);
    return (
      !!layoutItem &&
      Array.isArray(filter.scope?.rootPath) &&
      Array.isArray(filter.scope.excluded) &&
      getChartIdsInFilterScope(filter.scope, [chartId], [layoutItem]).includes(
        chartId,
      )
    );
  });
  if (!hasCalendarSelection) return false;

  // Inspect the fields that go into the POST, including the saved chart filters.
  // A second No filter clause does not cancel a point selection on the same column.
  const extra: ExtraFormData | undefined = form.extra_form_data;
  const legacy = form.extra_filters;
  if (
    hasTemporalFilter(extra?.filters) ||
    legacy?.some(
      f =>
        f.op === 'TEMPORAL_RANGE' && (Array.isArray(f.val) || hasRange(f.val)),
    ) ||
    hasAdhocRange(extra?.adhoc_filters)
  )
    return false;
  const override =
    extra?.time_range ?? legacy?.find(f => f.col === '__time_range')?.val;
  if (
    !hasRange(override ?? form.time_range) &&
    !hasAdhocRange(form.adhoc_filters)
  )
    return true;
  // Both series must be bounded. Without a B-specific control, the mixed
  // chart builder inherits the corresponding A control.
  return (
    form.viz_type === VizType.MixedTimeseries &&
    !hasRange(override ?? form.time_range_b ?? form.time_range) &&
    !hasAdhocRange(
      form.adhoc_filters_b === undefined
        ? form.adhoc_filters
        : form.adhoc_filters_b,
    )
  );
}
