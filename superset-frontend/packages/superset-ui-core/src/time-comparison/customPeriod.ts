/*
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
import { PersonalSortOrder, QueryFormData, QueryObject } from '../query';
import { DataRecord } from '../types';
import { getTimeFormatter } from '../time-format/TimeFormatterRegistrySingleton';
import { TimeGranularity } from '../time-format/types';

export const CUSTOM_PERIOD_SUFFIX = 'custom_period';
const DAY = 86400000;
export interface CustomPeriodComparison {
  currentTimeRange: string;
  comparisonTimeRange: string;
  timeColumn?: string;
  comparisonEndMode?: 'manual';
}

function dateValue(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error('Periods require ISO calendar dates');
  const result = Date.parse(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(result) ||
    new Date(result).toISOString().slice(0, 10) !== value
  ) {
    throw new Error('Invalid calendar date');
  }
  return result;
}

function bounds(range: string): [number, number] {
  const parts = range.split(' : ');
  if (parts.length !== 2)
    throw new Error('Select a finite current and comparison period');
  const start = dateValue(parts[0]);
  const end = dateValue(parts[1]);
  if (start >= end) throw new Error('Period end must follow its start');
  return [start, end];
}

export function getPeriodDayCount(range: string): number {
  const [start, end] = bounds(range);
  return (end - start) / DAY;
}

export function createCustomPeriodComparison(
  currentTimeRange: string,
  start: string,
  end: string,
  timeColumn?: string,
): CustomPeriodComparison {
  bounds(currentTimeRange);
  const first = dateValue(start);
  const last = dateValue(end);
  if (first > last) throw new Error('Comparison end precedes its start');
  const comparisonTimeRange = `${start} : ${new Date(last + DAY).toISOString().slice(0, 10)}`;
  bounds(comparisonTimeRange);
  return {
    currentTimeRange,
    comparisonTimeRange,
    ...(timeColumn ? { timeColumn } : {}),
  };
}

export function getCustomPeriodComparison(
  formData: Pick<QueryFormData, 'extra_form_data'>,
): CustomPeriodComparison | undefined {
  const value =
    formData.extra_form_data?.custom_form_data?.custom_period_comparison;
  if (value == null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid custom comparison');
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.currentTimeRange !== 'string' ||
    typeof candidate.comparisonTimeRange !== 'string' ||
    (candidate.timeColumn != null &&
      typeof candidate.timeColumn !== 'string') ||
    (candidate.comparisonEndMode != null &&
      candidate.comparisonEndMode !== 'manual')
  ) {
    throw new Error('Invalid custom comparison');
  }
  bounds(candidate.currentTimeRange);
  bounds(candidate.comparisonTimeRange);
  return candidate as unknown as CustomPeriodComparison;
}

export function formatCustomPeriodComparisonLabel(
  period: CustomPeriodComparison,
  { compact = false }: { compact?: boolean } = {},
): string {
  const format = (range: string) => {
    const [start, end] = bounds(range);
    return `${new Date(start).toISOString().slice(0, 10)} ～ ${new Date(end - DAY).toISOString().slice(0, 10)}，${(end - start) / DAY} 天`;
  };
  const unequal =
    getPeriodDayCount(period.currentTimeRange) !==
    getPeriodDayCount(period.comparisonTimeRange);
  const ranges = `当前：${format(period.currentTimeRange)}；对比：${format(period.comparisonTimeRange)}`;
  if (compact) return unequal ? `${ranges} · 天数不同` : ranges;
  return `${ranges}；按完整期间总量比较${unequal ? '（期间长度不同，总量变化受天数影响）' : ''}`;
}

export function buildCustomPeriodComparisonQuery(
  query: QueryObject,
  period: CustomPeriodComparison,
): QueryObject {
  bounds(period.currentTimeRange);
  bounds(period.comparisonTimeRange);
  const timeColumn = period.timeColumn || query.granularity;
  const extras = { ...query.extras };
  // Nested extras reject time_compare; each custom period has its own bounds.
  delete extras.time_compare;
  delete extras.instant_time_comparison_range;
  return {
    ...query,
    time_range: period.comparisonTimeRange,
    since: undefined,
    until: undefined,
    time_shift: undefined,
    time_offsets: [],
    time_compare: [],
    extras,
    filters: query.filters?.map(filter =>
      filter.op === 'TEMPORAL_RANGE' && filter.col === timeColumn
        ? { ...filter, val: period.comparisonTimeRange }
        : filter,
    ),
  };
}

export function calculatePeriodDifference(
  a: unknown,
  b: unknown,
): {
  valueDifference: number | null;
  percentDifferenceNum: number | null;
} {
  if (
    typeof a !== 'number' ||
    typeof b !== 'number' ||
    !Number.isFinite(a) ||
    !Number.isFinite(b)
  ) {
    return { valueDifference: null, percentDifferenceNum: null };
  }
  const valueDifference = a - b;
  return {
    valueDifference,
    percentDifferenceNum: b === 0 ? null : valueDifference / Math.abs(b),
  };
}

function normalizeDate(value: unknown): string {
  if (typeof value === 'string' && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) {
    // SQL calendar dates and naive datetimes already represent business dates.
    const calendarDate = value.slice(0, 10);
    dateValue(calendarDate);
    return calendarDate;
  }
  if (
    !(value instanceof Date) &&
    typeof value !== 'number' &&
    typeof value !== 'string'
  ) {
    throw new Error('Invalid calendar date');
  }
  const instant = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(instant.getTime()))
    throw new Error('Invalid calendar date');
  const calendarDate = getTimeFormatter(
    undefined,
    TimeGranularity.DAY,
  )(instant);
  dateValue(calendarDate);
  return calendarDate;
}

function bucket(value: unknown, start: number, grain: string): number {
  const text = normalizeDate(value);
  const date = new Date(dateValue(text));
  const origin = new Date(start);
  const months =
    (date.getUTCFullYear() - origin.getUTCFullYear()) * 12 +
    date.getUTCMonth() -
    origin.getUTCMonth();
  if (grain === 'P1M') return months;
  if (grain.startsWith('P3M')) {
    const fiscalShift = grain === 'P3M_FISCAL' ? 3 : 0;
    return (
      Math.floor(
        (date.getUTCFullYear() * 12 + date.getUTCMonth() - fiscalShift) / 3,
      ) -
      Math.floor(
        (origin.getUTCFullYear() * 12 + origin.getUTCMonth() - fiscalShift) / 3,
      )
    );
  }
  if (grain.startsWith('P1Y')) {
    const fiscalShift = grain === 'P1Y_FISCAL' ? 3 : 0;
    return (
      Math.floor(
        (date.getUTCFullYear() * 12 + date.getUTCMonth() - fiscalShift) / 12,
      ) -
      Math.floor(
        (origin.getUTCFullYear() * 12 + origin.getUTCMonth() - fiscalShift) /
          12,
      )
    );
  }
  if (grain.startsWith('P1W')) {
    const weekStart = grain === 'P1W_SUN' ? 0 : 1;
    const floorWeek = (d: Date) =>
      d.getTime() / DAY - ((d.getUTCDay() - weekStart + 7) % 7);
    return (floorWeek(date) - floorWeek(origin)) / 7;
  }
  if (grain !== 'P1D')
    throw new Error(`Unsupported comparison time grain: ${grain}`);
  return (date.getTime() - start) / DAY;
}

/** Maps an aligned axis bucket to its real comparison date, including partial buckets. */
export function getCustomComparisonBucketDate(
  value: unknown,
  period: CustomPeriodComparison,
  timeGrain = 'P1D',
): string | null {
  const [currentStart] = bounds(period.currentTimeRange);
  const [start, end] = bounds(period.comparisonTimeRange);
  const currentOrigin = new Date(currentStart);
  const comparisonOrigin = new Date(start);
  if (
    timeGrain === 'P1D' &&
    currentOrigin.getUTCMonth() === comparisonOrigin.getUTCMonth() &&
    currentOrigin.getUTCDate() === comparisonOrigin.getUTCDate() &&
    currentOrigin.getUTCFullYear() !== comparisonOrigin.getUTCFullYear()
  ) {
    const date = new Date(dateValue(normalizeDate(value)));
    const month = date.getUTCMonth();
    date.setUTCFullYear(
      date.getUTCFullYear() +
        comparisonOrigin.getUTCFullYear() -
        currentOrigin.getUTCFullYear(),
    );
    // A missing leap day has no counterpart; it must not become March 1.
    return date.getUTCMonth() === month &&
      date.getTime() >= start &&
      date.getTime() < end
      ? date.toISOString().slice(0, 10)
      : null;
  }
  const ordinal = bucket(value, currentStart, timeGrain);
  const date = new Date(start);
  const monthStep = timeGrain.startsWith('P1Y')
    ? 12
    : timeGrain.startsWith('P3M')
      ? 3
      : timeGrain === 'P1M'
        ? 1
        : 0;
  const dayStep = timeGrain.startsWith('P1W') ? 7 : 1;
  if (monthStep) {
    date.setUTCDate(1);
    if (timeGrain === 'P1Y_FISCAL') {
      date.setUTCFullYear(
        date.getUTCFullYear() - (date.getUTCMonth() < 3 ? 1 : 0),
      );
      date.setUTCMonth(3);
    } else {
      date.setUTCMonth(Math.floor(date.getUTCMonth() / monthStep) * monthStep);
    }
    date.setUTCMonth(date.getUTCMonth() + ordinal * monthStep);
  } else {
    if (dayStep === 7) {
      const weekStart = timeGrain === 'P1W_SUN' ? 0 : 1;
      date.setUTCDate(
        date.getUTCDate() - ((date.getUTCDay() - weekStart + 7) % 7),
      );
    }
    date.setUTCDate(date.getUTCDate() + ordinal * dayStep);
  }
  const next = new Date(date);
  if (monthStep) next.setUTCMonth(next.getUTCMonth() + monthStep);
  else next.setUTCDate(next.getUTCDate() + dayStep);
  return date.getTime() < end && next.getTime() > start
    ? date.toISOString().slice(0, 10)
    : null;
}

