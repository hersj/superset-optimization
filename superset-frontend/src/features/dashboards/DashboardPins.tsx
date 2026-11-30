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
import { type ReactNode, useRef, useState } from 'react';
import { css, styled } from '@apache-superset/core/theme';
import { t } from '@apache-superset/core/translation';
import { Alert } from '@apache-superset/core/components';
import {
  Button,
  Card,
  Flex,
  Skeleton,
  Typography,
} from '@superset-ui/core/components';
import { Icons } from '@superset-ui/core/components/Icons';
import DashboardEntry from './DashboardEntry';
import useDashboardPins, { type PinnedDashboard } from './useDashboardPins';
import {
  CaliberPill,
  StatusIndicator,
  SymbolTile,
  getCaliberTone,
  getDashboardVisual,
  parseDashboardTitle,
} from './dashboardMeta';

const MAX_COLLAPSED_PINS = 6;

const SectionHeader = styled(Flex)`
  margin-bottom: 10px;
  .pin-section-title {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorText};
  }
  .pin-section-count {
    font-size: 12px;
    font-weight: 500;
    color: ${({ theme }) => theme.colorTextTertiary};
  }
  .pin-header-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
`;

const Grid = styled.div<{ $editing?: boolean }>`
  ${({ theme, $editing }) => css`
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;

    .ant-card {
      border-radius: 10px;
      border: 1px ${$editing ? 'dashed' : 'solid'}
        ${$editing ? theme.colorPrimaryBorder : theme.colorBorderSecondary};
      background: ${theme.colorBgContainer};
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
      transition:
        border-color ${theme.motionDurationMid},
        box-shadow ${theme.motionDurationMid},
        transform ${theme.motionDurationMid};
    }

    .ant-card:hover,
    .ant-card:focus-within {
      border-color: ${theme.colorPrimaryBorderHover || theme.colorPrimary};
      box-shadow: 0 6px 16px -8px rgba(15, 23, 42, 0.14);
      transform: ${$editing ? 'none' : 'translateY(-1px)'};
    }

    .ant-card-body {
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .pin-name {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .pin-name a {
      display: block;
      color: ${theme.colorText};
      font-size: 13.5px;
      font-weight: 600;
      line-height: 1.35;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      transition: color ${theme.motionDurationFast};
    }

    .ant-card:hover .pin-name a {
      color: ${theme.colorPrimary};
    }

    .pin-meta-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex-wrap: nowrap;
      overflow: hidden;
    }

    .pin-domain {
      font-size: 11px;
      color: ${theme.colorTextTertiary};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .pin-card-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }

    .pin-unpin-btn,
    .pin-action-btn {
      flex-shrink: 0;
      opacity: 0.72;
      padding: 2px 4px;
    }

    .pin-unpin-btn {
      color: ${theme.colorPrimary};
    }

    .pin-action-btn {
      color: ${theme.colorTextSecondary};
    }

    .ant-card:hover .pin-unpin-btn,
    .ant-card:hover .pin-action-btn,
    .pin-unpin-btn:focus-visible,
    .pin-action-btn:focus-visible {
      opacity: 1;
    }

    .pin-reorder-bar {
      padding-top: 6px;
      border-top: 1px solid ${theme.colorBorderSecondary};
    }

    @media (prefers-reduced-motion: reduce) {
      .ant-card {
        transition: none;
        transform: none;
      }
      .ant-card:hover,
      .ant-card:focus-within {
        transform: none;
      }
    }

    @media (max-width: 720px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    @media (max-width: 480px) {
      grid-template-columns: 1fr;
    }
  `}
`;

type DashboardPinsProps = ReturnType<typeof useDashboardPins> & {
  collapseOverflow?: boolean;
  renderActions?: (dashboard: PinnedDashboard) => ReactNode;
};

export default function DashboardPins({
  pins,
  visiblePins = pins,
  loading,
  saving,
  failed,
  retry,
  savePins,
  togglePin,
  collapseOverflow = false,
  renderActions,
}: DashboardPinsProps) {
  const dragged = useRef<number>();
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const canCollapse =
    collapseOverflow && !editing && visiblePins.length > MAX_COLLAPSED_PINS;
  const displayedPins =
    canCollapse && !expanded
      ? visiblePins.slice(0, MAX_COLLAPSED_PINS)
      : visiblePins;

  const move = (index: number, offset: number) => {
    const next = [...pins];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    savePins(next);
  };

  return (
    <section aria-label={t('My pinned dashboards')}>
      <SectionHeader justify="space-between" align="center" gap="small" wrap>
        <Flex align="center" gap={6}>
          <Typography.Title level={4} className="pin-section-title">
            {t('Pinned dashboards')}
          </Typography.Title>
          {visiblePins.length > 0 && (
            <span className="pin-section-count">{visiblePins.length}</span>
          )}
        </Flex>
        <div className="pin-header-actions">
          {canCollapse && (
            <Button
              buttonStyle="link"
              buttonSize="small"
              onClick={() => setExpanded(value => !value)}
            >
              {expanded
                ? t('Collapse')
                : `${t('Expand')} (${visiblePins.length})`}
            </Button>
          )}
          {pins.length > 0 && (
            <Button
              buttonStyle="link"
              buttonSize="small"
              disabled={saving || loading}
              onClick={() => setEditing(value => !value)}
            >
              {editing ? t('Done') : t('Arrange shortcuts')}
            </Button>
          )}
        </div>
      </SectionHeader>
      {loading ? (
        <Skeleton active paragraph={{ rows: 2 }} />
      ) : failed ? (
        <Alert
          type="warning"
          showIcon
          closable={false}
          action={<Button onClick={retry}>{t('Retry')}</Button>}
        >
          {t('Unable to load pinned dashboards.')}
        </Alert>
      ) : visiblePins.length === 0 ? (
        <Typography.Text type="secondary">
          {t('No pinned dashboards')}
        </Typography.Text>
      ) : (
        <Grid $editing={editing}>
          {displayedPins.map(dashboard => {
            const index = pins.findIndex(pin => pin.id === dashboard.id);
            const { domain, displayTitle, caliber } = parseDashboardTitle(
              dashboard.dashboard_title,
            );
            const visual = getDashboardVisual(
              dashboard.dashboard_title,
              caliber,
            );
            const caliberTone = getCaliberTone(caliber);

            return (
              <Card
                key={dashboard.id}
                draggable={editing && !saving}
                onDragStart={() => {
                  dragged.current = dashboard.id;
                }}
                onDragOver={event => {
                  if (editing && !saving) event.preventDefault();
                }}
                onDrop={event => {
                  event.preventDefault();
                  if (
                    saving ||
                    dragged.current === undefined ||
                    dragged.current === dashboard.id
                  )
                    return;
                  const moving = pins.find(pin => pin.id === dragged.current)!;
                  const next = pins.filter(pin => pin.id !== moving.id);
                  next.splice(index, 0, moving);
                  dragged.current = undefined;
                  savePins(next);
                }}
                onDragEnd={() => {
                  dragged.current = undefined;
                }}
              >
                <Flex gap={10} align="center">
                  <SymbolTile $tone={visual.tone} $size="md" aria-hidden="true">
                    {visual.icon}
                  </SymbolTile>
                  <div className="pin-name">
                    <DashboardEntry dashboard={dashboard}>
                      {displayTitle}
                    </DashboardEntry>
                    {(caliber || domain || !dashboard.published) && (
                      <div className="pin-meta-row">
                        {caliber && (
                          <CaliberPill $tone={caliberTone}>
                            {caliber}
                          </CaliberPill>
                        )}
                        {domain && <span className="pin-domain">{domain}</span>}
                        {!dashboard.published && (
                          <StatusIndicator published={false} />
                        )}
                      </div>
                    )}
                  </div>
                  <div className="pin-card-actions">
                    <Button
                      className="pin-unpin-btn"
                      buttonStyle="link"
                      buttonSize="xsmall"
                      disabled={saving}
                      aria-label={t('Unpin %s', dashboard.dashboard_title)}
                      onClick={() => togglePin(dashboard)}
                    >
                      <Icons.PushpinFilled />
                    </Button>
                    {renderActions?.(dashboard)}
                  </div>
                </Flex>
                {editing && (
                  <Flex gap="small" wrap className="pin-reorder-bar">
                    <Button
                      buttonStyle="secondary"
                      buttonSize="xsmall"
                      aria-label={t(
                        'Move %s earlier',
                        dashboard.dashboard_title,
                      )}
                      disabled={saving || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <Icons.CaretLeftOutlined />
                      {t('Move earlier')}
                    </Button>
                    <Button
                      buttonStyle="secondary"
                      buttonSize="xsmall"
                      aria-label={t('Move %s later', dashboard.dashboard_title)}
                      disabled={saving || index === pins.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <Icons.CaretRightOutlined />
                      {t('Move later')}
                    </Button>
                  </Flex>
                )}
              </Card>
            );
          })}
        </Grid>
      )}
    </section>
  );
}
