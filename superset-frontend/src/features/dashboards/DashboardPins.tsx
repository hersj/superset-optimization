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
import { useRef, useState } from 'react';
import { styled } from '@apache-superset/core/theme';
import { t } from '@apache-superset/core/translation';
import { Alert } from '@apache-superset/core/components';
import {
  Button,
  Card,
  Flex,
  Skeleton,
  Tag,
  Typography,
} from '@superset-ui/core/components';
import { Icons } from '@superset-ui/core/components/Icons';
import DashboardEntry from './DashboardEntry';
import useDashboardPins from './useDashboardPins';

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  .ant-card {
    border-radius: 12px;
    border-color: ${({ theme }) => theme.colorBorderSecondary};
    box-shadow: none;
  }
  .ant-card:hover,
  .ant-card:focus-within {
    border-color: ${({ theme }) => theme.colorPrimary};
  }
  .ant-card-body {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .pin-symbol {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    color: ${({ theme }) => theme.colorPrimary};
    background: ${({ theme }) => theme.colorPrimaryBg};
    border-radius: 8px;
  }
  .pin-name {
    min-width: 0;
    flex: 1;
  }
  a {
    color: ${({ theme }) => theme.colorText};
    font-size: ${({ theme }) => theme.fontSize}px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  @media (max-width: 1000px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  @media (max-width: 600px) {
    grid-template-columns: 1fr;
  }
`;

export default function DashboardPins({
  pins,
  visiblePins = pins,
  loading,
  saving,
  failed,
  retry,
  savePins,
  togglePin,
}: ReturnType<typeof useDashboardPins>) {
  const dragged = useRef<number>();
  const [editing, setEditing] = useState(false);
  const move = (index: number, offset: number) => {
    const next = [...pins];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    savePins(next);
  };
  return (
    <section aria-label={t('My pinned dashboards')}>
      <Flex
        justify="space-between"
        align="center"
        gap="small"
        wrap
        style={{ marginBottom: 16 }}
      >
        <Flex vertical gap={4}>
          <Typography.Title level={4} style={{ margin: 0, fontSize: 13 }}>
            {t('Pinned dashboards')}
          </Typography.Title>
        </Flex>
        {pins.length > 0 && (
          <Button
            buttonStyle="link"
            disabled={saving || loading}
            onClick={() => setEditing(value => !value)}
          >
            {editing ? t('Done') : t('Arrange shortcuts')}
          </Button>
        )}
      </Flex>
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
        <Grid>
          {visiblePins.map(dashboard => {
            const index = pins.findIndex(pin => pin.id === dashboard.id);
            const parts = dashboard.dashboard_title
              .split(/[|｜]/)
              .map(part => part.trim())
              .filter(Boolean);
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
                <Flex gap="small" align="center">
                  <span className="pin-symbol" aria-hidden="true">
                    <Icons.BarChartOutlined iconSize="l" />
                  </span>
                  <div className="pin-name">
                    <DashboardEntry dashboard={dashboard}>
                      {parts.length > 2
                        ? parts.slice(1, -1).join(' · ')
                        : dashboard.dashboard_title}
                    </DashboardEntry>
                    {parts.length > 2 && (
                      <Typography.Text
                        type="secondary"
                        style={{ display: 'block', fontSize: 12 }}
                      >
                        {parts[parts.length - 1]}
                      </Typography.Text>
                    )}
                    {!dashboard.published && <Tag>{t('Draft')}</Tag>}
                  </div>
                  <Button
                    buttonStyle="link"
                    buttonSize="xsmall"
                    disabled={saving}
                    aria-label={t('Unpin %s', dashboard.dashboard_title)}
                    onClick={() => togglePin(dashboard)}
                  >
                    <Icons.PushpinFilled />
                  </Button>
                </Flex>
                {editing && (
                  <Flex gap="small" wrap>
                    <Button
                      buttonStyle="secondary"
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