/** Both periods are independently aggregated; missing rows never become zero. */
export function mergeCustomPeriodComparisonRows(
  current: DataRecord[],
  comparison: DataRecord[],
  dimensions: string[],
  metrics: string[],
  period: CustomPeriodComparison,
  timeGrain = 'P1D',
  temporalDimensions: string[] = [],
): DataRecord[] {
  const starts = [
    bounds(period.currentTimeRange)[0],
    bounds(period.comparisonTimeRange)[0],
  ];
  const currentStart = new Date(starts[0]);
  const comparisonStart = new Date(starts[1]);
  const alignCalendarYears =
    timeGrain === 'P1D' &&
    currentStart.getUTCMonth() === comparisonStart.getUTCMonth() &&
    currentStart.getUTCDate() === comparisonStart.getUTCDate() &&
    currentStart.getUTCFullYear() !== comparisonStart.getUTCFullYear();
  const timeDimensions = new Set(temporalDimensions);
  const datesByBucket = new Map<string, [unknown, unknown]>();
  const entries = new Map<
    string,
    {
      row: DataRecord;
      keys: unknown[];
      dates: Record<string, [unknown, unknown]>;
    }
  >();
  [current, comparison].forEach((rows, side) => {
    const seen = new Set<string>();
    rows.forEach(row => {
      const keys = dimensions.map(dim => {
        if (!timeDimensions.has(dim)) return row[dim];
        if (!alignCalendarYears || side === 0)
          return bucket(row[dim], starts[side], timeGrain);
        const date = new Date(dateValue(normalizeDate(row[dim])));
        const month = date.getUTCMonth();
        date.setUTCFullYear(
          date.getUTCFullYear() +
            currentStart.getUTCFullYear() -
            comparisonStart.getUTCFullYear(),
        );
        const position = bucket(
          date.toISOString().slice(0, 10),
          starts[0],
          timeGrain,
        );
        // Keep an unmatched leap day as its own row so full-period totals retain it.
        return date.getUTCMonth() === month ? position : position - 0.5;
      });
      const key = JSON.stringify(keys);
      if (seen.has(key))
        throw new Error('Duplicate dimension key in period query');
      seen.add(key);
      let entry = entries.get(key);
      if (!entry) {
        entry = { row: {}, keys, dates: {} };
        dimensions.forEach(dim => {
          entry!.row[dim] = row[dim];
        });
        metrics.forEach(metric => {
          entry!.row[metric] = null;
          entry!.row[`${metric}__${CUSTOM_PERIOD_SUFFIX}`] = null;
        });
        entries.set(key, entry);
      }
      metrics.forEach(metric => {
        entry!.row[side === 0 ? metric : `${metric}__${CUSTOM_PERIOD_SUFFIX}`] =
          row[metric] ?? null;
      });
      temporalDimensions.forEach(dim => {
        // Missing business groups must not split a shared temporal bucket.
        const dateKey = JSON.stringify([dim, keys[dimensions.indexOf(dim)]]);
        const dates = datesByBucket.get(dateKey) || [null, null];
        dates[side] = row[dim];
        datesByBucket.set(dateKey, dates);
        entry!.dates[dim] = dates;
      });
    });
  });
  const result = [...entries.values()];
  result.sort((a, b) => {
    for (const dim of temporalDimensions) {
      const index = dimensions.indexOf(dim);
      const diff = Number(a.keys[index]) - Number(b.keys[index]);
      if (diff) return diff;
    }
    return 0;
  });
  const unit = timeGrain.startsWith('P1W')
    ? '周'
    : timeGrain.startsWith('P1M')
      ? '月'
      : timeGrain.startsWith('P3M')
        ? '季度'
        : timeGrain.startsWith('P1Y')
          ? '年'
          : '天';
  return result.map(entry => {
    temporalDimensions.forEach(dim => {
      const [a, b] = entry.dates[dim] || [];
      const format = (value: unknown) =>
        value == null ? '—' : normalizeDate(value);
      const position = Number(entry.keys[dimensions.indexOf(dim)]);
      const label = Number.isInteger(position)
        ? `第${position + 1}${unit}`
        : '未匹配日期';
      entry.row[dim] = `${label} · 当前 ${format(a)} / 对比 ${format(b)}`;
    });
    return entry.row;
  });
}

