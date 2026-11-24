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
import type { ReactNode } from 'react';
import { css, styled } from '@apache-superset/core/theme';
import { t } from '@apache-superset/core/translation';
import { Icons } from '@superset-ui/core/components/Icons';

export type DashboardTone = 'primary' | 'info' | 'warning' | 'success' | 'neutral';

export interface ParsedDashboardTitle {
  domain: string;
  displayTitle: string;
  caliber: string;
}

export function parseDashboardTitle(rawTitle?: string): ParsedDashboardTitle {
  const title = rawTitle ?? '';
  const parts = title
    .split(/[|｜]/)
    .map(part => part.trim())
    .filter(Boolean);
  if (parts.length > 2) {
    return {
      domain: parts[0],
      displayTitle: parts.slice(1, -1).join(' · '),
      caliber: parts[parts.length - 1],
    };
  }
  return {
    domain: '',
    displayTitle: title,
    caliber: '',
  };
}

export function getCaliberTone(caliber: string): DashboardTone {
  if (!caliber) return 'neutral';
  if (caliber.includes('配送')) return 'primary';
  if (caliber.includes('自然')) return 'info';
  if (caliber.includes('订单')) return 'warning';
  return 'neutral';
}

export function getDashboardVisual(
  rawTitle?: string,
  caliber?: string,
): { icon: ReactNode; tone: DashboardTone } {
  const text = rawTitle ?? '';
  const resolvedCaliber = caliber ?? parseDashboardTitle(text).caliber;
  const tone = getCaliberTone(resolvedCaliber);

  if (text.includes('定稿')) {
    return { icon: <Icons.CheckCircleOutlined />, tone: 'success' };
  }
  if (text.includes('市场') && text.includes('趋势')) {
    return { icon: <Icons.AreaChartOutlined />, tone: 'info' };
  }
  if (text.includes('趋势')) {
    return { icon: <Icons.LineChartOutlined />, tone: tone === 'neutral' ? 'primary' : tone };
  }
  if (text.includes('市场') || text.includes('竞对')) {
    return { icon: <Icons.FundProjectionScreenOutlined />, tone: 'info' };
  }
  if (text.includes('SKU') || text.includes('经营')) {
    return { icon: <Icons.AppstoreOutlined />, tone: tone === 'neutral' ? 'primary' : tone };
  }
  if (text.includes('表') || text.includes('BASE') || text.includes('明细')) {
    return { icon: <Icons.TableOutlined />, tone };
  }
  if (text.includes('占比') || text.includes('结构')) {
    return { icon: <Icons.PieChartOutlined />, tone };
  }
  return { icon: <Icons.BarChartOutlined />, tone: tone === 'neutral' ? 'primary' : tone };
}

export const SymbolTile = styled.span<{ $tone?: DashboardTone; $size?: 'sm' | 'md' }>`
  ${({ theme, $tone = 'primary', $size = 'md' }) => {
    const dim = $size === 'sm' ? 28 : 32;
    const fontSize = $size === 'sm' ? 14 : 15;
    let bg = theme.colorPrimaryBg;
    let color = theme.colorPrimary;
    let border = theme.colorPrimaryBorder;

    if ($tone === 'info') {
      bg = theme.colorInfoBg;
      color = theme.colorInfo;
      border = theme.colorInfoBorder;
    } else if ($tone === 'warning') {
      bg = theme.colorWarningBg;
      color = theme.colorWarning;
      border = theme.colorWarningBorder;
    } else if ($tone === 'success') {
      bg = theme.colorSuccessBg;
      color = theme.colorSuccess;
      border = theme.colorSuccessBorder;
    } else if ($tone === 'neutral') {
      bg = theme.colorFillTertiary;
      color = theme.colorTextSecondary;
      border = theme.colorBorderSecondary;
    }

    return css`
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      width: ${dim}px;
      height: ${dim}px;
      border-radius: 8px;
      background: ${bg};
      color: ${color};
      border: 1px solid ${border};
      font-size: ${fontSize}px;
      line-height: 1;
    `;
  }}
`;

export const CaliberPill = styled.span<{ $tone?: DashboardTone }>`
  ${({ theme, $tone = 'neutral' }) => {
    let bg = theme.colorFillTertiary;
    let color = theme.colorTextSecondary;
    let border = theme.colorBorderSecondary;

    if ($tone === 'primary') {
      bg = theme.colorPrimaryBg;
      color = theme.colorPrimaryText;
      border = theme.colorPrimaryBorder;
    } else if ($tone === 'info') {
      bg = theme.colorInfoBg;
      color = theme.colorInfoText;
      border = theme.colorInfoBorder;
    } else if ($tone === 'warning') {
      bg = theme.colorWarningBg;
      color = theme.colorWarningText;
      border = theme.colorWarningBorder;
    } else if ($tone === 'success') {
      bg = theme.colorSuccessBg;
      color = theme.colorSuccessText;
      border = theme.colorSuccessBorder;
    }

    return css`
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 500;
      line-height: 17px;
      white-space: nowrap;
      background: ${bg};
      color: ${color};
      border: 1px solid ${border};
    `;
  }}
`;

const StatusWrap = styled.span<{ $published: boolean }>`
  ${({ theme, $published }) => css`
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: ${$published ? 500 : 400};
    line-height: 1.4;
    white-space: nowrap;
    color: ${$published ? theme.colorTextSecondary : theme.colorTextTertiary};

    &::before {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 999px;
      flex-shrink: 0;
      background: ${$published ? theme.colorSuccess : theme.colorTextQuaternary};
    }
  `}
`;

export function StatusIndicator({ published }: { published?: boolean }) {
  return (
    <StatusWrap $published={Boolean(published)}>
      {published ? t('Published') : t('Draft')}
    </StatusWrap>
  );
}
