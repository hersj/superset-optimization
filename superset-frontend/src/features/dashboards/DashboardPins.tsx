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
import { useState } from 'react';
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
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr));
  gap: ${({ theme }) => theme.sizeUnit * 4}px;
  .ant-card {
    height: 100%;
    border-radius: ${({ theme }) => theme.borderRadiusLG}px;
    border-color: ${({ theme }) => theme.colorPrimaryBorder};
    background: linear-gradient(
      135deg,
      ${({ theme }) => theme.colorPrimaryBg},
      ${({ theme }) => theme.colorBgContainer} 45%
    );
    box-shadow: ${({ theme }) => theme.boxShadowTertiary};
    transition: box-shadow ${({ theme }) => theme.motionDurationMid};
  }
  .ant-card:hover,
  .ant-card:focus-within {
    box-shadow: ${({ theme }) => theme.boxShadowSecondary};
  }
  .ant-card-body {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 24px;
    height: 100%;
  }
  .pin-symbol {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    color: ${({ theme }) => theme.colorPrimary};
    background: ${({ theme }) => theme.colorBgContainer};
    border-radius: ${({ theme }) => theme.borderRadiusLG}px;
  }
  .ant-tag {
    margin-inline-end: 0;
  }
  a {
    color: ${({ theme }) => theme.colorText};
    font-size: ${({ theme }) => theme.fontSizeLG}px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  @media (prefers-reduced-motion: reduce) {
    .ant-card {
      transition: none;
    }
  }
`;

export default function DashboardPins({
  pins,
  loading,
  saving,
  failed,
  retry,
  savePins,
  togglePin,
}: ReturnType<typeof useDashboardPins>) {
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
          <Typography.Title level={4} style={{ margin: 0 }}>
            <Icons.PushpinOutlined /> {t('My pinned dashboards')}
          </Typography.Title>
          <Typography.Text type="secondary">
            {t('Your shortcuts, in your order. Synced to your account.')}
          </Typography.Text>
        </Flex>
        {pins.length > 0 && (
          <Button
            buttonStyle="secondary"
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
      ) : pins.length === 0 ? (
        <Card>
          <Typography.Text type="secondary">
            {t('Pin dashboards below to keep them here.')}
          </Typography.Text>
        </Card>
      ) : (
        <Grid>
          {pins.map((dashboard, index) => {
            const parts = dashboard.dashboard_title
              .split(/[|｜]/)
              .map(part => part.trim())
              .filter(Boolean);
            return (
              <Card key={dashboard.id}>
                <Flex justify="space-between" align="center" gap="small">
                  <Flex gap="small" align="center">
                    <span className="pin-symbol" aria-hidden="true">
                      <Icons.BarChartOutlined iconSize="l" />
                    </span>
                    <Typography.Text type="secondary">
                      {parts.length > 1 ? parts[0] : t('Dashboard')}
                    </Typography.Text>
                  </Flex>
                  <Tag color={dashboard.published ? 'success' : undefined}>
                    {dashboard.published ? t('Published') : t('Draft')}
                  </Tag>
                </Flex>
                <DashboardEntry dashboard={dashboard}>
                  {parts.length > 2
                    ? parts.slice(1, -1).join(' · ')
                    : dashboard.dashboard_title}
                </DashboardEntry>
                <Typography.Paragraph
                  type="secondary"
                  ellipsis={{ rows: 2 }}
                  style={{ margin: 0, flex: 1 }}
                >
                  {dashboard.description ||
                    (parts.length > 2
                      ? parts[parts.length - 1]
                      : t('Explore charts and filters'))}
                </Typography.Paragraph>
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
                    <Button
                      buttonStyle="link"
                      disabled={saving}
                      onClick={() => togglePin(dashboard)}
                    >
                      {t('Unpin dashboard')}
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