/** Re-key server personal_sort_order temporal values to match merged period labels. */
export function remapCustomPeriodPersonalSortOrder(
  order: PersonalSortOrder | undefined,
  mergedRows: DataRecord[],
  temporalDimensions: string[] = [],
): PersonalSortOrder | undefined {
  if (
    !order?.columns.length ||
    !order.values.length ||
    !temporalDimensions.length
  ) {
    return order;
  }
  const timeDimensions = new Set(temporalDimensions);
  const temporalColumnIndexes = order.columns
    .map((column, index) => (timeDimensions.has(column) ? index : -1))
    .filter(index => index >= 0);
  if (!temporalColumnIndexes.length) return order;

  const labelsByDimension = new Map<string, Map<string, string>>();
  temporalColumnIndexes.forEach(colIndex => {
    const dim = order.columns[colIndex];
    const map = new Map<string, string>();
    mergedRows.forEach(row => {
      const mergedValue = row[dim];
      if (typeof mergedValue !== 'string') return;
      const match = / · 当前 (\d{4}-\d{2}-\d{2}) \/ 对比 /.exec(mergedValue);
      if (match && !map.has(match[1])) {
        map.set(match[1], mergedValue);
      }
    });
    labelsByDimension.set(dim, map);
  });

  return {
    columns: order.columns,
    values: order.values.map(tuple =>
      tuple.map((value, colIndex) => {
        const dim = order.columns[colIndex];
        const map = labelsByDimension.get(dim);
        if (!map || value == null) return value;
        if (typeof value === 'string' && / · 当前 /.test(value)) return value;
        const calendarDate = normalizeDate(value);
        return map.get(calendarDate) ?? value;
      }),
    ),
  };
}
