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
import { styled } from '@apache-superset/core/theme';
import { Icons } from '@superset-ui/core/components';
import type {
  CustomSeriesOption,
  XAXisComponentOption,
  YAXisComponentOption,
} from 'echarts';
import type { EChartsCoreOption } from 'echarts/core';
import type { MatrixBarDatum, MatrixShareMonth } from './types';

export const MONTH_HEADER_HEIGHT = 44;
export const MATRIX_MONTH_RIGHT = 16;

const Header = styled.div`
  display: grid;
  height: ${MONTH_HEADER_HEIGHT}px;
  color: ${({ theme }) => theme.colorTextSecondary};
  background: ${({ theme }) => theme.colorFillQuaternary};
  border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  border-radius: ${({ theme }) => theme.borderRadiusSM}px
    ${({ theme }) => theme.borderRadiusSM}px 0 0;
  align-items: stretch;

  > span {
    align-self: center;
    padding-inline: ${({ theme }) => theme.sizeUnit * 3}px;
    font-size: ${({ theme }) => theme.fontSizeSM}px;
  }
`;

const MonthButton = styled.button`
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 6px;
  padding: 0 4px;
  min-width: 0;
  border: 0;
  color: inherit;
  background: transparent;
  font: inherit;
  font-size: ${({ theme }) => theme.fontSizeSM}px;
  cursor: pointer;

  > span:first-of-type {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &:enabled:hover,
  &[aria-pressed='true'] {
    color: ${({ theme }) => theme.colorPrimaryText};
    background: ${({ theme }) => theme.colorPrimaryBg};
  }

  &[aria-pressed='true'] {
    font-weight: 600;
    box-shadow: inset 0 -2px ${({ theme }) => theme.colorPrimary};
  }

  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colorPrimary};
    outline-offset: -3px;
  }

  &:disabled {
    color: ${({ theme }) => theme.colorTextDisabled};
    cursor: default;
  }
`;

export function MatrixMonthHeader({
  months,
  activeMonth,
  direction,
  left,
  right,
  width,
  onSort,
}: {
  months: MatrixShareMonth[];
  activeMonth?: MatrixShareMonth;
  direction?: 'asc' | 'desc';
  left: number;
  right: number;
  width: number;
  onSort: (key: string) => void;
}) {
  return (
    <Header
      role="group"
      aria-label={t('按月份市场份额排序')}
      style={{
        width,
        gridTemplateColumns: `${left}px repeat(${months.length}, minmax(0, 1fr)) ${right}px`,
      }}
    >
      <span>{t('竞对')}</span>
      {months.map(month => {
        const active = month === activeMonth;
        const sortDirection = active ? direction : undefined;
        const icon =
          sortDirection === 'asc' ? (
            <Icons.UpOutlined />
          ) : sortDirection === 'desc' ? (
            <Icons.DownOutlined />
          ) : (
            <Icons.SortAscendingOutlined />
          );
        return (
          <MonthButton
            type="button"
            key={month.key}
            data-month={month.key}
            data-sort-direction={sortDirection}
            aria-pressed={active}
            title={month.label}
            aria-label={
              !month.shares.size
                ? t('%s 无市场份额数据', month.label)
                : sortDirection === 'desc'
                  ? t('按 %s 市场份额升序', month.label)
                  : t('按 %s 市场份额降序', month.label)
            }
            disabled={!month.shares.size}
            onClick={() => onSort(month.key)}
          >
            <span>{month.label}</span>
            <span aria-hidden="true">{icon}</span>
          </MonthButton>
        );
      })}
    </Header>
  );
}

type MatrixChartOptions = EChartsCoreOption & {
  xAxis: Omit<XAXisComponentOption, 'data'> & { data: string[] };
  yAxis: Omit<YAXisComponentOption, 'data'> & { data: string[] };
  series: (Omit<CustomSeriesOption, 'data'> & { data: MatrixBarDatum[] })[];
};

export function applyMonthShareOrder(
  options: EChartsCoreOption,
  months: MatrixShareMonth[],
  month: MatrixShareMonth | undefined,
  direction: 'asc' | 'desc' | undefined,
  left: number,
  highlight: string,
): MatrixChartOptions {
  // The matrix transform emits a single category axis per dimension.
  const matrix = options as MatrixChartOptions;
  const yLabels = matrix.yAxis.data;
  const { series } = matrix;
  const positions = yLabels.map((_, index) => index);

  if (month) {
    positions.sort((a, b) => {
      const leftShare = month.shares.get(a);
      const rightShare = month.shares.get(b);
      if (leftShare == null) return rightShare == null ? 0 : 1;
      if (rightShare == null) return -1;
      return direction === 'asc'
        ? leftShare - rightShare
        : rightShare - leftShare;
    });
  }
  const rowIndexes = new Map(
    positions.map((original, index) => [original, index]),
  );

  return {
    ...matrix,
    // The month controls and the canvas use the same fixed grid insets.
    grid: {
      top: 0,
      left,
      right: MATRIX_MONTH_RIGHT,
      bottom: 16,
      containLabel: false,
    },
    xAxis: {
      ...matrix.xAxis,
      name: '',
      axisLabel: { show: false },
      splitArea: {
        show: Boolean(month),
        areaStyle: {
          color: months.map(item =>
            item === month ? highlight : 'transparent',
          ),
        },
      },
    },
    yAxis: {
      ...matrix.yAxis,
      name: '',
      data: positions.map(index => yLabels[index]),
      axisLabel: {
        ...matrix.yAxis.axisLabel,
        width: left - 16,
      },
    },
    // The same row index is remapped for every indicator and comparison point.
    series: month
      ? series.map(entry => ({
          ...entry,
          data: entry.data.map(point => {
            const [x, y, value] = point.value;
            return { ...point, value: [x, rowIndexes.get(y)!, value] };
          }),
        }))
      : series,
  };
}
