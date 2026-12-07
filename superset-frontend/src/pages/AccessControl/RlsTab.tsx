import { useMemo, useState } from 'react';
import {
  Popover,
  Select as AntdSelect,
  Table as AntdTable,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { css, styled, useTheme } from '@apache-superset/core/theme';
import {
  Button,
  Icons,
  Input,
  Popconfirm,
  Tooltip,
  Typography,
} from '@superset-ui/core/components';
import { useToasts } from 'src/components/MessageToasts/withToasts';
import { copyTextToClipboard } from './utils';
import type {
  AccessDataset,
  AccessOverview,
  AccessRlsRule,
  AccessRole,
} from './types';

type RlsModeFilter = 'all' | 'Regular' | 'Base';

interface RlsTabProps {
  overview: AccessOverview;
  loading: boolean;
  roleMap: Map<number, AccessRole>;
  datasetMap: Map<number, AccessDataset>;
  onEdit: (rule: AccessRlsRule) => void;
  onDuplicate: (rule: AccessRlsRule) => void;
  onDelete: (rule: AccessRlsRule) => Promise<void>;
}

const Shell = styled.div`
  ${({ theme }) => css`
    background: ${theme.colorBgContainer};
    border: 1px solid ${theme.colorBorderSecondary};
    border-radius: 10px;
    padding: 16px 18px 14px;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);

    .rls-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 14px;
    }

    .rls-toolbar-left {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      flex: 1;
      min-width: 0;
    }

    .rls-toolbar-right {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
      font-size: 12px;
      color: ${theme.colorTextSecondary};
      font-variant-numeric: tabular-nums;
    }

    .rls-seg {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 3px;
      border-radius: 8px;
      background: ${theme.colorFillTertiary};
      flex-shrink: 0;
    }

    .rls-seg-btn {
      border: 0;
      background: transparent;
      color: ${theme.colorTextSecondary};
      font-size: 12px;
      font-weight: 500;
      padding: 4px 10px;
      border-radius: 6px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: all ${theme.motionDurationFast};
      white-space: nowrap;
    }

    .rls-seg-btn:hover {
      color: ${theme.colorText};
    }

    .rls-seg-btn.active {
      background: ${theme.colorBgContainer};
      color: ${theme.colorText};
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
    }

    .rls-seg-count {
      font-size: 11px;
      color: ${theme.colorTextTertiary};
      font-variant-numeric: tabular-nums;
    }

    .rls-table .ant-table {
      border: 1px solid ${theme.colorBorderSecondary};
      border-radius: 10px;
      overflow: hidden;
    }

    .rls-table .ant-table-thead > tr > th {
      background: ${theme.colorFillQuaternary} !important;
      color: ${theme.colorTextSecondary};
      font-size: 12px;
      font-weight: 600;
      padding: 9px 12px !important;
      border-bottom: 1px solid ${theme.colorBorderSecondary};
    }

    .rls-table .ant-table-tbody > tr > td {
      padding: 10px 12px !important;
      border-bottom: 1px solid ${theme.colorBorderSecondary};
      vertical-align: middle;
    }

    .rls-table .ant-table-tbody > tr.ant-table-row:hover > td {
      background: ${theme.colorFillAlter} !important;
    }

    .rls-table .ant-table-expanded-row > td {
      background: ${theme.colorFillQuaternary} !important;
      padding: 14px 18px !important;
    }

    .rls-rule-cell {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }

    .rls-rule-name {
      font-size: 13.5px;
      font-weight: 600;
      color: ${theme.colorText};
      line-height: 1.35;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      cursor: pointer;
    }

    .rls-rule-name:hover {
      color: ${theme.colorPrimary};
    }

    .rls-rule-sub {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .rls-group-chip {
      display: inline-flex;
      align-items: center;
      padding: 0 6px;
      height: 18px;
      border-radius: 4px;
      font-size: 11px;
      font-family: ${theme.fontFamilyCode};
      color: ${theme.colorPrimaryText};
      background: ${theme.colorPrimaryBg};
      border: 1px solid ${theme.colorPrimaryBorder};
      white-space: nowrap;
      flex-shrink: 0;
    }

    .rls-desc-snippet {
      font-size: 11.5px;
      color: ${theme.colorTextTertiary};
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .rls-chip-row {
      display: flex;
      align-items: center;
      flex-wrap: nowrap;
      gap: 4px;
      min-width: 0;
      overflow: hidden;
    }

    .rls-soft-chip {
      display: inline-flex;
      align-items: center;
      max-width: 118px;
      padding: 1px 7px;
      border-radius: 6px;
      font-size: 11.5px;
      line-height: 18px;
      color: ${theme.colorTextSecondary};
      background: ${theme.colorFillTertiary};
      border: 1px solid ${theme.colorBorderSecondary};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .rls-table-chip {
      max-width: 156px;
      font-family: ${theme.fontFamilyCode};
      font-size: 11px;
    }

    .rls-more-chip {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      line-height: 18px;
      color: ${theme.colorPrimaryText};
      background: ${theme.colorPrimaryBg};
      border: 1px solid ${theme.colorPrimaryBorder};
      cursor: pointer;
      flex-shrink: 0;
      font-variant-numeric: tabular-nums;
    }

    .rls-sql-box {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 8px;
      border-radius: 6px;
      background: ${theme.colorFillQuaternary};
      border: 1px solid ${theme.colorBorderSecondary};
      cursor: pointer;
      min-width: 0;
      transition: border-color ${theme.motionDurationFast};
    }

    .rls-sql-box:hover {
      border-color: ${theme.colorPrimaryBorder};
    }

    .rls-sql-preview {
      flex: 1;
      min-width: 0;
      font-family: ${theme.fontFamilyCode};
      font-size: 11.5px;
      color: ${theme.colorText};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .rls-sql-copy {
      border: 0;
      background: transparent;
      color: ${theme.colorTextTertiary};
      padding: 2px 4px;
      border-radius: 4px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
      transition: color ${theme.motionDurationFast}, background-color ${theme.motionDurationFast};
    }

    .rls-sql-copy:hover {
      color: ${theme.colorPrimary};
      background: ${theme.colorBgContainer};
    }

    .rls-actions {
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
      gap: 2px;
      width: 100%;
    }

    .rls-action-btn {
      border: 0;
      background: transparent;
      padding: 3px 7px;
      border-radius: 6px;
      font-size: 12.5px;
      font-weight: 500;
      color: ${theme.colorPrimary};
      cursor: pointer;
      transition: background-color ${theme.motionDurationFast}, color ${theme.motionDurationFast};
      white-space: nowrap;
    }

    .rls-action-btn:hover {
      background: ${theme.colorPrimaryBg};
    }

    .rls-action-btn.danger {
      color: ${theme.colorTextTertiary};
    }

    .rls-action-btn.danger:hover {
      color: ${theme.colorError};
      background: ${theme.colorErrorBg};
    }

    .rls-expand-btn {
      border: 0;
      background: transparent;
      color: ${theme.colorTextTertiary};
      width: 24px;
      height: 24px;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all ${theme.motionDurationFast};
    }

    .rls-expand-btn:hover {
      color: ${theme.colorPrimary};
      background: ${theme.colorFillTertiary};
    }

    .rls-detail-grid {
      display: grid;
      grid-template-columns: minmax(260px, 1fr) minmax(340px, 1.35fr);
      gap: 16px;
      align-items: start;
    }

    @media (max-width: 960px) {
      .rls-detail-grid {
        grid-template-columns: 1fr;
      }
    }

    .rls-detail-card {
      background: ${theme.colorBgContainer};
      border: 1px solid ${theme.colorBorderSecondary};
      border-radius: 8px;
      padding: 12px 14px;
    }

    .rls-detail-label {
      font-size: 11.5px;
      font-weight: 600;
      color: ${theme.colorTextSecondary};
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .rls-detail-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .rls-detail-pill {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 12px;
      color: ${theme.colorText};
      background: ${theme.colorFillQuaternary};
      border: 1px solid ${theme.colorBorderSecondary};
    }

    .rls-detail-pill.mono {
      font-family: ${theme.fontFamilyCode};
      font-size: 11.5px;
    }

    .rls-sql-pre {
      margin: 0;
      padding: 10px 12px;
      border-radius: 6px;
      background: ${theme.colorFillQuaternary};
      border: 1px solid ${theme.colorBorderSecondary};
      font-family: ${theme.fontFamilyCode};
      font-size: 12px;
      line-height: 1.6;
      color: ${theme.colorText};
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 220px;
      overflow: auto;
    }

    .rls-desc-full {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px dashed ${theme.colorBorderSecondary};
      font-size: 12px;
      line-height: 1.6;
      color: ${theme.colorTextSecondary};
      white-space: pre-wrap;
      max-height: 140px;
      overflow: auto;
    }
  `}
`;

const ModeDot = styled.span<{ $isBase: boolean }>`
  ${({ theme, $isBase }) => css`
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    color: ${$isBase ? theme.colorWarningText : theme.colorPrimaryText};

    &::before {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 999px;
      flex-shrink: 0;
      background: ${$isBase ? theme.colorWarning : theme.colorPrimary};
    }
  `}
`;

function compactSql(clause: string): string {
  return (clause || '').replace(/\s+/g, ' ').trim();
}

export function RlsTab({
  overview,
  loading,
  roleMap,
  datasetMap,
  onEdit,
  onDuplicate,
  onDelete,
}: RlsTabProps) {
  const theme = useTheme();
  const { addDangerToast, addSuccessToast } = useToasts();
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<RlsModeFilter>('all');
  const [roleFilter, setRoleFilter] = useState<number | 'all'>('all');
  const [datasetFilter, setDatasetFilter] = useState<number | 'all'>('all');
  const [expandedRowKeys, setExpandedRowKeys] = useState<number[]>([]);

  const regularCount = useMemo(
    () => overview.rls.filter(r => r.filter_type !== 'Base').length,
    [overview.rls],
  );
  const baseCount = useMemo(
    () => overview.rls.filter(r => r.filter_type === 'Base').length,
    [overview.rls],
  );

  const filteredRls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overview.rls.filter(rule => {
      if (modeFilter === 'Base' && rule.filter_type !== 'Base') return false;
      if (modeFilter === 'Regular' && rule.filter_type === 'Base') return false;
      if (roleFilter !== 'all' && !rule.role_ids.includes(roleFilter)) {
        return false;
      }
      if (datasetFilter !== 'all' && !rule.table_ids.includes(datasetFilter)) {
        return false;
      }
      if (!q) return true;
      const roleNames = rule.role_ids
        .map(id => roleMap.get(id)?.name || '')
        .join(' ')
        .toLowerCase();
      const tableNames = rule.table_ids
        .map(id => {
          const ds = datasetMap.get(id);
          return ds ? `${ds.database_name}.${ds.table_name}` : '';
        })
        .join(' ')
        .toLowerCase();
      return (
        rule.name.toLowerCase().includes(q) ||
        rule.clause.toLowerCase().includes(q) ||
        (rule.group_key || '').toLowerCase().includes(q) ||
        (rule.description || '').toLowerCase().includes(q) ||
        roleNames.includes(q) ||
        tableNames.includes(q)
      );
    });
  }, [overview.rls, search, modeFilter, roleFilter, datasetFilter, roleMap, datasetMap]);

  const hasActiveFilter =
    Boolean(search.trim()) ||
    modeFilter !== 'all' ||
    roleFilter !== 'all' ||
    datasetFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setModeFilter('all');
    setRoleFilter('all');
    setDatasetFilter('all');
  };

  const toggleExpand = (id: number) => {
    setExpandedRowKeys(prev =>
      prev.includes(id) ? prev.filter(k => k !== id) : [...prev, id],
    );
  };

  const handleCopySql = async (clause: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const copied = await copyTextToClipboard(clause);
    if (copied) {
      addSuccessToast('已复制 SQL 过滤条件');
    } else {
      addDangerToast('自动复制失败，请展开详情后手动复制');
    }
  };

  const columns: ColumnsType<AccessRlsRule> = [
    {
      title: '规则名称',
      dataIndex: 'name',
      key: 'name',
      width: '22%',
      render: (_, record) => (
        <div className="rls-rule-cell">
          <Tooltip title={record.name} placement="topLeft">
            <span
              className="rls-rule-name"
              onClick={() => toggleExpand(record.id)}
              role="button"
              tabIndex={0}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') toggleExpand(record.id);
              }}
            >
              {record.name}
            </span>
          </Tooltip>
          {(record.group_key || record.description) && (
            <div className="rls-rule-sub">
              {record.group_key && (
                <span className="rls-group-chip" title={`分组键：${record.group_key}`}>
                  {record.group_key}
                </span>
              )}
              {record.description && (
                <span className="rls-desc-snippet" title={record.description}>
                  {record.description.split('\n')[0]}
                </span>
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      title: '模式',
      dataIndex: 'filter_type',
      key: 'filter_type',
      width: 102,
      render: (val: string) => {
        const isBase = val === 'Base';
        return (
          <Tooltip
            title={
              isBase
                ? 'Base（兜底豁免）：除绑定角色外，对所有其他用户生效'
                : 'Regular（常规受控）：仅对绑定角色生效'
            }
          >
            <ModeDot $isBase={isBase}>
              {isBase ? '兜底豁免' : '常规受控'}
            </ModeDot>
          </Tooltip>
        );
      },
    },
    {
      title: '作用角色',
      key: 'roles',
      width: '19%',
      render: (_, record) => {
        const names = record.role_ids.map(
          rid => roleMap.get(rid)?.name || `Role#${rid}`,
        );
        if (names.length === 0) {
          return (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              未绑定
            </Typography.Text>
          );
        }
        const shown = names.slice(0, 2);
        const rest = names.length - shown.length;
        return (
          <div className="rls-chip-row">
            {shown.map(name => (
              <Tooltip key={name} title={name}>
                <span className="rls-soft-chip">{name}</span>
              </Tooltip>
            ))}
            {rest > 0 && (
              <Popover
                title={`${record.filter_type === 'Base' ? '豁免角色' : '受控角色'}（共 ${names.length} 个）`}
                content={
                  <div
                    style={{
                      maxWidth: 340,
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 6,
                    }}
                  >
                    {names.map(name => (
                      <span
                        key={name}
                        style={{
                          padding: '2px 8px',
                          borderRadius: 6,
                          fontSize: 12,
                          background: theme.colorFillQuaternary,
                          border: `1px solid ${theme.colorBorderSecondary}`,
                        }}
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                }
              >
                <span className="rls-more-chip">+{rest}</span>
              </Popover>
            )}
          </div>
        );
      },
    },
    {
      title: '绑定数据集',
      key: 'tables',
      width: '21%',
      render: (_, record) => {
        const items = record.table_ids.map(tid => {
          const ds = datasetMap.get(tid);
          return {
            id: tid,
            short: ds ? ds.table_name : `Table#${tid}`,
            full: ds ? `${ds.database_name}.${ds.table_name}` : `Table#${tid}`,
          };
        });
        if (items.length === 0) {
          return (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              未绑定
            </Typography.Text>
          );
        }
        const shown = items.slice(0, 1);
        const rest = items.length - shown.length;
        return (
          <div className="rls-chip-row">
            {shown.map(item => (
              <Tooltip key={item.id} title={item.full}>
                <span className="rls-soft-chip rls-table-chip">
                  {item.short}
                </span>
              </Tooltip>
            ))}
            {rest > 0 && (
              <Popover
                title={`绑定数据集（共 ${items.length} 个）`}
                content={
                  <div
                    style={{
                      maxWidth: 400,
                      maxHeight: 260,
                      overflow: 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {items.map(item => (
                      <span
                        key={item.id}
                        style={{
                          fontFamily: theme.fontFamilyCode,
                          fontSize: 12,
                          color: theme.colorText,
                        }}
                      >
                        {item.full}
                      </span>
                    ))}
                  </div>
                }
              >
                <span className="rls-more-chip">+{rest}</span>
              </Popover>
            )}
          </div>
        );
      },
    },
    {
      title: 'SQL 过滤条件',
      dataIndex: 'clause',
      key: 'clause',
      render: (val: string, record) => {
        const preview = compactSql(val);
        return (
          <div
            className="rls-sql-box"
            onClick={() => toggleExpand(record.id)}
            title="点击展开完整 SQL 条件"
          >
            <span className="rls-sql-preview">{preview}</span>
            <Tooltip title="复制 SQL">
              <button
                type="button"
                className="rls-sql-copy"
                onClick={e => handleCopySql(val, e)}
                aria-label="复制 SQL"
              >
                <Icons.CopyOutlined iconSize="s" />
              </button>
            </Tooltip>
          </div>
        );
      },
    },
    {
      title: '操作',
      key: 'actions',
      width: 132,
      align: 'right',
      render: (_, record) => (
        <div className="rls-actions">
          <button
            type="button"
            className="rls-action-btn"
            onClick={() => onEdit(record)}
          >
            编辑
          </button>
          <button
            type="button"
            className="rls-action-btn"
            onClick={() => onDuplicate(record)}
          >
            复制
          </button>
          <Popconfirm
            title={`确定删除 RLS 规则「${record.name}」？`}
            onConfirm={() => onDelete(record)}
          >
            <button type="button" className="rls-action-btn danger">
              删除
            </button>
          </Popconfirm>
        </div>
      ),
    },
  ];

  return (
    <Shell>
      <div className="rls-toolbar">
        <div className="rls-toolbar-left">
          <Input
            allowClear
            prefix={<Icons.SearchOutlined style={{ color: theme.colorTextTertiary }} />}
            style={{ width: 260 }}
            placeholder="搜索规则名、SQL、数据集或组键..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />

          <div className="rls-seg" role="group" aria-label="规则模式筛选">
            <button
              type="button"
              className={`rls-seg-btn ${modeFilter === 'all' ? 'active' : ''}`}
              onClick={() => setModeFilter('all')}
            >
              全部
              <span className="rls-seg-count">{overview.rls.length}</span>
            </button>
            <button
              type="button"
              className={`rls-seg-btn ${modeFilter === 'Regular' ? 'active' : ''}`}
              onClick={() => setModeFilter('Regular')}
            >
              常规受控
              <span className="rls-seg-count">{regularCount}</span>
            </button>
            <button
              type="button"
              className={`rls-seg-btn ${modeFilter === 'Base' ? 'active' : ''}`}
              onClick={() => setModeFilter('Base')}
            >
              兜底豁免
              <span className="rls-seg-count">{baseCount}</span>
            </button>
          </div>

          <AntdSelect
            style={{ width: 190 }}
            value={roleFilter}
            onChange={val => setRoleFilter(val)}
            showSearch
            optionFilterProp="label"
            options={[
              { value: 'all', label: '全部作用角色' },
              ...overview.roles.map(r => ({
                value: r.id,
                label: r.name,
              })),
            ]}
          />

          <AntdSelect
            style={{ width: 230 }}
            value={datasetFilter}
            onChange={val => setDatasetFilter(val)}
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
        </div>

        <div className="rls-toolbar-right">
          {hasActiveFilter && (
            <Button buttonStyle="link" buttonSize="xsmall" onClick={resetFilters}>
              重置筛选
            </Button>
          )}
          <span>
            显示 {filteredRls.length} / {overview.rls.length} 条
          </span>
        </div>
      </div>

      <AntdTable
        className="rls-table"
        rowKey="id"
        size="small"
        tableLayout="fixed"
        loading={loading}
        columns={columns}
        dataSource={filteredRls}
        expandable={{
          expandedRowKeys,
          onExpandedRowsChange: keys => setExpandedRowKeys(keys as number[]),
          columnWidth: 38,
          expandIcon: ({ expanded, onExpand, record }) => (
            <button
              type="button"
              className="rls-expand-btn"
              onClick={e => onExpand(record, e)}
              aria-label={expanded ? '收起详情' : '展开详情'}
            >
              {expanded ? (
                <Icons.DownOutlined iconSize="xs" />
              ) : (
                <Icons.RightOutlined iconSize="xs" />
              )}
            </button>
          ),
          expandedRowRender: record => {
            const roles = record.role_ids.map(
              rid => roleMap.get(rid)?.name || `Role#${rid}`,
            );
            const tables = record.table_ids.map(tid => {
              const ds = datasetMap.get(tid);
              return ds ? `${ds.database_name}.${ds.table_name}` : `Table#${tid}`;
            });
            return (
              <div className="rls-detail-grid">
                <div className="rls-detail-card">
                  <div className="rls-detail-label">
                    <span>
                      {record.filter_type === 'Base'
                        ? `豁免角色（共 ${roles.length} 个）`
                        : `受控角色（共 ${roles.length} 个）`}
                    </span>
                    {record.group_key && (
                      <span className="rls-group-chip">
                        分组：{record.group_key}
                      </span>
                    )}
                  </div>
                  <div className="rls-detail-pills" style={{ marginBottom: 12 }}>
                    {roles.length > 0 ? (
                      roles.map(name => (
                        <span key={name} className="rls-detail-pill">
                          {name}
                        </span>
                      ))
                    ) : (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        未绑定角色
                      </Typography.Text>
                    )}
                  </div>

                  <div className="rls-detail-label">
                    <span>绑定数据集（共 {tables.length} 个）</span>
                  </div>
                  <div className="rls-detail-pills">
                    {tables.length > 0 ? (
                      tables.map(name => (
                        <span key={name} className="rls-detail-pill mono">
                          {name}
                        </span>
                      ))
                    ) : (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        未绑定数据集
                      </Typography.Text>
                    )}
                  </div>
                </div>

                <div className="rls-detail-card">
                  <div className="rls-detail-label">
                    <span>SQL WHERE 过滤条件（{record.clause.length} 字符）</span>
                    <Button
                      buttonStyle="link"
                      buttonSize="xsmall"
                      onClick={e => handleCopySql(record.clause, e)}
                    >
                      <Icons.CopyOutlined iconSize="s" /> 复制 SQL
                    </Button>
                  </div>
                  <pre className="rls-sql-pre">{record.clause}</pre>
                  {record.description && (
                    <div className="rls-desc-full">
                      <strong style={{ color: theme.colorText }}>备注说明：</strong>
                      {record.description}
                    </div>
                  )}
                </div>
              </div>
            );
          },
        }}
        pagination={{
          pageSize: 20,
          showSizeChanger: true,
          pageSizeOptions: ['10', '20', '50', '100'],
          showTotal: total => `共 ${total} 条规则`,
        }}
      />
    </Shell>
  );
}
