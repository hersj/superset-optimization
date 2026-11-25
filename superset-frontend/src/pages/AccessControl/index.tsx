import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Select as AntdSelect, Table as AntdTable } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { css, styled, useTheme } from '@apache-superset/core/theme';
import {
  Button,
  Card,
  EmptyState,
  Flex,
  Icons,
  Input,
  Loading,
  Popconfirm,
  Space,
  Tag,
  Typography,
} from '@superset-ui/core/components';
import SubMenu, { type SubMenuProps } from 'src/features/home/SubMenu';
import { useToasts } from 'src/components/MessageToasts/withToasts';
import type {
  AccessControlTab,
  AccessOverview,
  AccessRlsRule,
  AccessRole,
  AccessUser,
} from './types';
import {
  deleteAccessRole,
  deleteRlsRule,
  extractApiError,
  fetchAccessOverview,
  updateAccessUser,
} from './api';
import { getUserDisplayName } from './utils';
import { EditUserDrawer, QuickCreateUserDrawer } from './UserDrawers';
import { CreateRoleDrawer, EditRoleDrawer } from './RoleDrawers';
import { RlsDrawer, type RlsDrawerState } from './RlsDrawer';
import { DiagnosticsTab } from './DiagnosticsTab';

const PageBody = styled.div`
  ${({ theme }) => css`
    padding: ${theme.sizeUnit * 4}px ${theme.sizeUnit * 6}px;
    max-width: 1520px;
    margin: 0 auto;
  `}
`;

