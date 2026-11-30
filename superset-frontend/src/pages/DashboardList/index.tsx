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
import {
  isFeatureEnabled,
  FeatureFlag,
  SupersetClient,
} from '@superset-ui/core';
import { styled } from '@apache-superset/core/theme';
import { useSelector } from 'react-redux';
import { useState, useMemo, useCallback } from 'react';
import rison from 'rison';
import { isEqual } from 'lodash';
import type { MenuItem } from '@superset-ui/core/components/Menu';
import type {
  ListViewFetchDataConfig,
  ListViewFilterValue,
} from 'src/components/ListView/types';
import {
  createFetchRelated,
  createFetchOwners,
  createErrorHandler,
  handleDashboardDelete,
} from 'src/views/CRUD/utils';
import { OWNER_OPTION_FILTER_PROPS } from 'src/features/owners/OwnerSelectLabel';
import { useListViewResource, useFavoriteStatus } from 'src/views/CRUD/hooks';
import {
  CertifiedBadge,
  Button,
  Flex,
  ConfirmStatusChange,
  DeleteModal,
  FaveStar,
  Loading,
  Tooltip,
  Tabs,
  Dropdown,
} from '@superset-ui/core/components';
import {
  FacePile,
  TagType,
  TagsList,
  ModifiedInfo,
  ImportModal as ImportModelsModal,
  ListView,
  ListViewFilterOperator as FilterOperator,
  type ListViewProps,
  type ListViewFilter,
  type ListViewFilters,
} from 'src/components';
import handleResourceExport from 'src/utils/export';
import SubMenu, { SubMenuProps } from 'src/features/home/SubMenu';
import { dangerouslyGetItemDoNotUse } from 'src/utils/localStorageHelpers';
import Owner from 'src/types/Owner';
import withToasts from 'src/components/MessageToasts/withToasts';
import { Icons } from '@superset-ui/core/components/Icons';
import PropertiesModal from 'src/dashboard/components/PropertiesModal';

import Dashboard from 'src/dashboard/containers/Dashboard';
import {
  Dashboard as CRUDDashboard,
  QueryObjectColumns,
} from 'src/views/CRUD/types';
import { TagTypeEnum } from 'src/components/Tag/TagType';
import { loadTags } from 'src/components/Tag/utils';
import DashboardCard from 'src/features/dashboards/DashboardCard';
import DashboardEntry from 'src/features/dashboards/DashboardEntry';
import DashboardPins from 'src/features/dashboards/DashboardPins';
import useDashboardPins from 'src/features/dashboards/useDashboardPins';
import {
  CaliberPill,
  StatusIndicator,
  SymbolTile,
  getCaliberTone,
  getDashboardVisual,
  parseDashboardTitle,
} from 'src/features/dashboards/dashboardMeta';
import { DashboardStatus } from 'src/features/dashboards/types';
import { UserWithPermissionsAndRoles } from 'src/types/bootstrapTypes';
import { findPermission } from 'src/utils/findPermission';
import { navigateTo } from 'src/utils/navigationUtils';
import { WIDER_DROPDOWN_WIDTH } from 'src/components/ListView/utils';

const PAGE_SIZE = 25;
const EMPTY_DIRECTORY_FILTERS: ListViewFilterValue[] = [];
const PASSWORDS_NEEDED_MESSAGE = t(
  'The passwords for the databases below are needed in order to ' +
    'import them together with the dashboards. Please note that the ' +
    '"Secure Extra" and "Certificate" sections of ' +
    'the database configuration are not present in export files, and ' +
    'should be added manually after the import if they are needed.',
);
const CONFIRM_OVERWRITE_MESSAGE = t(
  'You are importing one or more dashboards that already exist. ' +
    'Overwriting might cause you to lose some of your work. Are you ' +
    'sure you want to overwrite?',
);

interface DashboardListProps {
  addDangerToast: (msg: string) => void;
  addSuccessToast: (msg: string) => void;
  user: {
    userId: string | number;
    firstName: string;
    lastName: string;
  };
}

export interface Dashboard {
  description?: string;
  changed_by_name: string;
  changed_on_delta_humanized: string;
  changed_by: string;
  dashboard_title: string;
  id: number;
  published: boolean;
  url: string;
  thumbnail_url: string;
  owners: Owner[];
  tags: TagType[];
  created_by: object;
}

const Actions = styled.div`
  color: ${({ theme }) => theme.colorIcon};
`;

