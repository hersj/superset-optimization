import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Select as AntdSelect } from 'antd';
import { css, useTheme } from '@apache-superset/core/theme';
import {
  Button,
  Checkbox,
  Drawer,
  Flex,
  Input,
  Space,
  Tabs,
  Tag,
  Typography,
} from '@superset-ui/core/components';
import { useToasts } from 'src/components/MessageToasts/withToasts';
import type {
  AccessDashboard,
  AccessDataset,
  AccessOverview,
  AccessRlsRule,
  AccessRole,
} from './types';
import { createAccessRole, extractApiError, updateAccessRole } from './api';
import { getUserDisplayName } from './utils';

interface CreateRoleDrawerProps {
  open: boolean;
  overview: AccessOverview | null;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

export function CreateRoleDrawer({
  open,
  overview,
  onClose,
  onCreated,
}: CreateRoleDrawerProps) {
  const { addSuccessToast } = useToasts();
  const [name, setName] = useState('');
  const [cloneId, setCloneId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const defaultGammaId = useMemo(
    () => overview?.roles.find(r => r.name === 'Gamma')?.id ?? null,
    [overview],
  );

  useEffect(() => {
    if (open) {
      setName('');
      setCloneId(defaultGammaId);
      setErrorMsg(null);
    }
  }, [open, defaultGammaId]);

  const handleSubmit = async () => {
    setErrorMsg(null);
    if (!name.trim()) {
      setErrorMsg('请输入角色名称');
      return;
    }
    setSubmitting(true);
    try {
      await createAccessRole({
        name: name.trim(),
        clone_from_role_id: cloneId,
      });
      addSuccessToast(`已创建角色「${name.trim()}」`);
      await onCreated();
      onClose();
    } catch (err) {
      setErrorMsg(await extractApiError(err, '创建角色失败'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      title="新建角色"
      width={460}
      open={open}
      onClose={onClose}
      footer={
        <Flex justify="flex-end" gap={8}>
          <Button buttonStyle="secondary" onClick={onClose}>
            取消
          </Button>
          <Button
            buttonStyle="primary"
            loading={submitting}
            onClick={handleSubmit}
          >
            创建角色
          </Button>
        </Flex>
      }
    >
      <Flex vertical gap={14}>
        {errorMsg && <Alert type="error" showIcon message={errorMsg} />}
        <Alert
          type="info"
          showIcon
          message="建议基于 Gamma 或现有业务角色克隆创建，会自动复制菜单与基础接口权限（不会复制成员）。"
        />
        <div>
          <Typography.Text strong>* 角色名称</Typography.Text>
          <Input
            style={{ marginTop: 6 }}
            placeholder="例如：采购寻源-只读"
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </div>
        <div>
          <Typography.Text strong>权限模板（克隆自）</Typography.Text>
          <AntdSelect
            style={{ width: '100%', marginTop: 6 }}
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="默认 Gamma（基础权限）"
            value={cloneId ?? undefined}
            onChange={val => setCloneId(val ?? null)}
            options={(overview?.roles || []).map(r => ({
              value: r.id,
              label: `${r.name}（${r.perm_count} 项权限，${r.dataset_ids.length} 个数据集）`,
            }))}
          />
        </div>
      </Flex>
    </Drawer>
  );
}

interface EditRoleDrawerProps {
  role: AccessRole | null;
  overview: AccessOverview | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onEditRls: (rule: AccessRlsRule) => void;
}

export function EditRoleDrawer({
  role,
  overview,
  onClose,
  onSaved,
  onEditRls,
}: EditRoleDrawerProps) {
  const theme = useTheme();
  const { addSuccessToast } = useToasts();
  const [name, setName] = useState('');
  const [userIds, setUserIds] = useState<number[]>([]);
  const [databaseIds, setDatabaseIds] = useState<number[]>([]);
  const [datasetIds, setDatasetIds] = useState<number[]>([]);
  const [dashboardIds, setDashboardIds] = useState<number[]>([]);
  const [userFilter, setUserFilter] = useState('');
  const [dashFilter, setDashFilter] = useState('');
  const [dsFilter, setDsFilter] = useState('');
  const [dsDbFilter, setDsDbFilter] = useState<number | 'all'>('all');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const lastRoleIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!role) {
      lastRoleIdRef.current = null;
      return;
    }
    if (lastRoleIdRef.current === role.id) {
      return;
    }
    lastRoleIdRef.current = role.id;
    setName(role.name);
    setUserIds(role.user_ids);
    setDatabaseIds(role.database_ids);
    setDatasetIds(role.dataset_ids);
    setDashboardIds(role.dashboard_ids);
    setUserFilter('');
    setDashFilter('');
    setDsFilter('');
    setDsDbFilter('all');
    setErrorMsg(null);
  }, [role]);

  const userIdSet = useMemo(() => new Set(userIds), [userIds]);
  const datasetIdSet = useMemo(() => new Set(datasetIds), [datasetIds]);
  const databaseIdSet = useMemo(() => new Set(databaseIds), [databaseIds]);
  const dashboardIdSet = useMemo(() => new Set(dashboardIds), [dashboardIds]);

  const toggleUserId = (targetId: number) => {
    setUserIds(prev =>
      prev.includes(targetId)
        ? prev.filter(id => id !== targetId)
        : [...prev, targetId],
    );
  };

  const toggleDatasetId = (targetId: number) => {
    setDatasetIds(prev =>
      prev.includes(targetId)
        ? prev.filter(id => id !== targetId)
        : [...prev, targetId],
    );
  };

  const filteredUsers = useMemo(() => {
    const q = userFilter.trim().toLowerCase();
    return (overview?.users || []).filter(u => {
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        getUserDisplayName(u).toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [overview, userFilter]);

  const filteredDashboards = useMemo(() => {
    const q = dashFilter.trim().toLowerCase();
    return (overview?.dashboards || []).filter(d => {
      if (!q) return true;
      return (
        d.dashboard_title.toLowerCase().includes(q) ||
        d.slug.toLowerCase().includes(q)
      );
    });
  }, [overview, dashFilter]);

  const filteredDatasets = useMemo(() => {
    const q = dsFilter.trim().toLowerCase();
    return (overview?.datasets || []).filter((ds: AccessDataset) => {
      if (dsDbFilter !== 'all' && ds.database_id !== dsDbFilter) return false;
      if (!q) return true;
      return (
        ds.table_name.toLowerCase().includes(q) ||
        ds.database_name.toLowerCase().includes(q) ||
        ds.schema.toLowerCase().includes(q)
      );
    });
  }, [overview, dsFilter, dsDbFilter]);

  const roleRlsList = useMemo(() => {
    if (!role || !overview) return [];
    return overview.rls.filter(f => f.role_ids.includes(role.id));
  }, [role, overview]);

  const grantDashboardAccess = (dash: AccessDashboard) => {
    setDatasetIds(prev => {
      const next = new Set(prev);
      dash.dataset_ids.forEach(id => next.add(id));
      return Array.from(next);
    });
    if (overview?.dashboard_rbac_enabled) {
      setDashboardIds(prev =>
        prev.includes(dash.id) ? prev : [...prev, dash.id],
      );
    }
  };

  const revokeDashboardAccess = (dash: AccessDashboard) => {
    const rbacEnabled = Boolean(overview?.dashboard_rbac_enabled);
    const nextDashboardIds = rbacEnabled
      ? dashboardIds.filter(id => id !== dash.id)
      : dashboardIds;
    if (rbacEnabled) {
      setDashboardIds(nextDashboardIds);
    }
    // 仅撤销不被当前角色其余已绑看板共用的数据集，避免误伤共享底表的看板
    const sharedDatasetIds = new Set<number>();
    if (rbacEnabled && overview) {
      const remainingDashSet = new Set(nextDashboardIds);
      overview.dashboards.forEach(other => {
        if (remainingDashSet.has(other.id)) {
          other.dataset_ids.forEach(dsId => sharedDatasetIds.add(dsId));
        }
      });
    }
    const removeSet = new Set(
      dash.dataset_ids.filter(id => !sharedDatasetIds.has(id)),
    );
    setDatasetIds(prev => prev.filter(id => !removeSet.has(id)));
  };

  const handleSave = async () => {
    if (!role) return;
    setErrorMsg(null);
    if (!name.trim()) {
      setErrorMsg('角色名称不能为空');
      return;
    }
    setSaving(true);
    try {
      const payload: Parameters<typeof updateAccessRole>[1] = {
        user_ids: userIds,
      };
      if (!role.is_system) {
        payload.name = name.trim();
      }
      if (role.name !== 'Admin') {
        payload.database_ids = databaseIds;
        payload.dataset_ids = datasetIds;
      }
      if (overview?.dashboard_rbac_enabled) {
        payload.dashboard_ids = dashboardIds;
      }
      await updateAccessRole(role.id, payload);
      addSuccessToast(`已保存角色「${name.trim()}」的授权配置`);
      await onSaved();
      onClose();
    } catch (err) {
      setErrorMsg(await extractApiError(err, '保存角色授权失败'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      title={role ? `角色授权配置：${role.name}` : '角色授权'}
      width={760}
      open={Boolean(role)}
      onClose={onClose}
      footer={
        <Flex justify="space-between" align="center">
          <Button
            buttonStyle="link"
            onClick={() => {
              window.open('/roles/', '_blank', 'noopener,noreferrer');
            }}
          >
            打开原生底层功能权限 (/roles/)
          </Button>
          <Space>
            <Button buttonStyle="secondary" onClick={onClose}>
              取消
            </Button>
            <Button
              buttonStyle="primary"
              loading={saving}
              onClick={handleSave}
            >
              保存角色授权
            </Button>
          </Space>
        </Flex>
      }
    >
      {role && overview && (
        <Flex vertical gap={12}>
          {errorMsg && <Alert type="error" showIcon message={errorMsg} />}

          <Flex gap={12} align="center">
            <div style={{ flex: 1 }}>
              <Typography.Text type="secondary">角色名称</Typography.Text>
              <Input
                style={{ marginTop: 4 }}
                value={name}
                disabled={role.is_system}
                onChange={e => setName(e.target.value)}
              />
            </div>
            <div style={{ paddingTop: 20 }}>
              <Space>
                {role.is_system && <Tag color="blue">系统内置角色</Tag>}
                <Tag>成员 {userIds.length} 人</Tag>
                {overview.dashboard_rbac_enabled && (
                  <Tag color="blue">看板包 {dashboardIds.length} 个</Tag>
                )}
                <Tag color="cyan">数据集 {datasetIds.length} 个</Tag>
                <Tag color="purple">RLS {roleRlsList.length} 条</Tag>
              </Space>
            </div>
          </Flex>

          <Tabs
            defaultActiveKey="dashboards"
            items={[
              {
                key: 'dashboards',
                label: `按看板一键授权 (${overview.dashboards.length})`,
                children: (
                  <Flex vertical gap={10}>
                    {role.name === 'Admin' && (
                      <Alert
                        type="info"
                        showIcon
                        message="Admin 角色默认拥有全部看板与全量数据权限，无需逐个勾选。"
                      />
                    )}
                    <Input
                      allowClear
                      placeholder="搜索看板标题或 slug..."
                      value={dashFilter}
                      onChange={e => setDashFilter(e.target.value)}
                    />
                    <div
                      css={css`
                        max-height: 430px;
                        overflow-y: auto;
                        border: 1px solid ${theme.colorBorderSecondary};
                        border-radius: ${theme.borderRadius}px;
                      `}
                    >
                      {filteredDashboards.map(dash => {
                        const total = dash.dataset_ids.length;
                        const covered = dash.dataset_ids.filter(
                          id =>
                            role.all_datasource_access ||
                            datasetIdSet.has(id) ||
                            overview.datasets.some(
                              ds =>
                                ds.id === id &&
                                databaseIdSet.has(ds.database_id),
                            ),
                        ).length;
                        const allCovered = total === 0 || covered === total;
                        const rbacEnabled = Boolean(
                          overview.dashboard_rbac_enabled,
                        );
                        const isRbacBound = dashboardIdSet.has(dash.id);
                        const fullyGranted =
                          allCovered && (!rbacEnabled || isRbacBound);
                        const canRevoke =
                          covered > 0 || (rbacEnabled && isRbacBound);
                        return (
                          <Flex
                            key={dash.id}
                            justify="space-between"
                            align="center"
                            gap={12}
                            css={css`
                              padding: 10px 12px;
                              border-bottom: 1px solid ${theme.colorBorderSecondary};
                            `}
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <Space size={6} wrap>
                                <Typography.Text strong>
                                  {dash.dashboard_title}
                                </Typography.Text>
                                {dash.published ? (
                                  <Tag color="green">已发布</Tag>
                                ) : (
                                  <Tag>草稿</Tag>
                                )}
                                {rbacEnabled && isRbacBound && (
                                  <Tag color="blue">已绑看板包</Tag>
                                )}
                                {rbacEnabled &&
                                  !isRbacBound &&
                                  dash.role_ids.length > 0 && (
                                    <Tag>未绑看板包</Tag>
                                  )}
                                <Tag
                                  color={
                                    total > 0 && covered === total
                                      ? 'green'
                                      : covered > 0
                                        ? 'orange'
                                        : 'default'
                                  }
                                >
                                  数据集覆盖 {covered}/{total}
                                </Tag>
                              </Space>
                            </div>
                            {role.name !== 'Admin' && (total > 0 || rbacEnabled) && (
                              <Space size={6}>
                                <Button
                                  buttonStyle={
                                    fullyGranted ? 'secondary' : 'primary'
                                  }
                                  size="small"
                                  onClick={() => grantDashboardAccess(dash)}
                                >
                                  {rbacEnabled ? '授权此看板' : '授予全部数据集'}
                                </Button>
                                {canRevoke && (
                                  <Button
                                    buttonStyle="secondary"
                                    size="small"
                                    onClick={() =>
                                      revokeDashboardAccess(dash)
                                    }
                                  >
                                    撤销
                                  </Button>
                                )}
                              </Space>
                            )}
                          </Flex>
                        );
                      })}
                    </div>
                  </Flex>
                ),
              },
              {
                key: 'datasets',
                label: `数据库与数据集 (${datasetIds.length}/${overview.datasets.length})`,
                children: (
                  <Flex vertical gap={12}>
                    {role.name === 'Admin' ? (
                      <Alert
                        type="info"
                        showIcon
                        message="Admin 拥有 all_database_access 与 all_datasource_access，不支持在此裁剪。"
                      />
                    ) : (
                      <>
                        <div>
                          <Typography.Text strong>
                            整库访问权限（授予整库后，该库下新增表也会自动可见，请谨慎勾选）
                          </Typography.Text>
                          <div style={{ marginTop: 8 }}>
                            <Checkbox.Group
                              value={databaseIds}
                              onChange={vals =>
                                setDatabaseIds(vals as number[])
                              }
                            >
                              <Flex wrap="wrap" gap={8}>
                                {overview.databases.map(db => (
                                  <Checkbox key={db.id} value={db.id}>
                                    {db.database_name}
                                  </Checkbox>
                                ))}
                              </Flex>
                            </Checkbox.Group>
                          </div>
                        </div>

                        <Flex gap={8}>
                          <Input
                            allowClear
                            style={{ flex: 1 }}
                            placeholder="搜索数据集名称或 schema..."
                            value={dsFilter}
                            onChange={e => setDsFilter(e.target.value)}
                          />
                          <AntdSelect
                            style={{ width: 210 }}
                            value={dsDbFilter}
                            onChange={v => setDsDbFilter(v)}
                            options={[
                              { value: 'all', label: '全部数据库' },
                              ...overview.databases.map(d => ({
                                value: d.id,
                                label: d.database_name,
                              })),
                            ]}
                          />
                        </Flex>

                        <Typography.Text
                          type="secondary"
                          style={{ fontSize: 12 }}
                        >
                          当前筛选命中 {filteredDatasets.length} 个 · 已选总计{' '}
                          {datasetIds.length} 个（搜索/筛选不会清除其他已选项）
                        </Typography.Text>

                        <div
                          css={css`
                            max-height: 330px;
                            overflow-y: auto;
                            padding: 8px 12px;
                            border: 1px solid ${theme.colorBorderSecondary};
                            border-radius: ${theme.borderRadius}px;
                          `}
                        >
                          <Flex vertical gap={6}>
                            {filteredDatasets.map(ds => (
                              <Checkbox
                                key={ds.id}
                                checked={datasetIdSet.has(ds.id)}
                                onChange={() => toggleDatasetId(ds.id)}
                              >
                                <Space size={6}>
                                  <span>{ds.table_name}</span>
                                  <Tag>{ds.database_name}</Tag>
                                  {ds.schema && (
                                    <Typography.Text
                                      type="secondary"
                                      style={{ fontSize: 12 }}
                                    >
                                      {ds.schema}
                                    </Typography.Text>
                                  )}
                                </Space>
                              </Checkbox>
                            ))}
                          </Flex>
                        </div>
                      </>
                    )}
                  </Flex>
                ),
              },
              {
                key: 'members',
                label: `成员管理 (${userIds.length})`,
                children: (
                  <Flex vertical gap={10}>
                    <Input
                      allowClear
                      placeholder="搜索用户名、姓名或邮箱..."
                      value={userFilter}
                      onChange={e => setUserFilter(e.target.value)}
                    />
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      当前筛选命中 {filteredUsers.length} 人 · 已选总计{' '}
                      {userIds.length} 人（搜索不会清除其他已选成员）
                    </Typography.Text>
                    <div
                      css={css`
                        max-height: 410px;
                        overflow-y: auto;
                        padding: 8px 12px;
                        border: 1px solid ${theme.colorBorderSecondary};
                        border-radius: ${theme.borderRadius}px;
                      `}
                    >
                      <Flex vertical gap={6}>
                        {filteredUsers.map(u => (
                          <Checkbox
                            key={u.id}
                            checked={userIdSet.has(u.id)}
                            onChange={() => toggleUserId(u.id)}
                          >
                            <Space size={6}>
                              <strong>{u.username}</strong>
                              <span>{getUserDisplayName(u)}</span>
                              {!u.active && <Tag color="red">已停用</Tag>}
                            </Space>
                          </Checkbox>
                        ))}
                      </Flex>
                    </div>
                  </Flex>
                ),
              },
              {
                key: 'rls',
                label: `关联 RLS 规则 (${roleRlsList.length})`,
                children:
                  roleRlsList.length === 0 ? (
                    <Alert
                      type="info"
                      showIcon
                      message="该角色暂未绑定任何行级安全规则，可在「行级安全 RLS」页签中新建并绑定。"
                    />
                  ) : (
                    <Flex vertical gap={8}>
                      {roleRlsList.map(rule => (
                        <div
                          key={rule.id}
                          css={css`
                            padding: 10px 12px;
                            border: 1px solid ${theme.colorBorderSecondary};
                            border-radius: ${theme.borderRadius}px;
                          `}
                        >
                          <Flex justify="space-between" align="center">
                            <Space>
                              <strong>{rule.name}</strong>
                              <Tag
                                color={
                                  rule.filter_type === 'Base'
                                    ? 'purple'
                                    : 'blue'
                                }
                              >
                                {rule.filter_type}
                              </Tag>
                              <Tag>绑定 {rule.table_ids.length} 张表</Tag>
                            </Space>
                            <Button
                              buttonStyle="link"
                              size="small"
                              onClick={() => onEditRls(rule)}
                            >
                              编辑此规则
                            </Button>
                          </Flex>
                          <pre
                            css={css`
                              margin: 6px 0 0;
                              font-size: 12px;
                              white-space: pre-wrap;
                              word-break: break-all;
                              font-family: ${theme.fontFamilyCode};
                              color: ${theme.colorTextSecondary};
                            `}
                          >
                            {rule.clause}
                          </pre>
                        </div>
                      ))}
                    </Flex>
                  ),
              },
            ]}
          />
        </Flex>
      )}
    </Drawer>
  );
}
