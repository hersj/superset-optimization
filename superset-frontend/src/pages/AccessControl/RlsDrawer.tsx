import { useEffect, useMemo, useState } from 'react';
import { Alert, Select as AntdSelect } from 'antd';
import { css, useTheme } from '@apache-superset/core/theme';
import {
  Button,
  Drawer,
  Flex,
  Input,
  Radio,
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
      width={620}
      open={Boolean(drawerState)}
      onClose={onClose}
      footer={
        <Flex justify="flex-end" gap={8}>
          <Button buttonStyle="secondary" onClick={onClose}>
            取消
          </Button>
          <Button
            buttonStyle="primary"
            loading={saving}
            onClick={handleSubmit}
          >
            {drawerState?.mode === 'edit' ? '保存规则' : '创建规则'}
          </Button>
        </Flex>
      }
    >
      <Flex vertical gap={14}>
        {errorMsg && <Alert type="error" showIcon message={errorMsg} />}

        <div>
          <Typography.Text strong>* 规则名称</Typography.Text>
          <Input
            style={{ marginTop: 6 }}
            placeholder="例如：运营试点-ASIN-dataset-100"
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </div>

        <div>
          <Typography.Text strong>* 过滤模式（Filter Type）</Typography.Text>
          <div style={{ marginTop: 6 }}>
            <Radio.Group
              value={filterType}
              onChange={e => setFilterType(e.target.value)}
            >
              <Radio value="Regular">Regular（对所选角色生效）</Radio>
              <Radio value="Base">Base（排除所选角色外全员生效）</Radio>
            </Radio.Group>
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {filterType === 'Regular'
              ? '仅当用户拥有下方选中的任意角色时，自动追加此 SQL WHERE 过滤。'
              : '除下方选中的豁免角色（如 Admin）外，所有其他用户查询绑定表时均强制生效。'}
          </Typography.Text>
        </div>

        <div>
          <Typography.Text strong>
            {filterType === 'Base' ? '豁免角色（Roles）' : '受控角色（Roles）'}
          </Typography.Text>
          <AntdSelect
            mode="multiple"
            style={{ width: '100%', marginTop: 6 }}
            placeholder="搜索并选择角色"
            optionFilterProp="label"
            value={roleIds}
            onChange={vals => setRoleIds(vals)}
            options={roleOptions}
          />
        </div>

        <div>
          <Typography.Text strong>* 绑定数据集（Tables）</Typography.Text>
          <AntdSelect
            mode="multiple"
            style={{ width: '100%', marginTop: 6 }}
            placeholder="搜索并选择要应用过滤的数据集"
            optionFilterProp="label"
            value={tableIds}
            onChange={vals => setTableIds(vals)}
            options={tableOptions}
          />
        </div>

        <div>
          <Typography.Text strong>
            分组键（Group Key，同组内多条规则按 OR 合并，留空按 AND 合并）
          </Typography.Text>
          <Input
            style={{ marginTop: 6 }}
            placeholder="可选，例如：shop_scope"
            value={groupKey}
            onChange={e => setGroupKey(e.target.value)}
          />
        </div>

        <div>
          <Typography.Text strong>* SQL WHERE 条件（Clause）</Typography.Text>
          <Input.TextArea
            rows={5}
            style={{ marginTop: 6 }}
            css={css`
              font-family: ${theme.fontFamilyCode};
              font-size: 12px;
            `}
            placeholder="例如：shop_id IN (SELECT shop_id FROM shop_staff WHERE ...)"
            value={clause}
            onChange={e => setClause(e.target.value)}
          />
        </div>

        <div>
          <Typography.Text strong>备注说明（Description）</Typography.Text>
          <Input.TextArea
            rows={2}
            style={{ marginTop: 6 }}
            placeholder="可选，记录这条规则的业务用途"
            value={description}
            onChange={e => setDescription(e.target.value)}
          />
        </div>
      </Flex>
    </Drawer>
  );
}
