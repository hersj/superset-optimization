import { useEffect, useMemo, useState } from 'react';
import { Alert, Select as AntdSelect } from 'antd';
import { css, styled, useTheme } from '@apache-superset/core/theme';
import {
  Button,
  Drawer,
  Flex,
  Icons,
  Input,
  Typography,
} from '@superset-ui/core/components';
import { useToasts } from 'src/components/MessageToasts/withToasts';
import type { AccessOverview, AccessRlsRule } from './types';
import { createRlsRule, extractApiError, updateRlsRule } from './api';

export interface RlsDrawerState {
  mode: 'create' | 'edit' | 'duplicate';
  rule: AccessRlsRule | null;
}

interface RlsDrawerProps {
  drawerState: RlsDrawerState | null;
  overview: AccessOverview | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

const DrawerBody = styled.div`
  ${({ theme }) => css`
    display: flex;
    flex-direction: column;
    gap: 14px;

    .rls-section {
      border: 1px solid ${theme.colorBorderSecondary};
      border-radius: 10px;
      background: ${theme.colorBgContainer};
      overflow: hidden;
    }

    .rls-section-head {
      padding: 9px 14px;
      background: ${theme.colorFillQuaternary};
      border-bottom: 1px solid ${theme.colorBorderSecondary};
      font-size: 12.5px;
      font-weight: 600;
      color: ${theme.colorText};
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .rls-section-body {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .rls-field-label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
      font-size: 12.5px;
      font-weight: 600;
      color: ${theme.colorText};
    }

    .rls-field-req {
      color: ${theme.colorError};
      margin-right: 3px;
    }

    .rls-field-meta {
      font-size: 11.5px;
      font-weight: 500;
      color: ${theme.colorTextTertiary};
      font-variant-numeric: tabular-nums;
    }

    .rls-mode-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }

    .rls-mode-card {
      text-align: left;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid ${theme.colorBorderSecondary};
      background: ${theme.colorBgContainer};
      cursor: pointer;
      transition: all ${theme.motionDurationFast};
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .rls-mode-card:hover {
      border-color: ${theme.colorPrimaryBorder};
    }

    .rls-mode-card.active-regular {
      border-color: ${theme.colorPrimary};
      background: ${theme.colorPrimaryBg};
    }

    .rls-mode-card.active-base {
      border-color: ${theme.colorWarning};
      background: ${theme.colorWarningBg};
    }

    .rls-mode-title {
      font-size: 13px;
      font-weight: 600;
      color: ${theme.colorText};
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .rls-mode-desc {
      font-size: 11.5px;
      line-height: 1.45;
      color: ${theme.colorTextSecondary};
    }

    .rls-sql-shell {
      border: 1px solid ${theme.colorBorderSecondary};
      border-radius: 8px;
      overflow: hidden;
      background: ${theme.colorFillQuaternary};
    }

    .rls-sql-shell-bar {
      padding: 6px 10px;
      border-bottom: 1px solid ${theme.colorBorderSecondary};
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11.5px;
      color: ${theme.colorTextSecondary};
    }

    .rls-sql-shell textarea {
      border: 0 !important;
      box-shadow: none !important;
      border-radius: 0 !important;
      background: transparent !important;
      font-family: ${theme.fontFamilyCode};
      font-size: 12.5px;
      line-height: 1.6;
      padding: 10px 12px;
    }
  `}
`;

export function RlsDrawer({
  drawerState,
  overview,
  onClose,
  onSaved,
}: RlsDrawerProps) {
  const theme = useTheme();
  const { addSuccessToast } = useToasts();
  const [name, setName] = useState('');
  const [filterType, setFilterType] = useState<'Regular' | 'Base'>('Regular');
  const [groupKey, setGroupKey] = useState('');
  const [roleIds, setRoleIds] = useState<number[]>([]);
  const [tableIds, setTableIds] = useState<number[]>([]);
  const [clause, setClause] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!drawerState) return;
    setErrorMsg(null);
    const { mode, rule } = drawerState;
    if (rule) {
      setName(mode === 'duplicate' ? `${rule.name}-副本` : rule.name);
      setFilterType(rule.filter_type === 'Base' ? 'Base' : 'Regular');
      setGroupKey(rule.group_key || '');
      setRoleIds(rule.role_ids);
      setTableIds(rule.table_ids);
      setClause(rule.clause);
      setDescription(rule.description || '');
    } else {
      setName('');
      setFilterType('Regular');
      setGroupKey('');
      setRoleIds([]);
      setTableIds([]);
      setClause('');
      setDescription('');
    }
  }, [drawerState]);

