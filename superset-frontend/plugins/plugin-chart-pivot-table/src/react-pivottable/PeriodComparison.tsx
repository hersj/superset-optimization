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
import type { CustomPeriodComparison } from '@superset-ui/core';
import type { Aggregator } from './utilities';

const DAY = 86400000;

export function periodChange(value: number | null) {
  if (value === null) return { text: '-', color: '#687987' };
  if (value === 0) return { text: '0.00%', color: '#687987' };
  return {
    text: `${value > 0 ? '↑' : '↓'} ${(Math.abs(value) * 100).toFixed(2)}%`,
    color: value > 0 ? '#c7352f' : '#23813c',
  };
}

export function periodDates(
  period: CustomPeriodComparison | undefined,
  grain: string | undefined,
  temporalValues: string[],
): [string, string] {
  if (!period) return ['', ''];
  const aligned = temporalValues
    .map(value =>
      /当前 (\d{4}-\d{2}-\d{2}|—) \/ 对比 (\d{4}-\d{2}-\d{2}|—)/.exec(value),
    )
    .find(Boolean);
  return [period.currentTimeRange, period.comparisonTimeRange].map(
    (range, side) => {
      const [startText, endText] = range.split(' : ');
      let start = Date.parse(`${startText}T00:00:00Z`);
      let end = Date.parse(`${endText}T00:00:00Z`);
      if (aligned) {
        const bucket = aligned[side + 1];
        if (bucket === '—') return '-';
        const bucketStart = Date.parse(`${bucket}T00:00:00Z`);
        const bucketEnd = new Date(bucketStart);
        if (grain?.startsWith('P1Y'))
          bucketEnd.setUTCMonth(bucketEnd.getUTCMonth() + 12);
        else if (grain?.startsWith('P3M'))
          bucketEnd.setUTCMonth(bucketEnd.getUTCMonth() + 3);
        else if (grain === 'P1M')
          bucketEnd.setUTCMonth(bucketEnd.getUTCMonth() + 1);
        else
          bucketEnd.setUTCDate(
            bucketEnd.getUTCDate() + (grain?.startsWith('P1W') ? 7 : 1),
          );
        start = Math.max(start, bucketStart);
        end = Math.min(end, bucketEnd.getTime());
      }
      return `${new Date(start).toISOString().slice(0, 10)} ～ ${new Date(end - DAY).toISOString().slice(0, 10)}`;
    },
  ) as [string, string];
}

export function PeriodComparisonDetails({
  aggregate,
  format,
  total,
  dates,
}: {
  aggregate: Aggregator;
  format: (value: number | null) => string;
  total?: Aggregator;
  dates: [string, string];
}) {
  const values = aggregate.getPeriodValues?.();
  if (!values) return null;
  const { current, comparison, valueDifference, percentDifferenceNum } = values;
  const change = periodChange(percentDifferenceNum);
  const totalValue = total?.getPeriodValues?.()?.current;
  const share =
    !aggregate.isRatio &&
    current !== null &&
    current >= 0 &&
    typeof totalValue === 'number' &&
    totalValue > 0 &&
    (total?.getCurrencies?.().length || 0) <= 1
      ? `${((current / totalValue) * 100).toFixed(2)}%`
      : null;
  const difference =
    valueDifference === null
      ? '-'
      : `${valueDifference > 0 ? '+' : valueDifference < 0 ? '−' : ''}${
          aggregate.isPercentageMetric
            ? `${(Math.abs(valueDifference) * 100).toFixed(2)} 个百分点`
            : format(Math.abs(valueDifference))
        }`;
  const row = { display: 'flex', justifyContent: 'space-between', gap: 16 };
  const date = { color: '#687987', fontSize: 12, marginTop: 3 };
  const divider = { borderTop: '1px solid #e3e8eb', margin: '10px 0' };
  return (
    <div
      style={{
        minWidth: 260,
        fontVariantNumeric: 'tabular-nums',
        lineHeight: 1.5,
      }}
    >
      <div style={row}>
        <span>本期</span>
        <strong>{current === null ? '-' : format(current)}</strong>
      </div>
      {dates[0] && <div style={date}>{dates[0]}</div>}
      {share && (
        <div style={{ ...row, marginTop: 9 }}>
          <span>本期占比</span>
          <span>{share}</span>
        </div>
      )}
      <div style={divider} />
      <div style={row}>
        <span>对比期</span>
        <strong>{comparison === null ? '-' : format(comparison)}</strong>
      </div>
      {dates[1] && <div style={date}>{dates[1]}</div>}
      <div style={divider} />
      <div style={row}>
        <span>对比差异</span>
        <span style={{ color: change.color }}>
          {difference}　{change.text}
        </span>
      </div>
    </div>
  );
}