const KpiGrid = styled.div`
  ${({ theme }) => css`
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: ${theme.sizeUnit * 3}px;
    margin-bottom: ${theme.sizeUnit * 4}px;
    @media (max-width: 960px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  `}
`;

export default function AccessControlPage() {
  const theme = useTheme();
  const { addSuccessToast, addDangerToast } = useToasts();

  const [activeTab, setActiveTab] = useState<AccessControlTab>('users');
  const [overview, setOverview] = useState<AccessOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<number | 'all'>('all');
  const [userStatusFilter, setUserStatusFilter] = useState<
    'all' | 'active' | 'inactive'
  >('all');
  const [roleSearch, setRoleSearch] = useState('');
  const [rlsSearch, setRlsSearch] = useState('');
  const [rlsRoleFilter, setRlsRoleFilter] = useState<number | 'all'>('all');
  const [rlsDatasetFilter, setRlsDatasetFilter] = useState<number | 'all'>(
    'all',
  );

  // Drawers
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [createRoleOpen, setCreateRoleOpen] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState<number | null>(null);
  const [rlsDrawer, setRlsDrawer] = useState<RlsDrawerState | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchAccessOverview();
      setOverview(data);
    } catch (err) {
      setLoadError(await extractApiError(err, '加载权限中心数据失败'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const editingUser = useMemo(
    () => overview?.users.find(u => u.id === editingUserId) ?? null,
    [overview, editingUserId],
  );
  const editingRole = useMemo(
    () => overview?.roles.find(r => r.id === editingRoleId) ?? null,
    [overview, editingRoleId],
  );

  const datasetMap = useMemo(
    () => new Map((overview?.datasets || []).map(ds => [ds.id, ds])),
    [overview],
  );
  const roleMap = useMemo(
    () => new Map((overview?.roles || []).map(r => [r.id, r])),
    [overview],
  );

  const filteredUsers = useMemo(() => {
    if (!overview) return [];
    const q = userSearch.trim().toLowerCase();
    return overview.users.filter(u => {
      if (userStatusFilter === 'active' && !u.active) return false;
      if (userStatusFilter === 'inactive' && u.active) return false;
      if (userRoleFilter !== 'all' && !u.role_ids.includes(userRoleFilter)) {
        return false;
      }
      if (!q) return true;
      const roleText = u.roles.map(r => r.name).join(' ').toLowerCase();
      return (
        u.username.toLowerCase().includes(q) ||
        getUserDisplayName(u).toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        roleText.includes(q)
      );
    });
  }, [overview, userSearch, userRoleFilter, userStatusFilter]);

  const filteredRoles = useMemo(() => {
    if (!overview) return [];
    const q = roleSearch.trim().toLowerCase();
    return overview.roles.filter(r => {
      if (!q) return true;
      return r.name.toLowerCase().includes(q);
    });
  }, [overview, roleSearch]);

  const filteredRls = useMemo(() => {
    if (!overview) return [];
    const q = rlsSearch.trim().toLowerCase();
    return overview.rls.filter(rule => {
      if (rlsRoleFilter !== 'all' && !rule.role_ids.includes(rlsRoleFilter)) {
        return false;
      }
      if (
        rlsDatasetFilter !== 'all' &&
        !rule.table_ids.includes(rlsDatasetFilter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        rule.name.toLowerCase().includes(q) ||
        rule.clause.toLowerCase().includes(q) ||
        rule.group_key.toLowerCase().includes(q)
      );
    });
  }, [overview, rlsSearch, rlsRoleFilter, rlsDatasetFilter]);

  const handleToggleActive = async (user: AccessUser) => {
    try {
      await updateAccessUser(user.id, { active: !user.active });
      addSuccessToast(
        `已${user.active ? '停用' : '启用'}账号 ${user.username}`,
      );
      await loadData();
    } catch (err) {
      addDangerToast(await extractApiError(err, '更新账号状态失败'));
    }
  };

  const handleDeleteRole = async (role: AccessRole) => {
    try {
      await deleteAccessRole(role.id, true);
      addSuccessToast(`已删除角色「${role.name}」`);
      await loadData();
    } catch (err) {
      addDangerToast(await extractApiError(err, '删除角色失败'));
    }
  };

  const handleDeleteRls = async (rule: AccessRlsRule) => {
    try {
      await deleteRlsRule(rule.id);
      addSuccessToast(`已删除 RLS 规则「${rule.name}」`);
      await loadData();
    } catch (err) {
      addDangerToast(await extractApiError(err, '删除 RLS 规则失败'));
    }
  };

  const subMenuButtons: SubMenuProps['buttons'] = useMemo(() => {
    const btns: NonNullable<SubMenuProps['buttons']> = [
      {
        name: '刷新',
        buttonStyle: 'secondary',
        icon: <Icons.ReloadOutlined iconSize="m" />,
        onClick: () => {
          loadData();
        },
      },
    ];
    if (activeTab === 'users') {
      btns.push({
        name: '快捷开号',
        buttonStyle: 'primary',
        icon: <Icons.PlusOutlined iconSize="m" />,
        onClick: () => setCreateUserOpen(true),
      });
    } else if (activeTab === 'roles') {
      btns.push({
        name: '新建角色',
        buttonStyle: 'primary',
        icon: <Icons.PlusOutlined iconSize="m" />,
        onClick: () => setCreateRoleOpen(true),
      });
    } else if (activeTab === 'rls') {
      btns.push({
        name: '新建 RLS 规则',
        buttonStyle: 'primary',
        icon: <Icons.PlusOutlined iconSize="m" />,
        onClick: () => setRlsDrawer({ mode: 'create', rule: null }),
      });
    }
    return btns;
  }, [activeTab, loadData]);

  const userColumns: ColumnsType<AccessUser> = [
    {
      title: '用户名',
      dataIndex: 'username',
      key: 'username',
      width: 170,
      render: (_, record) => (
        <Space size={6}>
          <Typography.Text strong>{record.username}</Typography.Text>
          {record.id === overview?.current_user_id && (
            <Tag color="blue">当前</Tag>
          )}
        </Space>
      ),
    },
    {
      title: '姓名',
      key: 'display_name',
      width: 130,
      render: (_, record) => getUserDisplayName(record),
    },
    {
      title: '邮箱',
      dataIndex: 'email',
      key: 'email',
      width: 220,
      ellipsis: true,
    },
    {
      title: '状态',
      dataIndex: 'active',
      key: 'active',
      width: 90,
      render: (val: boolean) =>
        val ? (
          <Tag color="green">已启用</Tag>
        ) : (
          <Tag color="red">已停用</Tag>
        ),
    },
    {
      title: '所属角色',
      key: 'roles',
      render: (_, record) => (
        <Flex wrap="wrap" gap={4}>
          {record.roles.length === 0 ? (
            <Tag>无角色</Tag>
          ) : (
            record.roles.map(r => (
              <Tag
                key={r.id}
                color={
                  r.name === 'Admin'
                    ? 'orange'
                    : r.name === 'Gamma'
                      ? 'blue'
                      : 'default'
                }
              >
                {r.name}
              </Tag>
            ))
          )}
        </Flex>
      ),
    },
    {
      title: '登录次数',
      dataIndex: 'login_count',
      key: 'login_count',
      width: 90,
    },
    {
      title: '操作',
      key: 'actions',
      width: 200,
      render: (_, record) => (
        <Space size={6}>
          <Button
            buttonStyle="link"
            size="small"
            onClick={() => setEditingUserId(record.id)}
          >
            配权 / 透视
          </Button>
          <Popconfirm
            title={
              record.active
                ? `确定停用账号「${record.username}」？`
                : `确定启用账号「${record.username}」？`
            }
            onConfirm={() => handleToggleActive(record)}
          >
            <Button buttonStyle="link" size="small">
              {record.active ? '停用' : '启用'}
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const roleColumns: ColumnsType<AccessRole> = [
    {
      title: '角色名称',
      dataIndex: 'name',
      key: 'name',
      width: 240,
      render: (_, record) => (
        <Space size={6}>
          <Typography.Text strong>{record.name}</Typography.Text>
          {record.is_system && <Tag color="blue">内置</Tag>}
          {record.all_datasource_access && <Tag color="gold">全量数据</Tag>}
        </Space>
      ),
    },
    {
      title: '成员数',
      key: 'users',
      width: 90,
      render: (_, record) => <Tag>{record.user_ids.length} 人</Tag>,
    },
    {
      title: '整库授权',
      key: 'databases',
      width: 100,
      render: (_, record) =>
        record.database_ids.length > 0 ? (
          <Tag color="orange">{record.database_ids.length} 个库</Tag>
        ) : (
          <Typography.Text type="secondary">-</Typography.Text>
        ),
    },
    {
      title: '数据集授权',
      key: 'datasets',
      width: 110,
      render: (_, record) =>
        record.all_datasource_access ? (
          <Tag color="gold">全部</Tag>
        ) : (
          <Tag color="cyan">{record.dataset_ids.length} 张表</Tag>
        ),
    },
    {
      title: '关联 RLS',
      key: 'rls',
      width: 110,
      render: (_, record) =>
        record.rls_ids.length > 0 ? (
          <Tag color="purple">{record.rls_ids.length} 条规则</Tag>
        ) : (
          <Typography.Text type="secondary">0</Typography.Text>
        ),
    },
    {
      title: '功能权限数',
      dataIndex: 'perm_count',
      key: 'perm_count',
      width: 100,
    },
    {
      title: '操作',
      key: 'actions',
      width: 170,
      render: (_, record) => (
        <Space size={6}>
          <Button
            buttonStyle="link"
            size="small"
            onClick={() => setEditingRoleId(record.id)}
          >
            一站式授权
          </Button>
          {!record.is_system && (
            <Popconfirm
              title={
                record.user_ids.length > 0
                  ? `该角色仍有 ${record.user_ids.length} 名成员，确定解除关联并删除？`
                  : `确定删除角色「${record.name}」？`
              }
              onConfirm={() => handleDeleteRole(record)}
            >
              <Button buttonStyle="link" size="small">
                删除
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  const rlsColumns: ColumnsType<AccessRlsRule> = [
    {
      title: '规则名称',
      dataIndex: 'name',
      key: 'name',
      width: 240,
      render: (_, record) => (
        <Space direction="vertical" size={2}>
          <Typography.Text strong>{record.name}</Typography.Text>
          {record.group_key && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              组：{record.group_key}
            </Typography.Text>
          )}
        </Space>
      ),
    },
    {
      title: '模式',
      dataIndex: 'filter_type',
      key: 'filter_type',
      width: 90,
      render: (val: string) => (
        <Tag color={val === 'Base' ? 'purple' : 'blue'}>{val}</Tag>
      ),
    },
    {
      title: '绑定角色',
      key: 'roles',
      width: 210,
      render: (_, record) => (
        <Flex wrap="wrap" gap={4}>
          {record.role_ids.map(rid => (
            <Tag key={rid}>{roleMap.get(rid)?.name || `Role#${rid}`}</Tag>
          ))}
        </Flex>
      ),
    },
    {
      title: '绑定数据集',
      key: 'tables',
      width: 220,
      render: (_, record) => (
        <Flex wrap="wrap" gap={4}>
          {record.table_ids.slice(0, 3).map(tid => {
            const ds = datasetMap.get(tid);
            return (
              <Tag key={tid}>
                {ds ? `${ds.database_name}.${ds.table_name}` : `Table#${tid}`}
              </Tag>
            );
          })}
          {record.table_ids.length > 3 && (
            <Tag>+{record.table_ids.length - 3}</Tag>
          )}
        </Flex>
      ),
    },
    {
      title: 'SQL 过滤条件',
      dataIndex: 'clause',
      key: 'clause',
      render: (val: string) => (
        <Typography.Text
          code
          style={{ fontSize: 12, wordBreak: 'break-all' }}
          ellipsis={{ tooltip: val }}
        >
          {val}
        </Typography.Text>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 170,
      render: (_, record) => (
        <Space size={4}>
          <Button
            buttonStyle="link"
            size="small"
            onClick={() => setRlsDrawer({ mode: 'edit', rule: record })}
          >
            编辑
          </Button>
          <Button
            buttonStyle="link"
            size="small"
            onClick={() => setRlsDrawer({ mode: 'duplicate', rule: record })}
          >
            复制
          </Button>
          <Popconfirm
            title={`确定删除 RLS 规则「${record.name}」？`}
            onConfirm={() => handleDeleteRls(record)}
          >
            <Button buttonStyle="link" size="small">
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const activeUsersCount = useMemo(
    () => (overview?.users || []).filter(u => u.active).length,
    [overview],
  );
  const customRolesCount = useMemo(
    () => (overview?.roles || []).filter(r => !r.is_system).length,
    [overview],
  );

  return (
    <>
      <SubMenu
        name="权限中心"
        activeChild={activeTab}
        tabs={[
          {
            name: 'users',
            label: `用户与开号${overview ? ` (${overview.users.length})` : ''}`,
            onClick: () => setActiveTab('users'),
          },
          {
            name: 'roles',
            label: `角色与授权${overview ? ` (${overview.roles.length})` : ''}`,
            onClick: () => setActiveTab('roles'),
          },
          {
            name: 'rls',
            label: `行级安全 RLS${overview ? ` (${overview.rls.length})` : ''}`,
            onClick: () => setActiveTab('rls'),
          },
          {
            name: 'diagnostics',
            label: '权限诊断',
            onClick: () => setActiveTab('diagnostics'),
          },
        ]}
        buttons={subMenuButtons}
      />

      <PageBody>
        {loadError && (
          <Alert
            type="error"
            showIcon
            message={loadError}
            style={{ marginBottom: 16 }}
          />
        )}

        {loading && !overview ? (
          <div style={{ padding: 64, textAlign: 'center' }}>
            <Loading />
          </div>
        ) : !overview ? (
          <EmptyState description="暂无权限中心数据" />
        ) : (
          <>
            <KpiGrid>
              <Card padded>
                <Typography.Text type="secondary">
                  Superset 账号（启用 / 总数）
                </Typography.Text>
                <Typography.Title level={3} style={{ margin: '6px 0 0' }}>
                  {activeUsersCount} / {overview.users.length}
                </Typography.Title>
              </Card>
              <Card padded>
                <Typography.Text type="secondary">
                  业务角色 / 总角色数
                </Typography.Text>
                <Typography.Title level={3} style={{ margin: '6px 0 0' }}>
                  {customRolesCount} / {overview.roles.length}
                </Typography.Title>
              </Card>
              <Card padded>
                <Typography.Text type="secondary">
                  看板 / 数据集规模
                </Typography.Text>
                <Typography.Title level={3} style={{ margin: '6px 0 0' }}>
                  {overview.dashboards.length} / {overview.datasets.length}
                </Typography.Title>
              </Card>
              <Card padded>
                <Typography.Text type="secondary">
                  行级安全（RLS）规则
                </Typography.Text>
                <Typography.Title level={3} style={{ margin: '6px 0 0' }}>
                  {overview.rls.length}
                </Typography.Title>
              </Card>
            </KpiGrid>

            {activeTab === 'users' && (
              <Card padded>
                <Flex
                  wrap="wrap"
                  gap={10}
                  justify="space-between"
                  align="center"
                  style={{ marginBottom: 14 }}
                >
                  <Flex wrap="wrap" gap={10} style={{ flex: 1 }}>
                    <Input
                      allowClear
                      style={{ maxWidth: 280 }}
                      placeholder="搜索用户名、姓名、邮箱或角色..."
                      value={userSearch}
                      onChange={e => setUserSearch(e.target.value)}
                    />
                    <AntdSelect
                      style={{ width: 210 }}
                      value={userRoleFilter}
                      onChange={val => setUserRoleFilter(val)}
                      showSearch
                      optionFilterProp="label"
                      options={[
                        { value: 'all', label: '全部角色' },
                        ...overview.roles.map(r => ({
                          value: r.id,
                          label: r.name,
                        })),
                      ]}
                    />
                    <AntdSelect
                      style={{ width: 140 }}
                      value={userStatusFilter}
                      onChange={val => setUserStatusFilter(val)}
                      options={[
                        { value: 'all', label: '全部状态' },
                        { value: 'active', label: '已启用' },
                        { value: 'inactive', label: '已停用' },
                      ]}
                    />
                  </Flex>
                  <Typography.Text type="secondary">
                    显示 {filteredUsers.length} / {overview.users.length} 位用户
                  </Typography.Text>
                </Flex>
                <AntdTable
                  rowKey="id"
                  size="small"
                  loading={loading}
                  columns={userColumns}
                  dataSource={filteredUsers}
                  pagination={{
                    pageSize: 20,
                    showSizeChanger: true,
                    pageSizeOptions: ['10', '20', '50', '100'],
                  }}
                />
              </Card>
            )}

            {activeTab === 'roles' && (
              <Card padded>
                <Flex
                  justify="space-between"
                  align="center"
                  wrap="wrap"
                  gap={10}
                  style={{ marginBottom: 14 }}
                >
                  <Input
                    allowClear
                    style={{ maxWidth: 320 }}
                    placeholder="搜索角色名称..."
                    value={roleSearch}
                    onChange={e => setRoleSearch(e.target.value)}
                  />
                  <Typography.Text type="secondary">
                    点击「一站式授权」可同步调整成员、按看板授数据集、整库与 RLS
                  </Typography.Text>
                </Flex>
                <AntdTable
                  rowKey="id"
                  size="small"
                  loading={loading}
                  columns={roleColumns}
                  dataSource={filteredRoles}
                  pagination={{
                    pageSize: 20,
                    showSizeChanger: true,
                  }}
                />
              </Card>
            )}

            {activeTab === 'rls' && (
              <Card padded>
                <Flex
                  wrap="wrap"
                  gap={10}
                  justify="space-between"
                  align="center"
                  style={{ marginBottom: 14 }}
                >
                  <Flex wrap="wrap" gap={10} style={{ flex: 1 }}>
                    <Input
                      allowClear
                      style={{ maxWidth: 280 }}
                      placeholder="搜索规则名称、SQL 条件或组键..."
                      value={rlsSearch}
                      onChange={e => setRlsSearch(e.target.value)}
                    />
                    <AntdSelect
                      style={{ width: 210 }}
                      value={rlsRoleFilter}
                      onChange={val => setRlsRoleFilter(val)}
                      showSearch
                      optionFilterProp="label"
                      options={[
                        { value: 'all', label: '全部绑定角色' },
                        ...overview.roles.map(r => ({
                          value: r.id,
                          label: r.name,
                        })),
                      ]}
                    />
                    <AntdSelect
                      style={{ width: 250 }}
                      value={rlsDatasetFilter}
                      onChange={val => setRlsDatasetFilter(val)}
                      showSearch
                      optionFilterProp="label"
                      options={[
                        { value: 'all', label: '全部绑定数据集' },
                        ...overview.datasets.map(ds => ({
                          value: ds.id,
                          label: `${ds.database_name}.${ds.table_name}`,
                        })),
                      ]}
                    />
                  </Flex>
                  <Typography.Text type="secondary">
                    显示 {filteredRls.length} / {overview.rls.length} 条规则
                  </Typography.Text>
                </Flex>
                <AntdTable
                  rowKey="id"
                  size="small"
                  loading={loading}
                  columns={rlsColumns}
                  dataSource={filteredRls}
                  pagination={{
                    pageSize: 20,
                    showSizeChanger: true,
                    pageSizeOptions: ['10', '20', '50', '100'],
                  }}
                />
              </Card>
            )}

            {activeTab === 'diagnostics' && (
              <DiagnosticsTab overview={overview} />
            )}
          </>
        )}
      </PageBody>

      <QuickCreateUserDrawer
        open={createUserOpen}
        overview={overview}
        onClose={() => setCreateUserOpen(false)}
        onCreated={loadData}
      />

      <EditUserDrawer
        user={editingUser}
        overview={overview}
        onClose={() => setEditingUserId(null)}
        onSaved={loadData}
      />

      <CreateRoleDrawer
        open={createRoleOpen}
        overview={overview}
        onClose={() => setCreateRoleOpen(false)}
        onCreated={loadData}
      />

      <EditRoleDrawer
        role={editingRole}
        overview={overview}
        onClose={() => setEditingRoleId(null)}
        onSaved={loadData}
        onEditRls={rule => setRlsDrawer({ mode: 'edit', rule })}
      />

      <RlsDrawer
        drawerState={rlsDrawer}
        overview={overview}
        onClose={() => setRlsDrawer(null)}
        onSaved={loadData}
      />
    </>
  );
}