  const roleOptions = useMemo(
    () =>
      (overview?.roles || []).map(r => ({
        value: r.id,
        label: r.name,
      })),
    [overview],
  );

  const tableOptions = useMemo(
    () =>
      (overview?.datasets || []).map(ds => ({
        value: ds.id,
        label: `${ds.database_name}.${ds.table_name}${ds.schema ? ` (${ds.schema})` : ''}`,
      })),
    [overview],
  );

  const handleSubmit = async () => {
    if (!drawerState) return;
    setErrorMsg(null);
    if (!name.trim()) {
      setErrorMsg('请输入 RLS 规则名称');
      return;
    }
    if (!clause.trim()) {
      setErrorMsg('请输入 SQL 过滤条件（Clause）');
      return;
    }
    if (tableIds.length === 0) {
      setErrorMsg('请至少绑定一个数据集');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        filter_type: filterType,
        group_key: groupKey.trim(),
        clause: clause.trim(),
        description: description.trim(),
        role_ids: roleIds,
        table_ids: tableIds,
      };
      if (drawerState.mode === 'edit' && drawerState.rule) {
        await updateRlsRule(drawerState.rule.id, payload);
        addSuccessToast(`已更新 RLS 规则「${name.trim()}」`);
      } else {
        await createRlsRule(payload);
        addSuccessToast(`已创建 RLS 规则「${name.trim()}」`);
      }
      await onSaved();
      onClose();
    } catch (err) {
      setErrorMsg(await extractApiError(err, '保存 RLS 规则失败'));
    } finally {
      setSaving(false);
    }
  };

  const title =
    drawerState?.mode === 'edit'
      ? `编辑 RLS 规则：${drawerState.rule?.name}`
      : drawerState?.mode === 'duplicate'
        ? '复制新建 RLS 规则'
        : '新建 RLS 规则';

  return (
    <Drawer
      title={title}
      open={Boolean(drawerState)}
      onClose={onClose}
      width={660}
      destroyOnClose
      footer={
        <Flex justify="flex-end" gap={8}>
          <Button buttonStyle="secondary" onClick={onClose}>
            取消
          </Button>
          <Button buttonStyle="primary" loading={saving} onClick={handleSubmit}>
            {drawerState?.mode === 'edit' ? '保存更改' : '创建规则'}
          </Button>
        </Flex>
      }
    >
      <DrawerBody>
        {errorMsg && <Alert type="error" showIcon message={errorMsg} />}

        <div className="rls-section">
          <div className="rls-section-head">
            <span>1. 基础信息</span>
          </div>
          <div className="rls-section-body">
            <div>
              <div className="rls-field-label">
                <span>
                  <span className="rls-field-req">*</span>规则名称
                </span>
              </div>
              <Input
                placeholder="例如：运营-台LED部与极简部 · shop_id"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </div>

            <div>
              <div className="rls-field-label">
                <span>
                  <span className="rls-field-req">*</span>生效模式（Filter Type）
                </span>
              </div>
              <div className="rls-mode-grid">
                <button
                  type="button"
                  className={`rls-mode-card ${filterType === 'Regular' ? 'active-regular' : ''}`}
                  onClick={() => setFilterType('Regular')}
                >
                  <div className="rls-mode-title">
                    <span>常规受控（Regular）</span>
                    {filterType === 'Regular' && (
                      <Icons.CheckOutlined style={{ color: theme.colorPrimary }} />
                    )}
                  </div>
                  <div className="rls-mode-desc">
                    仅对下方选中的受控角色生效，未选中角色不受本规则约束。
                  </div>
                </button>
                <button
                  type="button"
                  className={`rls-mode-card ${filterType === 'Base' ? 'active-base' : ''}`}
                  onClick={() => setFilterType('Base')}
                >
                  <div className="rls-mode-title">
                    <span>兜底豁免（Base）</span>
                    {filterType === 'Base' && (
                      <Icons.CheckOutlined style={{ color: theme.colorWarning }} />
                    )}
                  </div>
                  <div className="rls-mode-desc">
                    除下方选中的豁免角色外，其余所有用户查询绑定表均强制生效。
                  </div>
                </button>
              </div>
            </div>

            <div>
              <div className="rls-field-label">
                <span>分组键（Group Key）</span>
                <span className="rls-field-meta">同组 OR 合并 · 留空 AND 合并</span>
              </div>
              <Input
                placeholder="可选，例如：slite_rls"
                value={groupKey}
                onChange={e => setGroupKey(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="rls-section">
          <div className="rls-section-head">
            <span>2. 生效范围</span>
            <span className="rls-field-meta">
              {roleIds.length} 个角色 · {tableIds.length} 个数据集
            </span>
          </div>
          <div className="rls-section-body">
            <div>
              <div className="rls-field-label">
                <span>
                  {filterType === 'Base'
                    ? '豁免角色（不受此规则约束）'
                    : '受控角色（命中以下角色时生效）'}
                </span>
                <span className="rls-field-meta">已选 {roleIds.length} 个</span>
              </div>
              <AntdSelect
                mode="multiple"
                allowClear
                maxTagCount="responsive"
                style={{ width: '100%' }}
                placeholder="搜索并选择角色"
                optionFilterProp="label"
                value={roleIds}
                onChange={vals => setRoleIds(vals)}
                options={roleOptions}
              />
            </div>

            <div>
              <div className="rls-field-label">
                <span>
                  <span className="rls-field-req">*</span>绑定数据集（Tables）
                </span>
                <span className="rls-field-meta">已选 {tableIds.length} 个</span>
              </div>
              <AntdSelect
                mode="multiple"
                allowClear
                maxTagCount="responsive"
                style={{ width: '100%' }}
                placeholder="搜索并选择要应用过滤的数据集"
                optionFilterProp="label"
                value={tableIds}
                onChange={vals => setTableIds(vals)}
                options={tableOptions}
              />
            </div>
          </div>
        </div>

        <div className="rls-section">
          <div className="rls-section-head">
            <span>3. SQL 过滤条件与备注</span>
          </div>
          <div className="rls-section-body">
            <div>
              <div className="rls-field-label">
                <span>
                  <span className="rls-field-req">*</span>SQL WHERE 条件（Clause）
                </span>
                <span className="rls-field-meta">{clause.length} 字符</span>
              </div>
              <div className="rls-sql-shell">
                <div className="rls-sql-shell-bar">
                  <span>支持 Jinja 宏（如 &#123;&#123; current_username() &#125;&#125;）</span>
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                    WHERE 子句
                  </Typography.Text>
                </div>
                <Input.TextArea
                  rows={6}
                  placeholder="例如：shop_id IN (SELECT shop_id FROM shop_staff WHERE ...)"
                  value={clause}
                  onChange={e => setClause(e.target.value)}
                />
              </div>
            </div>

            <div>
              <div className="rls-field-label">
                <span>备注说明（Description）</span>
                <span className="rls-field-meta">可选</span>
              </div>
              <Input.TextArea
                rows={2}
                placeholder="记录这条规则的业务用途或变更原因"
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            </div>
          </div>
        </div>
      </DrawerBody>
    </Drawer>
  );
}
