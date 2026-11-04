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
import type { PivotTotals } from '../../../plugins/plugin-chart-pivot-table/src/types';

export function pivotTotalsStorageKey(
  userId: number | undefined,
  dashboardId: number,
  chartId: number,
) {
  return userId
    ? `dashboard__pivot_totals:${JSON.stringify([userId, dashboardId, chartId])}`
    : undefined;
}

export function readPivotTotals(
  key: string | undefined,
): PivotTotals | undefined {
  if (!key) return undefined;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      value &&
      typeof value === 'object' &&
      'rowSubTotals' in value &&
      'colTotals' in value &&
      typeof value.rowSubTotals === 'boolean' &&
      typeof value.colTotals === 'boolean'
    ) {
      return {
        rowSubTotals: value.rowSubTotals,
        colTotals: value.colTotals,
        colSubTotals: false,
        rowTotals: false,
      };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function writePivotTotals(key: string | undefined, value: PivotTotals) {
  if (!key) return;
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        rowSubTotals: value.rowSubTotals,
        colTotals: value.colTotals,
      }),
    );
  } catch {
    /* Storage restrictions must not block the view controls. */
  }
}
