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
import { useEffect, useState } from 'react';
import { Link, useHistory } from 'react-router-dom';
import { t } from '@apache-superset/core/translation';
import { css, styled } from '@apache-superset/core/theme';
import {
  isFeatureEnabled,
  FeatureFlag,
  SupersetClient,
} from '@superset-ui/core';
import { CardStyles } from 'src/views/CRUD/utils';
import {
  Dropdown,
  Button,
  FaveStar,
  ListViewCard,
  Flex,
  Typography,
} from '@superset-ui/core/components';
import { MenuItem } from '@superset-ui/core/components/Menu';
import { Icons } from '@superset-ui/core/components/Icons';
import { Dashboard } from 'src/views/CRUD/types';
import { assetUrl } from 'src/utils/assetUrl';
import { FacePile } from 'src/components';
import {
  CaliberPill,
  StatusIndicator,
  getCaliberTone,
  parseDashboardTitle,
} from './dashboardMeta';

const DashboardCardStyles = styled(CardStyles)`
  ${({ theme }) => css`
    height: 100%;

    .ant-card {
      height: 100%;
      display: flex;
      flex-direction: column;
      border-radius: 10px;
      border: 1px solid ${theme.colorBorderSecondary};
      background: ${theme.colorBgContainer};
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
      transition:
        box-shadow ${theme.motionDurationMid},
        border-color ${theme.motionDurationMid},
        transform ${theme.motionDurationMid};
    }

    .ant-card:hover,
    .ant-card:focus-within {
      border-color: ${theme.colorPrimaryBorderHover || theme.colorPrimaryBorder};
      box-shadow: 0 8px 20px -10px rgba(15, 23, 42, 0.14);
      transform: translateY(-1px);
    }

    &.compact .ant-card-cover {
      display: none;
    }

    .ant-card-body {
      flex: 1;
      display: flex;
      flex-direction: column;
      padding: 13px 15px 12px;
    }

    .ant-card-meta {
      flex: 1;
      display: flex;
      flex-direction: column;
      margin: 0;
    }

    .ant-card-meta-detail {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
    }

    .ant-card-meta-title {
      margin-bottom: 0;
      font-size: 14px;
      font-weight: 600;
      line-height: 1.4;
      white-space: normal;
    }

    .ant-card-meta-description {
      margin-top: auto;
    }

    .card-meta-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 6px;
      min-height: 20px;
    }

    .card-domain-badge {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 5px;
      font-size: 11px;
      font-weight: 500;
      line-height: 17px;
      background: ${theme.colorFillTertiary};
      color: ${theme.colorTextSecondary};
      white-space: nowrap;
    }

    .card-footer {
      padding-top: 9px;
      border-top: 1px solid ${theme.colorBorderSecondary};
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .card-footer-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .card-modified {
      font-size: 11.5px;
      color: ${theme.colorTextTertiary};
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }

    /* Keep Chinese 2-char initials centered neatly inside compact avatars */
    .ant-avatar {
      width: 22px;
      height: 22px;
      line-height: 20px;
      font-size: 10px !important;
      border: 1.5px solid ${theme.colorBgContainer} !important;
    }

    .ant-avatar .ant-avatar-string {
      line-height: 20px;
      font-size: 10px;
      letter-spacing: -0.5px;
    }

    .card-actions > div {
      width: auto;
      gap: 2px;
      align-items: center;
    }

    @media (prefers-reduced-motion: reduce) {
      .ant-card {
        transition: none;
      }
      .ant-card:hover,
      .ant-card:focus-within {
        transform: none;
      }
    }
  `}
`;

interface DashboardCardProps {
  isChart?: boolean;
  dashboard: Dashboard;
  hasPerm: (name: string) => boolean;
  bulkSelectEnabled: boolean;
  loading: boolean;
  openDashboardEditModal?: (d: Dashboard) => void;
  saveFavoriteStatus: (id: number, isStarred: boolean) => void;
  favoriteStatus: boolean;
  userId?: string | number;
  showThumbnails?: boolean;
  handleBulkDashboardExport: (dashboardsToExport: Dashboard[]) => void;
  onDelete: (dashboard: Dashboard) => void;
  pinned?: boolean;
  pinDisabled?: boolean;
  onTogglePin?: (dashboard: Dashboard) => void;
}

function DashboardCard({
  dashboard,
  hasPerm,
  bulkSelectEnabled,
  userId,
  openDashboardEditModal,
  favoriteStatus,
  saveFavoriteStatus,
  showThumbnails,
  handleBulkDashboardExport,
  onDelete,
  pinned = false,
  pinDisabled = false,
  onTogglePin,
}: DashboardCardProps) {
  const history = useHistory();
  const { domain, displayTitle, caliber } = parseDashboardTitle(
    dashboard.dashboard_title,
  );
  const caliberTone = getCaliberTone(caliber);
  const isCompact = !isFeatureEnabled(FeatureFlag.Thumbnails) || !showThumbnails;
  const canEdit = hasPerm('can_write');
  const canDelete = hasPerm('can_write');
  const canExport = hasPerm('can_export');
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [fetchingThumbnail, setFetchingThumbnail] = useState<boolean>(false);

  useEffect(() => {
    if (
      !fetchingThumbnail &&
      dashboard.id &&
      (thumbnailUrl === undefined || thumbnailUrl === null) &&
      isFeatureEnabled(FeatureFlag.Thumbnails)
    ) {
      if (dashboard.thumbnail_url) {
        setThumbnailUrl(dashboard.thumbnail_url);
      } else {
        setFetchingThumbnail(true);
        SupersetClient.get({
          endpoint: `/api/v1/dashboard/${dashboard.id}`,
        })
          .then(({ json = {} }) => {
            setThumbnailUrl(json.result?.thumbnail_url || '');
            setFetchingThumbnail(false);
          })
          .catch(() => {
            setThumbnailUrl('');
            setFetchingThumbnail(false);
          });
      }
    }
  }, [dashboard, fetchingThumbnail, thumbnailUrl]);

  const menuItems: MenuItem[] = [];

  if (canEdit) {
    menuItems.push({
      key: 'edit',
      label: (
        <div
          role="button"
          tabIndex={0}
          className="action-button"
          onClick={() =>
            openDashboardEditModal && openDashboardEditModal(dashboard)
          }
          data-test="dashboard-card-option-edit-button"
        >
          <Icons.EditOutlined iconSize="l" data-test="edit-alt" /> {t('Edit')}
        </div>
      ),
    });
  }

  if (canExport) {
    menuItems.push({
      key: 'export',
      label: (
        <div
          role="button"
          tabIndex={0}
          onClick={() => handleBulkDashboardExport([dashboard])}
          className="action-button"
          data-test="dashboard-card-option-export-button"
        >
          <Icons.UploadOutlined iconSize="l" /> {t('Export')}
        </div>
      ),
    });
  }

  if (canDelete) {
    menuItems.push({
      key: 'delete',
      label: (
        <div
          role="button"
          tabIndex={0}
          className="action-button"
          onClick={() => onDelete(dashboard)}
          data-test="dashboard-card-option-delete-button"
        >
          <Icons.DeleteOutlined iconSize="l" /> {t('Delete')}
        </div>
      ),
    });
  }

  return (
    <DashboardCardStyles
      className={isCompact ? 'compact' : undefined}
      onClick={() => {
        if (!bulkSelectEnabled) {
          history.push(dashboard.url);
        }
      }}
    >
      <ListViewCard
        loading={dashboard.loading || false}
        title={displayTitle}
        subtitle={
          isCompact && (domain || caliber) ? (
            <div className="card-meta-bar">
              {domain && <span className="card-domain-badge">{domain}</span>}
              {caliber && (
                <CaliberPill $tone={caliberTone}>{caliber}</CaliberPill>
              )}
            </div>
          ) : undefined
        }
        certifiedBy={dashboard.certified_by}
        certificationDetails={dashboard.certification_details}
        cover={dashboard.loading || isCompact ? <></> : null}
        url={bulkSelectEnabled ? undefined : dashboard.url}
        linkComponent={Link}
        imgURL={thumbnailUrl}
        imgFallbackURL={assetUrl(
          '/static/assets/images/dashboard-card-fallback.svg',
        )}
        description={
          <div className="card-footer">
            <div className="card-footer-left">
              {(dashboard.owners || []).length > 0 && (
                <FacePile users={dashboard.owners || []} maxCount={3} />
              )}
              <StatusIndicator published={dashboard.published} />
            </div>
            <Typography.Text type="secondary" className="card-modified">
              {t('Modified %s', dashboard.changed_on_delta_humanized)}
            </Typography.Text>
          </div>
        }
        coverLeft={<FacePile users={dashboard.owners || []} maxCount={3} />}
        actions={
          <ListViewCard.Actions
            onClick={e => {
              e.stopPropagation();
              e.preventDefault();
            }}
          >
            {onTogglePin && (
              <Button
                buttonStyle="link"
                buttonSize="xsmall"
                aria-label={
                  pinned
                    ? t('Unpin %s', dashboard.dashboard_title)
                    : t('Pin %s', dashboard.dashboard_title)
                }
                aria-pressed={pinned}
                disabled={pinDisabled || bulkSelectEnabled}
                onClick={() => onTogglePin(dashboard)}
              >
                {pinned ? <Icons.PushpinFilled /> : <Icons.PushpinOutlined />}
              </Button>
            )}
            {userId && (
              <FaveStar
                itemId={dashboard.id}
                saveFaveStar={saveFavoriteStatus}
                isStarred={favoriteStatus}
              />
            )}
            <Dropdown menu={{ items: menuItems }} trigger={['hover', 'click']}>
              <Button buttonSize="xsmall" buttonStyle="link">
                <Icons.MoreOutlined iconSize="xl" />
              </Button>
            </Dropdown>
          </ListViewCard.Actions>
        }
      />
    </DashboardCardStyles>
  );
}

export default DashboardCard;
