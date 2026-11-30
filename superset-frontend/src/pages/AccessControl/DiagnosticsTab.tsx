import { useMemo, useState } from 'react';
import { Alert, Select as AntdSelect } from 'antd';
import { css, useTheme } from '@apache-superset/core/theme';
import {
  Card,
  EmptyState,
  Flex,
  Radio,
  Space,
  Tag,
  Typography,
} from '@superset-ui/core/components';
import type { AccessOverview } from './types';
import {
  computeUserEffectivePermissions,
  formatDataScopeBadge,
  getUserDisplayName,
} from './utils';

interface DiagnosticsTabProps {
  overview: AccessOverview;
}

export function DiagnosticsTab({ overview }: DiagnosticsTabProps) {
  const theme = useTheme();
  const [selectedUserId, setSelectedUserId] = useState<number | null>(
    overview.users[0]?.id ?? null,
  );
  const [targetType, setTargetType] = useState<'dashboard' | 'dataset'>(
    'dashboard',
  );
  const [selectedDashboardId, setSelectedDashboardId] = useState<number | null>(
    overview.dashboards[0]?.id ?? null,
  );
  const [selectedDatasetId, setSelectedDatasetId] = useState<number | null>(
    overview.datasets[0]?.id ?? null,
  );

  const selectedUser = useMemo(
    () => overview.users.find(u => u.id === selectedUserId) ?? null,
    [overview, selectedUserId],
  );

  const effective = useMemo(() => {
    if (!selectedUser) return null;
    return computeUserEffectivePermissions(selectedUser, overview);
  }, [selectedUser, overview]);

  const selectedDashboard = useMemo(
    () => overview.dashboards.find(d => d.id === selectedDashboardId) ?? null,
    [overview, selectedDashboardId],
  );

  const selectedDataset = useMemo(
    () => overview.datasets.find(ds => ds.id === selectedDatasetId) ?? null,
    [overview, selectedDatasetId],
  );

  const dashboardDiag = useMemo(() => {
    if (!effective || !selectedDashboard || !selectedUser) return null;
    const access = effective.dashboardAccess.find(
      d => d.dashboard.id === selectedDashboard.id,
    );
    const dsSet = new Set(selectedDashboard.dataset_ids);
    const datasets = overview.datasets.filter(ds => dsSet.has(ds.id));
    const rlsRules = effective.effectiveRls.filter(rule =>
      rule.table_ids.some(tid => dsSet.has(tid)),
    );
    return { access, datasets, rlsRules };
  }, [effective, selectedDashboard, selectedUser, overview]);

  const datasetDiag = useMemo(() => {
    if (!effective || !selectedDataset || !selectedUser) return null;
    const allowed = effective.accessibleDatasetIds.has(selectedDataset.id);
    const grantSources: string[] = [];
    if (effective.isAdmin) grantSources.push('Admin（系统全量）');
    else if (effective.hasAllDataAccess) grantSources.push('all_datasource_access');
    else {
      effective.roles.forEach(role => {
        if (role.database_ids.includes(selectedDataset.database_id)) {
          grantSources.push(`${role.name}（整库授权）`);
        }
        if (role.dataset_ids.includes(selectedDataset.id)) {
          grantSources.push(`${role.name}（数据集授权）`);
        }
      });
    }
    const rlsRules = effective.effectiveRls.filter(rule =>
      rule.table_ids.includes(selectedDataset.id),
    );
    return { allowed, grantSources, rlsRules };
  }, [effective, selectedDataset, selectedUser]);

  return (
    <Flex vertical gap={16}>
      <Card padded>
        <Flex wrap="wrap" gap={16} align="center">
          <div style={{ minWidth: 260, flex: 1 }}>
            <Typography.Text strong>1. 选择诊断用户</Typography.Text>
            <AntdSelect
              style={{ width: '100%', marginTop: 6 }}
              showSearch
              optionFilterProp="label"
              placeholder="选择用户"
              value={selectedUserId ?? undefined}
              onChange={val => setSelectedUserId(val)}
              options={overview.users.map(u => ({
                value: u.id,
                label: `${u.username}（${getUserDisplayName(u)}）${u.active ? '' : ' [已停用]'}`,
              }))}
            />
          </div>

          <div>
            <Typography.Text strong>2. 目标类型</Typography.Text>
            <div style={{ marginTop: 10 }}>
              <Radio.Group
                value={targetType}
                onChange={e => setTargetType(e.target.value)}
              >
                <Radio value="dashboard">看板</Radio>
                <Radio value="dataset">数据集</Radio>
              </Radio.Group>
            </div>
          </div>

          <div style={{ minWidth: 300, flex: 1.4 }}>
            <Typography.Text strong>
              3. 选择{targetType === 'dashboard' ? '看板' : '数据集'}
            </Typography.Text>
            {targetType === 'dashboard' ? (
              <AntdSelect
                style={{ width: '100%', marginTop: 6 }}
                showSearch
                optionFilterProp="label"
                placeholder="选择看板"
                value={selectedDashboardId ?? undefined}
                onChange={val => setSelectedDashboardId(val)}
                options={overview.dashboards.map(d => ({
                  value: d.id,
                  label: `${d.dashboard_title} (${d.dataset_ids.length} 张表)`,
                }))}
              />
            ) : (
              <AntdSelect
                style={{ width: '100%', marginTop: 6 }}
                showSearch
                optionFilterProp="label"
                placeholder="选择数据集"
                value={selectedDatasetId ?? undefined}
                onChange={val => setSelectedDatasetId(val)}
                options={overview.datasets.map(ds => ({
                  value: ds.id,
                  label: `${ds.database_name}.${ds.table_name}`,
                }))}
              />
            )}
          </div>
        </Flex>
      </Card>

      {!selectedUser || !effective ? (
        <EmptyState description="请选择用户进行权限诊断" />
      ) : (
        <Flex vertical gap={12}>
          {!selectedUser.active && (
            <Alert
              type="error"
              showIcon
              message={`用户 ${selectedUser.username} 当前处于「已停用」状态，无法登录任何页面。`}
            />
          )}

          {targetType === 'dashboard' && dashboardDiag && selectedDashboard && (
            <Card padded>
              <Flex vertical gap={12}>
                <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                  <Space>
                    <Typography.Title level={5} style={{ margin: 0 }}>
                      看板访问结论：{selectedDashboard.dashboard_title}
                    </Typography.Title>
                    {dashboardDiag.access?.status === 'full' && (
                      <Tag color="green">完整可见</Tag>
                    )}
                    {dashboardDiag.access?.status === 'partial' && (
                      <Tag color="orange">部分图表可见（缺底层数据集）</Tag>
                    )}
                    {dashboardDiag.access?.status === 'none' && (
                      <Tag color="red">无权限</Tag>
                    )}
                  </Space>
                  <Space>
                    <Typography.Text type="secondary">所属角色：</Typography.Text>
                    {effective.roles.map(r => (
                      <Tag key={r.id} color="blue">
                        {r.name}
                      </Tag>
                    ))}
                  </Space>
                </Flex>

                <div>
                  <Typography.Text strong>
                    销服行级数据范围（bi_access_policy）：
                  </Typography.Text>
                  {(() => {
                    const badge = formatDataScopeBadge(
                      overview.data_scopes?.[selectedUser.username],
                    );
                    return (
                      <Flex align="center" gap={8} style={{ marginTop: 6 }}>
                        <Tag color={badge.color}>{badge.label}</Tag>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {badge.detail}
                        </Typography.Text>
                      </Flex>
                    );
                  })()}
                </div>

                <div>
                  <Typography.Text strong>
                    依赖数据集明细（{dashboardDiag.datasets.length} 张）：
                  </Typography.Text>
                  <Flex wrap="wrap" gap={6} style={{ marginTop: 8 }}>
                    {dashboardDiag.datasets.map(ds => {
                      const viaRbac =
                        overview.dashboard_rbac_enabled &&
                        dashboardDiag.access?.status === 'full';
                      const ok =
                        viaRbac || effective.accessibleDatasetIds.has(ds.id);
                      return (
                        <Tag key={ds.id} color={ok ? 'green' : 'red'}>
                          {ok ? '✓' : '✗'} {ds.database_name}.{ds.table_name}
                          {viaRbac && !effective.accessibleDatasetIds.has(ds.id)
                            ? '（看板包授权）'
                            : ''}
                        </Tag>
                      );
                    })}
                  </Flex>
                </div>

                <div>
                  <Typography.Text strong>
                    该看板上会触发的 RLS 行级过滤规则（{dashboardDiag.rlsRules.length} 条）：
                  </Typography.Text>
                  {dashboardDiag.rlsRules.length === 0 ? (
                    <Typography.Text
                      type="secondary"
                      style={{ display: 'block', marginTop: 6 }}
                    >
                      无命中 RLS 限制（将查询全量数据）
                    </Typography.Text>
                  ) : (
                    <Flex vertical gap={8} style={{ marginTop: 8 }}>
                      {dashboardDiag.rlsRules.map(rule => (
                        <div
                          key={rule.id}
                          css={css`
                            padding: 8px 12px;
                            border-radius: 6px;
                            border: 1px solid ${theme.colorBorderSecondary};
                            background: ${theme.colorFillAlter};
                          `}
                        >
                          <Flex justify="space-between" align="center">
                            <Typography.Text strong>{rule.name}</Typography.Text>
                            <Tag
                              color={
                                rule.filter_type === 'Base' ? 'purple' : 'blue'
                              }
                            >
                              {rule.filter_type}
                            </Tag>
                          </Flex>
                          <pre
                            css={css`
                              margin: 6px 0 0;
                              font-size: 12px;
                              white-space: pre-wrap;
                              font-family: ${theme.fontFamilyCode};
                            `}
                          >
                            {rule.clause}
                          </pre>
                        </div>
                      ))}
                    </Flex>
                  )}
                </div>
              </Flex>
            </Card>
          )}

          {targetType === 'dataset' && datasetDiag && selectedDataset && (
            <Card padded>
              <Flex vertical gap={12}>
                <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                  <Space>
                    <Typography.Title level={5} style={{ margin: 0 }}>
                      数据集访问结论：{selectedDataset.database_name}.
                      {selectedDataset.table_name}
                    </Typography.Title>
                    <Tag color={datasetDiag.allowed ? 'green' : 'red'}>
                      {datasetDiag.allowed ? '允许查询' : '拒绝访问'}
                    </Tag>
                  </Space>
                  <Space>
                    {datasetDiag.grantSources.map(src => (
                      <Tag key={src} color="blue">
                        {src}
                      </Tag>
                    ))}
                  </Space>
                </Flex>

                <div>
                  <Typography.Text strong>
                    命中的 RLS 规则（{datasetDiag.rlsRules.length} 条）：
                  </Typography.Text>
                  {datasetDiag.rlsRules.length === 0 ? (
                    <Typography.Text
                      type="secondary"
                      style={{ display: 'block', marginTop: 6 }}
                    >
                      无命中 RLS 限制
                    </Typography.Text>
                  ) : (
                    <Flex vertical gap={8} style={{ marginTop: 8 }}>
                      {datasetDiag.rlsRules.map(rule => (
                        <div
                          key={rule.id}
                          css={css`
                            padding: 8px 12px;
                            border-radius: 6px;
                            border: 1px solid ${theme.colorBorderSecondary};
                            background: ${theme.colorFillAlter};
                          `}
                        >
                          <Typography.Text strong>{rule.name}</Typography.Text>
                          <pre
                            css={css`
                              margin: 6px 0 0;
                              font-size: 12px;
                              white-space: pre-wrap;
                              font-family: ${theme.fontFamilyCode};
                            `}
                          >
                            {rule.clause}
                          </pre>
                        </div>
                      ))}
                    </Flex>
                  )}
                </div>
              </Flex>
            </Card>
          )}
        </Flex>
      )}
    </Flex>
  );
}