const Directory = styled.div`
  padding: 16px 24px 24px;
  background: ${({ theme }) => theme.colorBgLayout};
  .ant-tabs-nav {
    margin-bottom: 14px;
  }
  .dashboard-list-view {
    margin: 0 !important;
  }
  .dashboard-list-view > .header > div:first-child {
    order: 2;
    margin-left: auto;
    margin-top: 0;
    padding: 3px;
    background: ${({ theme }) => theme.colorFillTertiary};
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .dashboard-list-view > .header > div:first-child .toggle-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 28px;
    margin-right: 0;
    padding: 0;
    border-radius: 6px;
    color: ${({ theme }) => theme.colorTextSecondary};
    transition:
      background-color ${({ theme }) => theme.motionDurationFast},
      color ${({ theme }) => theme.motionDurationFast};
  }
  .dashboard-list-view > .header > div:first-child .toggle-button.active {
    background: ${({ theme }) => theme.colorBgContainer};
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  }
  .dashboard-list-view > .header > div:first-child .toggle-button.active svg {
    color: ${({ theme }) => theme.colorPrimary};
  }
  .dashboard-list-view > .header {
    align-items: center;
    gap: 12px;
    margin-bottom: 4px;
    padding-bottom: 10px;
  }
  .dashboard-list-view .header .controls {
    flex: 1;
    gap: 10px;
    align-items: center;
  }
  .dashboard-list-view .header [data-test='search-filter-container'] {
    width: min(360px, 56vw);
  }
  .dashboard-list-view
    .header
    [data-test='search-filter-container']
    > div:first-child {
    display: none;
  }
  .dashboard-list-view
    .header
    [data-test='search-filter-container']
    .ant-input-affix-wrapper {
    border-radius: 8px;
  }
  .dashboard-list-view .card-collection {
    grid-template-columns: repeat(auto-fill, minmax(256px, 1fr)) !important;
    grid-gap: 12px !important;
    margin-top: 0 !important;
    padding: 4px 0 12px !important;
  }
  .directory-section {
    margin: 16px 0 10px;
    font-size: 13px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorText};
  }
  .directory-name {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .directory-name a {
    color: ${({ theme }) => theme.colorText};
    font-weight: 500;
    font-size: 13.5px;
    overflow-wrap: anywhere;
    white-space: normal;
    line-height: 1.45;
  }
  .directory-name a:hover {
    color: ${({ theme }) => theme.colorPrimary};
  }
  .directory-domain {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 5px;
    font-size: 11px;
    font-weight: 500;
    line-height: 17px;
    color: ${({ theme }) => theme.colorTextTertiary};
    background: ${({ theme }) => theme.colorFillTertiary};
    white-space: nowrap;
    flex-shrink: 0;
  }
  .directory-modified {
    font-size: 12px;
    color: ${({ theme }) => theme.colorTextSecondary};
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .directory-empty-cell {
    color: ${({ theme }) => theme.colorTextQuaternary};
    font-size: 12px;
  }
  .dashboard-list-view .actions {
    opacity: 1;
    min-width: 0;
  }
  .dashboard-list-view table {
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 10px;
    overflow: hidden;
  }
  .dashboard-list-view th {
    background: ${({ theme }) => theme.colorFillQuaternary} !important;
    color: ${({ theme }) => theme.colorTextSecondary};
    font-size: 12px;
    font-weight: 600;
    padding-top: 9px;
    padding-bottom: 9px;
  }
  .dashboard-list-view td {
    padding-top: 9px;
    padding-bottom: 9px;
    background: ${({ theme }) => theme.colorBgContainer} !important;
    border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    vertical-align: middle;
  }
  .dashboard-list-view tbody tr:last-child td {
    border-bottom: none;
  }
  .dashboard-list-view tr:hover td {
    background: ${({ theme }) => theme.colorFillAlter} !important;
  }
  .dashboard-list-view td .ant-avatar {
    width: 22px;
    height: 22px;
    line-height: 20px;
    font-size: 10px !important;
    border: 1.5px solid ${({ theme }) => theme.colorBgContainer} !important;
  }
  .dashboard-list-view td .ant-avatar .ant-avatar-string {
    line-height: 20px;
    font-size: 10px;
    letter-spacing: -0.5px;
  }
  &[data-scope='pinned'] .dashboard-list-view > .body {
    display: none;
  }
  &[data-scope='pinned'] .toggle-button {
    display: none;
  }
  @media (max-width: 600px) {
    padding: 14px 16px;
    .dashboard-list-view > .header {
      flex-wrap: wrap;
    }
    .dashboard-list-view .header .controls {
      flex-basis: 100%;
      min-width: 0;
    }
    .dashboard-list-view .header [data-test='search-filter-container'] {
      flex: 1;
      width: calc(100% - 96px);
      min-width: 120px;
    }
  }
`;

const DASHBOARD_COLUMNS_TO_FETCH = [
  'id',
  'dashboard_title',
  'published',
  'url',
  'slug',
  'changed_by',
  'changed_by.id',
  'changed_by.first_name',
  'changed_by.last_name',
  'changed_on_delta_humanized',
  'owners',
  'owners.id',
  'owners.first_name',
  'owners.last_name',
  'tags.id',
  'tags.name',
  'tags.type',
  'status',
  'certified_by',
  'certification_details',
  'changed_on',
];

function DashboardList(props: DashboardListProps) {
  const { addDangerToast, addSuccessToast, user } = props;
  const { roles } = useSelector<any, UserWithPermissionsAndRoles>(
    state => state.user,
  );
  const canReadTag = findPermission('can_read', 'Tag', roles);
  const [scope, setScope] = useState('all');
  const [directoryFilters, setDirectoryFilters] = useState<
    ListViewFilterValue[]
  >([]);
  const personalPins = useDashboardPins(
    user?.userId,
    addDangerToast,
    directoryFilters,
  );
  const {
    togglePin,
    loading: pinsLoading,
    saving: pinsSaving,
    failed: pinsFailed,
  } = personalPins;
  const pinnedIds = useMemo(
    () => new Set(personalPins.pins.map(pin => pin.id)),
    [personalPins.pins],
  );
  const pinDisabled = pinsLoading || pinsSaving || pinsFailed;

  const baseFilters = useMemo<ListViewFilterValue[]>(() => {
    if (scope === 'favorite')
      return [
        { id: 'id', operator: FilterOperator.DashboardIsFav, value: true },
      ];
    if (scope === 'pinned')
      return [
        {
          id: 'id',
          operator: 'in',
          value: personalPins.pins.length
            ? personalPins.pins.map(pin => pin.id)
            : [-1],
        },
      ];
    if (scope === 'all' && personalPins.pins.length)
      return [
        {
          id: 'id',
          operator: 'not_in',
          value: personalPins.pins.map(pin => pin.id),
        },
      ];
    return EMPTY_DIRECTORY_FILTERS;
  }, [scope, personalPins.pins]);

  const {
    state: {
      loading,
      resourceCount: dashboardCount,
      resourceCollection: dashboards,
      bulkSelectEnabled,
    },
    setResourceCollection: setDashboards,
    hasPerm,
    fetchData,
    toggleBulkSelect,
    refreshData,
  } = useListViewResource<Dashboard>(
    'dashboard',
    t('dashboard'),
    addDangerToast,
    undefined,
    undefined,
    baseFilters,
    undefined,
    DASHBOARD_COLUMNS_TO_FETCH,
  );
  const fetchDirectoryData = useCallback(
    (config: ListViewFetchDataConfig) => {
      setDirectoryFilters(current =>
        isEqual(current, config.filters) ? current : config.filters,
      );
      return fetchData(config);
    },
    [fetchData],
  );
  const dashboardIds = useMemo(() => dashboards.map(d => d.id), [dashboards]);
  const [saveFavoriteStatus, favoriteStatus] = useFavoriteStatus(
    'dashboard',
    dashboardIds,
    addDangerToast,
  );

  const [dashboardToEdit, setDashboardToEdit] = useState<Dashboard | null>(
    null,
  );
  const [dashboardToDelete, setDashboardToDelete] =
    useState<CRUDDashboard | null>(null);

  const [importingDashboard, showImportModal] = useState<boolean>(false);
  const [passwordFields, setPasswordFields] = useState<string[]>([]);
  const [preparingExport, setPreparingExport] = useState<boolean>(false);
  const [sshTunnelPasswordFields, setSSHTunnelPasswordFields] = useState<
    string[]
  >([]);
  const [sshTunnelPrivateKeyFields, setSSHTunnelPrivateKeyFields] = useState<
    string[]
  >([]);
  const [
    sshTunnelPrivateKeyPasswordFields,
    setSSHTunnelPrivateKeyPasswordFields,
  ] = useState<string[]>([]);

  const openDashboardImportModal = () => {
    showImportModal(true);
  };

  const closeDashboardImportModal = () => {
    showImportModal(false);
  };

  const handleDashboardImport = () => {
    showImportModal(false);
    refreshData();
    addSuccessToast(t('Dashboard imported'));
  };

  // TODO: Fix usage of localStorage keying on the user id
  const userKey = dangerouslyGetItemDoNotUse(user?.userId?.toString(), null);

  const canCreate = hasPerm('can_write');
  const canEdit = hasPerm('can_write');
  const canDelete = hasPerm('can_write');
  const canExport = hasPerm('can_export');

  const initialSort = [{ id: 'changed_on_delta_humanized', desc: true }];

  const openDashboardEditModal = useCallback((dashboard: Dashboard) => {
    setDashboardToEdit(dashboard);
  }, []);

  function handleDashboardEdit(edits: Dashboard) {
    return SupersetClient.get({
      endpoint: `/api/v1/dashboard/${edits.id}`,
    }).then(
      ({ json = {} }) => {
        setDashboards(
          dashboards.map(dashboard => {
            if (dashboard.id === json?.result?.id) {
              const {
                changed_by_name: changedByName,
                changed_by: changedBy,
                dashboard_title: dashboardTitle = '',
                slug = '',
                json_metadata: jsonMetadata = '',
                changed_on_delta_humanized: changedOnDeltaHumanized,
                url = '',
                certified_by: certifiedBy = '',
                certification_details: certificationDetails = '',
                owners,
                tags,
              } = json.result;
              return {
                ...dashboard,
                changed_by_name: changedByName,
                changed_by: changedBy,
                dashboard_title: dashboardTitle,
                slug,
                json_metadata: jsonMetadata,
                changed_on_delta_humanized: changedOnDeltaHumanized,
                url,
                certified_by: certifiedBy,
                certification_details: certificationDetails,
                owners,
                tags,
              };
            }
            return dashboard;
          }),
        );
        if (pinnedIds.has(edits.id)) {
          personalPins.retry();
        }
      },
      createErrorHandler(errMsg =>
        addDangerToast(
          t('An error occurred while fetching dashboards: %s', errMsg),
        ),
      ),
    );
  }

  const handleBulkDashboardExport = useCallback(
    async (dashboardsToExport: Dashboard[]) => {
      const ids = dashboardsToExport.map(({ id }) => id);
      setPreparingExport(true);
      try {
        await handleResourceExport('dashboard', ids, () => {
          setPreparingExport(false);
        });
      } catch (error) {
        setPreparingExport(false);
        addDangerToast(
          t('There was an issue exporting the selected dashboards'),
        );
      }
    },
    [addDangerToast],
  );

  function handleBulkDashboardDelete(dashboardsToDelete: Dashboard[]) {
    return SupersetClient.delete({
      endpoint: `/api/v1/dashboard/?q=${rison.encode(
        dashboardsToDelete.map(({ id }) => id),
      )}`,
    }).then(
      ({ json = {} }) => {
        refreshData();
        addSuccessToast(json.message);
      },
      createErrorHandler(errMsg =>
        addDangerToast(
          t('There was an issue deleting the selected dashboards: ', errMsg),
        ),
      ),
    );
  }

  const columns = useMemo(
    () => [
      {
        Cell: ({ row: { original } }: any) =>
          user?.userId && (
            <Flex align="center" gap={4}>
              <Button
                buttonStyle="link"
                buttonSize="small"
                aria-label={
                  pinnedIds.has(original.id)
                    ? t('Unpin %s', original.dashboard_title)
                    : t('Pin %s', original.dashboard_title)
                }
                aria-pressed={pinnedIds.has(original.id)}
                disabled={pinDisabled || bulkSelectEnabled}
                onClick={() => togglePin(original)}
              >
                {pinnedIds.has(original.id) ? (
                  <Icons.PushpinFilled />
                ) : (
                  <Icons.PushpinOutlined />
                )}
              </Button>
              <FaveStar
                itemId={original.id}
                saveFaveStar={saveFavoriteStatus}
                isStarred={favoriteStatus[original.id]}
              />
            </Flex>
          ),
        Header: '',
        id: 'id',
        disableSortBy: true,
        size: 'sm',
        hidden: !user?.userId,
      },
      {
        Cell: ({
          row: {
            original: {
              id,
              url,
              dashboard_title: dashboardTitle,
              certified_by: certifiedBy,
              certification_details: certificationDetails,
            },
          },
        }: any) => {
          const { domain, displayTitle, caliber } =
            parseDashboardTitle(dashboardTitle);
          const visual = getDashboardVisual(dashboardTitle, caliber);
          return (
            <div className="directory-name">
              <SymbolTile $tone={visual.tone} $size="sm" aria-hidden="true">
                {visual.icon}
              </SymbolTile>
              <DashboardEntry
                dashboard={{ id, url, dashboard_title: dashboardTitle }}
              >
                {certifiedBy && (
                  <CertifiedBadge
                    certifiedBy={certifiedBy}
                    details={certificationDetails}
                  />
                )}
                {displayTitle}
              </DashboardEntry>
              {domain && <span className="directory-domain">{domain}</span>}
            </div>
          );
        },
        Header: t('Name'),
        accessor: 'dashboard_title',
        id: 'dashboard_title',
      },
      {
        Cell: ({
          row: {
            original: { published, status },
          },
        }: any) => (
          <StatusIndicator
            published={Boolean(published) || status === DashboardStatus.PUBLISHED}
          />
        ),
        Header: t('Status'),
        accessor: 'published',
        size: 'sm',
        id: 'published',
        className: 'no-ellipsis',
      },
      {
        Cell: ({
          row: {
            original: { tags = [] },
          },
        }: {
          row: {
            original: {
              tags: TagType[];
            };
          };
        }) => (
          // Only show custom type tags
          <TagsList
            tags={tags.filter(
              (tag: TagType) =>
                tag.type === 'TagTypes.custom' ||
                tag.type === TagTypeEnum.Custom,
            )}
            maxTags={3}
          />
        ),
        Header: t('Tags'),
        accessor: 'tags',
        disableSortBy: true,
        hidden: !isFeatureEnabled(FeatureFlag.TaggingSystem),
        id: 'tags',
      },
      {
        Cell: ({
          row: {
            original: { owners = [] },
          },
        }: any) => <FacePile users={owners} maxCount={3} />,
        Header: t('Owners'),
        accessor: 'owners',
        size: 'lg',
        disableSortBy: true,
        id: 'owners',
      },
      {
        Cell: ({
          row: {
            original: {
              changed_on_delta_humanized: changedOn,
              changed_by: changedBy,
            },
          },
        }: any) => (
          <span className="directory-modified">
            <ModifiedInfo date={changedOn} user={changedBy} />
          </span>
        ),
        Header: t('Last modified'),
        accessor: 'changed_on_delta_humanized',
        size: 'lg',
        id: 'changed_on_delta_humanized',
      },
      {
        Cell: ({ row: { original } }: any) => {
          const handleDelete = () =>
            handleDashboardDelete(
              original,
              refreshData,
              addSuccessToast,
              addDangerToast,
            );
          const handleEdit = () => openDashboardEditModal(original);
          const handleExport = () => handleBulkDashboardExport([original]);

          return (
            <ConfirmStatusChange
              title={t('Please confirm')}
              description={
                <>
                  {t('Are you sure you want to delete')}{' '}
                  <b>{original.dashboard_title}</b>?
                </>
              }
              onConfirm={handleDelete}
            >
              {confirmDelete => {
                const items: MenuItem[] = [];
                if (canEdit)
                  items.push({
                    key: 'edit',
                    label: (
                      <>
                        <Icons.EditOutlined data-test="edit-alt" /> {t('Edit')}
                      </>
                    ),
                    onClick: handleEdit,
                  });
                if (canExport)
                  items.push({
                    key: 'export',
                    label: (
                      <>
                        <Icons.UploadOutlined /> {t('Export')}
                      </>
                    ),
                    onClick: handleExport,
                  });
                if (canDelete)
                  items.push({
                    key: 'delete',
                    label: (
                      <>
                        <Icons.DeleteOutlined data-test="dashboard-list-trash-icon" />{' '}
                        {t('Delete')}
                      </>
                    ),
                    onClick: confirmDelete,
                    danger: true,
                  });
                return (
                  <Actions className="actions">
                    <Dropdown menu={{ items }} trigger={['click']}>
                      <Button
                        buttonStyle="link"
                        buttonSize="xsmall"
                        data-test="dashboard-row-menu"
                        aria-label={t(
                          'Actions for %s',
                          original.dashboard_title,
                        )}
                      >
                        <Icons.MoreOutlined />
                      </Button>
                    </Dropdown>
                  </Actions>
                );
              }}
            </ConfirmStatusChange>
          );
        },
        Header: t('Actions'),
        id: 'actions',
        size: 'sm',
        hidden: !canEdit && !canDelete && !canExport,
        disableSortBy: true,
      },
      {
        accessor: QueryObjectColumns.ChangedBy,
        hidden: true,
        id: QueryObjectColumns.ChangedBy,
      },
    ],
    [
      user?.userId,
      canEdit,
      canDelete,
      canExport,
      saveFavoriteStatus,
      favoriteStatus,
      refreshData,
      addSuccessToast,
      addDangerToast,
      handleBulkDashboardExport,
      openDashboardEditModal,
      pinnedIds,
      pinDisabled,
      togglePin,
      bulkSelectEnabled,
    ],
  );

  const directoryColumns = useMemo(() => {
    const byId = new Map(columns.map(column => [column.id, column]));
    const contextColumn = {
      id: 'directory_context',
      size: 'md',
      Header: t('Dashboard context'),
      disableSortBy: true,
      Cell: ({ row: { original } }: { row: { original: Dashboard } }) => {
        const { caliber } = parseDashboardTitle(original.dashboard_title);
        if (!caliber) {
          return <span className="directory-empty-cell">—</span>;
        }
        return <CaliberPill $tone={getCaliberTone(caliber)}>{caliber}</CaliberPill>;
      },
    };
    const orderedIds = [
      'dashboard_title',
      'published',
      'tags',
      'owners',
      'changed_on_delta_humanized',
      'id',
      'actions',
      QueryObjectColumns.ChangedBy,
    ];
    const [nameCol, ...tailCols] = orderedIds
      .map(id => byId.get(id))
      .filter((col): col is NonNullable<typeof col> => Boolean(col));
    return [nameCol, contextColumn, ...tailCols];
  }, [columns]);

  const favoritesFilter: ListViewFilter = useMemo(
    () => ({
      Header: t('Favorite'),
      key: 'favorite',
      id: 'id',
      urlDisplay: 'favorite',
      input: 'select',
      operator: FilterOperator.DashboardIsFav,
      unfilteredLabel: t('Any'),
      selects: [
        { label: t('Yes'), value: true },
        { label: t('No'), value: false },
      ],
    }),
    [],
  );

  const filters: ListViewFilters = useMemo(() => {
    const filtersList = [
      {
        Header: t('Name'),
        key: 'search',
        id: 'dashboard_title',
        input: 'search',
        operator: FilterOperator.TitleOrSlug,
      },
      {
        Header: t('Status'),
        key: 'published',
        id: 'published',
        input: 'select',
        operator: FilterOperator.Equals,
        unfilteredLabel: t('Any'),
        selects: [
          { label: t('Published'), value: true },
          { label: t('Draft'), value: false },
        ],
      },
      ...(isFeatureEnabled(FeatureFlag.TaggingSystem) && canReadTag
        ? [
            {
              Header: t('Tag'),
              key: 'tags',
              id: 'tags',
              input: 'select',
              operator: FilterOperator.DashboardTagById,
              unfilteredLabel: t('All'),
              fetchSelects: loadTags,
            },
          ]
        : []),
      {
        Header: t('Owner'),
        key: 'owner',
        id: 'owners',
        input: 'select',
        operator: FilterOperator.RelationManyMany,
        unfilteredLabel: t('All'),
        fetchSelects: createFetchOwners(
          'dashboard',
          createErrorHandler(errMsg =>
            addDangerToast(
              t(
                'An error occurred while fetching dashboard owner values: %s',
                errMsg,
              ),
            ),
          ),
          user,
        ),
        optionFilterProps: OWNER_OPTION_FILTER_PROPS,
        paginate: true,
        dropdownStyle: { minWidth: WIDER_DROPDOWN_WIDTH },
      },
      ...(user?.userId ? [favoritesFilter] : []),
      {
        Header: t('Certified'),
        key: 'certified',
        id: 'id',
        urlDisplay: 'certified',
        input: 'select',
        operator: FilterOperator.DashboardIsCertified,
        unfilteredLabel: t('Any'),
        selects: [
          { label: t('Yes'), value: true },
          { label: t('No'), value: false },
        ],
      },
      {
        Header: t('Modified by'),
        key: 'changed_by',
        id: 'changed_by',
        input: 'select',
        operator: FilterOperator.RelationOneMany,
        unfilteredLabel: t('All'),
        fetchSelects: createFetchRelated(
          'dashboard',
          'changed_by',
          createErrorHandler(errMsg =>
            t(
              'An error occurred while fetching dataset datasource values: %s',
              errMsg,
            ),
          ),
          user,
        ),
        paginate: true,
        dropdownStyle: { minWidth: WIDER_DROPDOWN_WIDTH },
      },
    ] as ListViewFilters;
    return filtersList;
  }, [addDangerToast, canReadTag, favoritesFilter, user]);

  const sortTypes = [
    {
      desc: false,
      id: 'dashboard_title',
      label: t('Alphabetical'),
      value: 'alphabetical',
    },
    {
      desc: true,
      id: 'changed_on_delta_humanized',
      label: t('Recently modified'),
      value: 'recently_modified',
    },
    {
      desc: false,
      id: 'changed_on_delta_humanized',
      label: t('Least recently modified'),
      value: 'least_recently_modified',
    },
  ];

  const renderCard = useCallback(
    (dashboard: Dashboard) => (
      <DashboardCard
        dashboard={dashboard}
        hasPerm={hasPerm}
        bulkSelectEnabled={bulkSelectEnabled}
        showThumbnails={
          userKey
            ? userKey.thumbnails
            : isFeatureEnabled(FeatureFlag.Thumbnails)
        }
        userId={user?.userId}
        loading={loading}
        openDashboardEditModal={openDashboardEditModal}
        saveFavoriteStatus={saveFavoriteStatus}
        favoriteStatus={favoriteStatus[dashboard.id]}
        pinned={pinnedIds.has(dashboard.id)}
        onTogglePin={user?.userId ? togglePin : undefined}
        pinDisabled={pinDisabled}
        handleBulkDashboardExport={handleBulkDashboardExport}
        onDelete={dashboard => setDashboardToDelete(dashboard)}
      />
    ),
    [
      bulkSelectEnabled,
      favoriteStatus,
      hasPerm,
      loading,
      user?.userId,
      saveFavoriteStatus,
      userKey,
      handleBulkDashboardExport,
      openDashboardEditModal,
      pinnedIds,
      pinDisabled,
      togglePin,
    ],
  );

  const subMenuButtons: SubMenuProps['buttons'] = [];

  if (canCreate) {
    subMenuButtons.push({
      name: (
        <Tooltip
          id="import-tooltip"
          title={t('Import dashboards')}
          placement="bottomRight"
        >
          <Icons.DownloadOutlined iconSize="l" data-test="import-button" />
        </Tooltip>
      ),
      buttonStyle: 'link',
      onClick: openDashboardImportModal,
    });
  }

  if (canDelete || canExport) {
    subMenuButtons.push({
      name: t('Bulk select'),
      buttonStyle: 'secondary',
      'data-test': 'bulk-select',
      onClick: () => {
        setScope(bulkSelectEnabled ? 'all' : 'manage');
        toggleBulkSelect();
      },
    });
  }

  if (canCreate) {
    subMenuButtons.push({
      icon: <Icons.PlusOutlined iconSize="m" />,
      name: t('Dashboard'),
      buttonStyle: 'primary',
      'data-test': 'create-dashboard',
      onClick: () => {
        navigateTo('/dashboard/new', { assign: true });
      },
    });
  }
  return (
    <>
      <SubMenu name={t('Dashboards')} buttons={subMenuButtons} />
      <Directory data-scope={scope}>
        {user?.userId && (
          <Tabs
            activeKey={scope === 'manage' ? 'all' : scope}
            onChange={setScope}
            items={[
              {
                key: 'all',
                label: t('All dashboards'),
                disabled: bulkSelectEnabled,
              },
              {
                key: 'pinned',
                label: (
                  <>
                    {t('My pinned dashboards')} {personalPins.pins.length}
                  </>
                ),
                disabled: bulkSelectEnabled,
              },
              {
                key: 'favorite',
                label: t('Favorite dashboards'),
                disabled: bulkSelectEnabled,
              },
            ]}
          />
        )}
        <ConfirmStatusChange
          title={t('Please confirm')}
          description={t(
            'Are you sure you want to delete the selected dashboards?',
          )}
          onConfirm={handleBulkDashboardDelete}
        >
          {confirmDelete => {
            const enableBulkTag = isFeatureEnabled(FeatureFlag.TaggingSystem);
            const bulkActions: ListViewProps['bulkActions'] = [];
            if (canDelete) {
              bulkActions.push({
                key: 'delete',
                name: t('Delete'),
                type: 'danger',
                onSelect: confirmDelete,
              });
            }
            if (canExport) {
              bulkActions.push({
                key: 'export',
                name: t('Export'),
                type: 'primary',
                onSelect: handleBulkDashboardExport,
              });
            }
            return (
              <>
                {dashboardToEdit && (
                  <PropertiesModal
                    dashboardId={dashboardToEdit.id}
                    show
                    onHide={() => setDashboardToEdit(null)}
                    onSubmit={handleDashboardEdit}
                  />
                )}
                {dashboardToDelete && (
                  <DeleteModal
                    description={
                      <>
                        {t('Are you sure you want to delete')}{' '}
                        <b>{dashboardToDelete.dashboard_title}</b>?
                      </>
                    }
                    onConfirm={() => {
                      const deletedId = dashboardToDelete.id;
                      handleDashboardDelete(
                        dashboardToDelete,
                        () => {
                          refreshData();
                          if (pinnedIds.has(deletedId)) {
                            personalPins.retry();
                          }
                        },
                        addSuccessToast,
                        addDangerToast,
                        undefined,
                        user?.userId,
                      );
                      setDashboardToDelete(null);
                    }}
                    onHide={() => setDashboardToDelete(null)}
                    open={!!dashboardToDelete}
                    title={t('Please confirm')}
                  />
                )}
                <ListView<Dashboard>
                  bulkActions={bulkActions}
                  bulkSelectEnabled={bulkSelectEnabled}
                  cardSortSelectOptions={sortTypes}
                  className="dashboard-list-view"
                  columns={directoryColumns}
                  count={dashboardCount}
                  data={dashboards}
                  disableBulkSelect={() => {
                    setScope('all');
                    toggleBulkSelect();
                  }}
                  fetchData={fetchDirectoryData}
                  refreshData={refreshData}
                  filters={filters}
                  compactFilters
                  initialSort={initialSort}
                  loading={loading}
                  pageSize={PAGE_SIZE}
                  addSuccessToast={addSuccessToast}
                  addDangerToast={addDangerToast}
                  showThumbnails={
                    userKey
                      ? userKey.thumbnails
                      : isFeatureEnabled(FeatureFlag.Thumbnails)
                  }
                  renderCard={renderCard}
                  defaultViewMode={
                    isFeatureEnabled(FeatureFlag.ListviewsDefaultCardView)
                      ? 'card'
                      : 'table'
                  }
                  enableBulkTag={enableBulkTag}
                  bulkTagResourceName="dashboard"
                >
                  {user?.userId &&
                    !bulkSelectEnabled &&
                    scope !== 'favorite' && (
                      <div style={{ margin: '10px 0 16px' }}>
                        {(scope === 'pinned' ||
                          directoryFilters.length === 0 ||
                          personalPins.loading ||
                          personalPins.failed ||
                          personalPins.visiblePins.length > 0) && (
                          <DashboardPins
                            {...personalPins}
                            collapseOverflow={scope === 'all'}
                            renderActions={
                              canEdit || canExport || canDelete
                                ? pin => {
                                    const pinDashboard = pin as Dashboard;
                                    const items: MenuItem[] = [];
                                    if (canEdit) {
                                      items.push({
                                        key: 'edit',
                                        label: (
                                          <>
                                            <Icons.EditOutlined data-test="edit-alt" />{' '}
                                            {t('Edit')}
                                          </>
                                        ),
                                        onClick: () =>
                                          openDashboardEditModal(pinDashboard),
                                      });
                                    }
                                    if (canExport) {
                                      items.push({
                                        key: 'export',
                                        label: (
                                          <>
                                            <Icons.UploadOutlined />{' '}
                                            {t('Export')}
                                          </>
                                        ),
                                        onClick: () =>
                                          handleBulkDashboardExport([
                                            pinDashboard,
                                          ]),
                                      });
                                    }
                                    if (canDelete) {
                                      items.push({
                                        key: 'delete',
                                        label: (
                                          <>
                                            <Icons.DeleteOutlined data-test="dashboard-list-trash-icon" />{' '}
                                            {t('Delete')}
                                          </>
                                        ),
                                        onClick: () =>
                                          setDashboardToDelete(pinDashboard),
                                        danger: true,
                                      });
                                    }
                                    return (
                                      <Dropdown
                                        menu={{ items }}
                                        trigger={['click']}
                                      >
                                        <Button
                                          className="pin-action-btn"
                                          buttonStyle="link"
                                          buttonSize="xsmall"
                                          data-test="pinned-dashboard-menu"
                                          aria-label={t(
                                            'Actions for %s',
                                            pin.dashboard_title,
                                          )}
                                        >
                                          <Icons.MoreOutlined />
                                        </Button>
                                      </Dropdown>
                                    );
                                  }
                                : undefined
                            }
                          />
                        )}
                      </div>
                    )}
                  {scope !== 'pinned' && (
                    <div className="directory-section">
                      {scope === 'favorite'
                        ? t('Favorite dashboards')
                        : scope === 'all' && personalPins.pins.length
                          ? t('Other dashboards')
                          : t('All dashboards')}
                    </div>
                  )}
                </ListView>
              </>
            );
          }}
        </ConfirmStatusChange>
      </Directory>

      <ImportModelsModal
        resourceName="dashboard"
        resourceLabel={t('dashboard')}
        passwordsNeededMessage={PASSWORDS_NEEDED_MESSAGE}
        confirmOverwriteMessage={CONFIRM_OVERWRITE_MESSAGE}
        addDangerToast={addDangerToast}
        addSuccessToast={addSuccessToast}
        onModelImport={handleDashboardImport}
        show={importingDashboard}
        onHide={closeDashboardImportModal}
        passwordFields={passwordFields}
        setPasswordFields={setPasswordFields}
        sshTunnelPasswordFields={sshTunnelPasswordFields}
        setSSHTunnelPasswordFields={setSSHTunnelPasswordFields}
        sshTunnelPrivateKeyFields={sshTunnelPrivateKeyFields}
        setSSHTunnelPrivateKeyFields={setSSHTunnelPrivateKeyFields}
        sshTunnelPrivateKeyPasswordFields={sshTunnelPrivateKeyPasswordFields}
        setSSHTunnelPrivateKeyPasswordFields={
          setSSHTunnelPrivateKeyPasswordFields
        }
      />

      {preparingExport && <Loading />}
    </>
  );
}

export default withToasts(DashboardList);
