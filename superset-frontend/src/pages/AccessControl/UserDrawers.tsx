import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Select as AntdSelect, Collapse } from 'antd';
import { css, useTheme } from '@apache-superset/core/theme';
import {
  Button,
  Checkbox,
  Drawer,
  Flex,
  Icons,
  Input,
  Space,
  Switch,
  Tag,
  Typography,
} from '@superset-ui/core/components';
import { useToasts } from 'src/components/MessageToasts/withToasts';
import type {
  AccessOverview,
  AccessRole,
  AccessUser,
  DataScopeMode,
} from './types';
import {
  createAccessUser,
  extractApiError,
  resetAccessUserPassword,
  updateAccessUser,
} from './api';
import {
  computeUserEffectivePermissions,
  formatDataScopeBadge,
  generateRandomPassword,
  getUserDisplayName,
  splitChineseName,
} from './utils';

const SUPERSET_LOGIN_URL = 'https://superset.kakanuo.com/login/';

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to execCommand below for restricted/non-HTTPS contexts
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

const DATA_SCOPE_MODE_OPTIONS: { value: DataScopeMode; label: string }[] = [
  { value: 'NONE', label: '未授权（默认拒绝，无销服利润数据）' },
  { value: 'ALL', label: '全公司 (ALL) — 主管 / 制作人 / 管理员' },
  { value: 'SHOP_STAFF', label: '按 shop_staff 店铺 — 普通运营默认' },
  { value: 'DEPT', label: '按部门 (DEPT) — 多选部门自动展开店铺' },
  { value: 'ERP_LT', label: '按 ERP 品线 (ERP_LT) — 按 asin_sku_mapping 负责人' },
  { value: 'SHOP_LIST', label: '指定店铺白名单 (SHOP_LIST) — 手工多选店铺' },
];

interface DataScopeEditorProps {
  mode: DataScopeMode;
  values: string[];
  overview: AccessOverview | null;
  onModeChange: (nextMode: DataScopeMode) => void;
  onValuesChange: (nextValues: string[]) => void;
}

function DataScopeEditor({
  mode,
  values,
  overview,
  onModeChange,
  onValuesChange,
}: DataScopeEditorProps) {
  const theme = useTheme();
  const departments = overview?.data_scope_options?.departments || [];
  const shops = overview?.data_scope_options?.shops || [];

  return (
    <div
      css={css`
        padding: 12px;
        border-radius: ${theme.borderRadius}px;
        border: 1px solid ${theme.colorBorderSecondary};
        background: ${theme.colorFillAlter};
      `}
    >
      <Typography.Text strong>销服数据范围（统一行级权限）</Typography.Text>
      <AntdSelect
        style={{ width: '100%', marginTop: 8 }}
        value={mode}
        onChange={val => {
          onModeChange(val as DataScopeMode);
          if (val !== 'DEPT' && val !== 'SHOP_LIST') {
            onValuesChange([]);
          }
        }}
        options={DATA_SCOPE_MODE_OPTIONS}
      />
      {mode === 'DEPT' && (
        <div style={{ marginTop: 8 }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            选择可见部门（自动按 shop_department_mapping 展开店铺）：
          </Typography.Text>
          <AntdSelect
            mode="multiple"
            style={{ width: '100%', marginTop: 4 }}
            placeholder="请选择一个或多个部门"
            value={values}
            onChange={vals => onValuesChange(vals)}
            options={departments.map(d => ({ value: d, label: d }))}
          />
        </div>
      )}
      {mode === 'SHOP_LIST' && (
        <div style={{ marginTop: 8 }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            选择白名单店铺（支持搜索店铺名、ID 或部门）：
          </Typography.Text>
          <AntdSelect
            mode="multiple"
            showSearch
            optionFilterProp="label"
            style={{ width: '100%', marginTop: 4 }}
            placeholder="请选择一个或多个店铺"
            value={values}
            onChange={vals => onValuesChange(vals)}
            options={shops.map(s => ({
              value: s.shop_id,
              label: s.department_label
                ? `[${s.department_label}] ${s.shop_name} (${s.shop_id})`
                : `${s.shop_name} (${s.shop_id})`,
            }))}
          />
        </div>
      )}
    </div>
  );
}

interface QuickCreateUserDrawerProps {
  open: boolean;
  overview: AccessOverview | null;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

export function QuickCreateUserDrawer({
  open,
  overview,
  onClose,
  onCreated,
}: QuickCreateUserDrawerProps) {
  const theme = useTheme();
  const { addDangerToast, addSuccessToast } = useToasts();
  const [displayName, setDisplayName] = useState('');
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(true);
  const [roleIds, setRoleIds] = useState<number[]>([]);
  const [scopeMode, setScopeMode] = useState<DataScopeMode>('SHOP_STAFF');
  const [scopeValues, setScopeValues] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdCredText, setCreatedCredText] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  const defaultRoleIds = useMemo(() => {
    const viewer = overview?.roles.find(r => r.name === '看板查看者');
    const profitPkg = overview?.roles.find(r => r.name === '看板-销服利润');
    if (viewer) {
      return profitPkg ? [viewer.id, profitPkg.id] : [viewer.id];
    }
    const gamma = overview?.roles.find(r => r.name === 'Gamma');
    return gamma ? [gamma.id] : [];
  }, [overview]);

  // 仅在抽屉由关闭变为打开时重置表单与凭证，避免创建后刷新 overview 清空刚展示的凭证
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setErrorMsg(null);
      setCreatedCredText(null);
      setDisplayName('');
      setLastName('');
      setFirstName('');
      setUsername('');
      setEmail('');
      setPassword(generateRandomPassword(12));
      setActive(true);
      setScopeMode('SHOP_STAFF');
      setScopeValues([]);
      setRoleIds(defaultRoleIds);
    }
    wasOpenRef.current = open;
  }, [open, defaultRoleIds]);

  useEffect(() => {
    if (open && roleIds.length === 0 && defaultRoleIds.length > 0) {
      setRoleIds(defaultRoleIds);
    }
  }, [open, roleIds.length, defaultRoleIds]);

  const handleDisplayNameChange = (val: string) => {
    setDisplayName(val);
    const split = splitChineseName(val);
    setLastName(split.lastName);
    setFirstName(split.firstName);
  };

  const handleSubmit = async () => {
    setErrorMsg(null);
    setCreatedCredText(null);
    const uname = username.trim();
    if (!displayName.trim() && (!lastName.trim() || !firstName.trim())) {
      setErrorMsg('请输入姓名');
      return;
    }
    if (!uname) {
      setErrorMsg('请输入登录用户名');
      return;
    }
    if (!password || password.length < 6) {
      setErrorMsg('初始密码长度至少为 6 位');
      return;
    }
    if (
      (scopeMode === 'DEPT' || scopeMode === 'SHOP_LIST') &&
      scopeValues.length === 0
    ) {
      setErrorMsg(
        scopeMode === 'DEPT'
          ? '按部门模式请至少选择一个部门'
          : '指定店铺模式请至少选择一个店铺',
      );
      return;
    }
    const targetRoleIds = roleIds.length > 0 ? roleIds : defaultRoleIds;
    setSubmitting(true);
    try {
      const res = await createAccessUser({
        username: uname,
        display_name: displayName.trim(),
        last_name: lastName.trim(),
        first_name: firstName.trim(),
        email: email.trim(),
        password,
        active,
        role_ids: targetRoleIds,
        data_scope: {
          scope_mode: scopeMode,
          scope_values: scopeValues,
          is_active: true,
        },
      });
      const u = res.user;
      const roleNames = u.roles.map(r => r.name).join(', ');
      setCreatedCredText(
        [
          `Superset 登录地址：${SUPERSET_LOGIN_URL}`,
          `用户名：${u.username}`,
          `初始密码：${password}`,
          `姓名：${getUserDisplayName(u)}`,
          `邮箱：${u.email}`,
          `角色：${roleNames}`,
          `状态：${u.active ? '已启用' : '已停用'}`,
        ].join('\n'),
      );
      addSuccessToast(`已创建用户 ${u.username}`);
      setDisplayName('');
      setLastName('');
      setFirstName('');
      setUsername('');
      setEmail('');
      setPassword(generateRandomPassword(12));
      await onCreated();
    } catch (err) {
      setErrorMsg(await extractApiError(err, '创建用户失败'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!createdCredText) return;
    const copied = await copyTextToClipboard(createdCredText);
    if (copied) {
      addSuccessToast('已复制账号信息到剪贴板');
    } else {
      addDangerToast('自动复制失败，请手动选中上方凭证文本复制');
    }
  };

  const roleOptions = useMemo(
    () =>
      (overview?.roles || []).map((r: AccessRole) => ({
        value: r.id,
        label:
          r.name === 'Gamma'
            ? `${r.name}（推荐默认）`
            : r.name === 'Admin'
              ? `${r.name}（高危系统管理员）`
              : r.name,
      })),
    [overview],
  );

  return (
    <Drawer
      title="快捷开号"
      width={500}
      open={open}
      onClose={onClose}
      footer={
        <Flex justify="flex-end" gap={8}>
          <Button buttonStyle="secondary" onClick={onClose}>
            关闭
          </Button>
          <Button
            buttonStyle="primary"
            loading={submitting}
            onClick={handleSubmit}
          >
            立即创建并分配权限
          </Button>
        </Flex>
      }
    >
      <Flex vertical gap={14}>
        {errorMsg && <Alert type="error" showIcon message={errorMsg} />}
        {createdCredText && (
          <Alert
            type="success"
            showIcon
            message={
              <Flex justify="space-between" align="center">
                <span>账号创建成功</span>
                <Button buttonStyle="link" size="small" onClick={handleCopy}>
                  一键复制凭证
                </Button>
              </Flex>
            }
            description={
              <pre
                css={css`
                  margin: 6px 0 0;
                  font-size: 12px;
                  white-space: pre-wrap;
                  font-family: ${theme.fontFamilyCode};
                `}
              >
                {createdCredText}
              </pre>
            }
          />
        )}

        <div>
          <Typography.Text strong>* 姓名（中文 2-4 字自动拆姓/名）</Typography.Text>
          <Input
            style={{ marginTop: 6 }}
            placeholder="例如：张三"
            value={displayName}
            onChange={e => handleDisplayNameChange(e.target.value)}
          />
        </div>

        <Flex gap={12}>
          <div style={{ flex: 1 }}>
            <Typography.Text type="secondary">姓（可微调）</Typography.Text>
            <Input
              style={{ marginTop: 4 }}
              value={lastName}
              onChange={e => setLastName(e.target.value)}
            />
          </div>
          <div style={{ flex: 1 }}>
            <Typography.Text type="secondary">名（可微调）</Typography.Text>
            <Input
              style={{ marginTop: 4 }}
              value={firstName}
              onChange={e => setFirstName(e.target.value)}
            />
          </div>
        </Flex>

        <div>
          <Typography.Text strong>* 登录用户名</Typography.Text>
          <Input
            style={{ marginTop: 6 }}
            placeholder="例如：zhangsan"
            value={username}
            onChange={e => setUsername(e.target.value)}
          />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            允许字母、数字、点、下划线、连字符或 @（2-64 位）
          </Typography.Text>
        </div>

        <div>
          <Typography.Text strong>邮箱（留空自动补全为 &lt;用户名&gt;@kakanuo.com）</Typography.Text>
          <Input
            style={{ marginTop: 6 }}
            placeholder="可选，留空自动生成"
            value={email}
            onChange={e => setEmail(e.target.value)}
          />
        </div>

        <div>
          <Typography.Text strong>* 初始密码（至少 6 位）</Typography.Text>
          <Flex gap={8} style={{ marginTop: 6 }}>
            <Input
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="输入密码或点击随机生成"
            />
            <Button
              buttonStyle="secondary"
              onClick={() => setPassword(generateRandomPassword(12))}
            >
              随机生成
            </Button>
          </Flex>
        </div>

        <div>
          <Typography.Text strong>初始角色（推荐：操作角色 + 看板包）</Typography.Text>
          <AntdSelect
            mode="multiple"
            style={{ width: '100%', marginTop: 6 }}
            placeholder="选择初始角色"
            optionFilterProp="label"
            value={roleIds}
            onChange={vals => setRoleIds(vals)}
            options={roleOptions}
          />
        </div>

        <DataScopeEditor
          mode={scopeMode}
          values={scopeValues}
          overview={overview}
          onModeChange={setScopeMode}
          onValuesChange={setScopeValues}
        />

        <Flex
          justify="space-between"
          align="center"
          css={css`
            padding: 10px 12px;
            border-radius: ${theme.borderRadius}px;
            border: 1px solid ${theme.colorBorderSecondary};
            background: ${theme.colorFillAlter};
          `}
        >
          <span>创建后立即启用该账号</span>
          <Switch checked={active} onChange={setActive} />
        </Flex>
      </Flex>
    </Drawer>
  );
}

interface EditUserDrawerProps {
  user: AccessUser | null;
  overview: AccessOverview | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function EditUserDrawer({
  user,
  overview,
  onClose,
  onSaved,
}: EditUserDrawerProps) {
  const theme = useTheme();
  const { addDangerToast, addSuccessToast } = useToasts();
  const [roleIds, setRoleIds] = useState<number[]>([]);
  const [active, setActive] = useState(true);
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [email, setEmail] = useState('');
  const [scopeMode, setScopeMode] = useState<DataScopeMode>('NONE');
  const [scopeValues, setScopeValues] = useState<string[]>([]);
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [resettingPwd, setResettingPwd] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pwdToast, setPwdToast] = useState<string | null>(null);
  const [pwdCopyText, setPwdCopyText] = useState<string | null>(null);
  const lastUserIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!user) {
      lastUserIdRef.current = null;
      return;
    }
    if (lastUserIdRef.current === user.id) {
      return;
    }
    lastUserIdRef.current = user.id;
    setRoleIds(user.role_ids);
    setActive(user.active);
    setLastName(user.last_name);
    setFirstName(user.first_name);
    setEmail(user.email);
    const curScope = overview?.data_scopes?.[user.username];
    if (curScope && curScope.is_active) {
      setScopeMode(curScope.scope_mode);
      setScopeValues(curScope.scope_values || []);
    } else {
      setScopeMode('NONE');
      setScopeValues([]);
    }
    setNewPassword('');
    setErrorMsg(null);
    setPwdToast(null);
    setPwdCopyText(null);
  }, [user, overview]);

  const previewUser = useMemo<AccessUser | null>(() => {
    if (!user) return null;
    return { ...user, role_ids: roleIds, active };
  }, [user, roleIds, active]);

  const effective = useMemo(() => {
    if (!previewUser || !overview) return null;
    return computeUserEffectivePermissions(previewUser, overview);
  }, [previewUser, overview]);

  const handleSave = async () => {
    if (!user) return;
    setErrorMsg(null);
    if (roleIds.length === 0) {
      setErrorMsg('请至少保留一个角色');
      return;
    }
    if (
      (scopeMode === 'DEPT' || scopeMode === 'SHOP_LIST') &&
      scopeValues.length === 0
    ) {
      setErrorMsg(
        scopeMode === 'DEPT'
          ? '按部门模式请至少选择一个部门'
          : '指定店铺模式请至少选择一个店铺',
      );
      return;
    }
    setSaving(true);
    try {
      await updateAccessUser(user.id, {
        role_ids: roleIds,
        active,
        last_name: lastName.trim(),
        first_name: firstName.trim(),
        email: email.trim(),
        data_scope: {
          scope_mode: scopeMode,
          scope_values: scopeValues,
          is_active: true,
        },
      });
      addSuccessToast(`已更新用户 ${user.username} 的权限与状态`);
      await onSaved();
      onClose();
    } catch (err) {
      setErrorMsg(await extractApiError(err, '保存用户信息失败'));
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async () => {
    if (!user) return;
    setErrorMsg(null);
    setPwdToast(null);
    setPwdCopyText(null);
    if (!newPassword || newPassword.length < 6) {
      setErrorMsg('新密码长度至少为 6 位');
      return;
    }
    setResettingPwd(true);
    try {
      await resetAccessUserPassword(user.id, newPassword);
      const copyStr = `Superset 密码已重置\n登录地址：${SUPERSET_LOGIN_URL}\n用户名：${user.username}\n新密码：${newPassword}`;
      const copied = await copyTextToClipboard(copyStr);
      setPwdCopyText(copyStr);
      setPwdToast(
        copied
          ? `密码已重置为：${newPassword}（已复制到剪贴板）`
          : `密码已重置为：${newPassword}`,
      );
      addSuccessToast(`已重置 ${user.username} 的密码`);
    } catch (err) {
      setErrorMsg(await extractApiError(err, '重置密码失败'));
    } finally {
      setResettingPwd(false);
    }
  };

  const handleCopyResetPwd = async () => {
    if (!pwdCopyText) return;
    const copied = await copyTextToClipboard(pwdCopyText);
    if (copied) {
      addSuccessToast('已复制新密码信息到剪贴板');
    } else {
      addDangerToast('自动复制失败，请手动复制上方密码');
    }
  };

  const fullDashboards =
    effective?.dashboardAccess.filter(d => d.status === 'full') || [];
  const partialDashboards =
    effective?.dashboardAccess.filter(d => d.status === 'partial') || [];

  return (
    <Drawer
      title={user ? `用户配权与透视：${user.username}` : '用户配权'}
      width={620}
      open={Boolean(user)}
      onClose={onClose}
      footer={
        <Flex justify="flex-end" gap={8}>
          <Button buttonStyle="secondary" onClick={onClose}>
            取消
          </Button>
          <Button
            buttonStyle="primary"
            loading={saving}
            onClick={handleSave}
          >
            保存角色与状态
          </Button>
        </Flex>
      }
    >
      {user && (
        <Flex vertical gap={16}>
          {errorMsg && <Alert type="error" showIcon message={errorMsg} />}
          {pwdToast && (
            <Alert
              type="success"
              showIcon
              message={
                <Flex justify="space-between" align="center" gap={8}>
                  <span>{pwdToast}</span>
                  {pwdCopyText && (
                    <Button
                      buttonStyle="link"
                      size="small"
                      onClick={handleCopyResetPwd}
                    >
                      一键复制新密码
                    </Button>
                  )}
                </Flex>
              }
            />
          )}

          <Flex gap={12}>
            <div style={{ flex: 1 }}>
              <Typography.Text type="secondary">姓</Typography.Text>
              <Input
                style={{ marginTop: 4 }}
                value={lastName}
                onChange={e => setLastName(e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <Typography.Text type="secondary">名</Typography.Text>
              <Input
                style={{ marginTop: 4 }}
                value={firstName}
                onChange={e => setFirstName(e.target.value)}
              />
            </div>
            <div style={{ flex: 2 }}>
              <Typography.Text type="secondary">邮箱</Typography.Text>
              <Input
                style={{ marginTop: 4 }}
                value={email}
                onChange={e => setEmail(e.target.value)}
              />
            </div>
          </Flex>

          <Flex
            justify="space-between"
            align="center"
            css={css`
              padding: 10px 12px;
              border-radius: ${theme.borderRadius}px;
              border: 1px solid ${theme.colorBorderSecondary};
              background: ${theme.colorFillAlter};
            `}
          >
            <Space>
              <span>账号启用状态（Active）</span>
              {user.id === overview?.current_user_id && (
                <Tag color="blue">当前登录账号</Tag>
              )}
            </Space>
            <Switch checked={active} onChange={setActive} />
          </Flex>

          <div>
            <Typography.Text strong>分配角色（操作角色 + 看板包，实时预览下方有效权限）</Typography.Text>
            <div
              css={css`
                margin-top: 8px;
                max-height: 210px;
                overflow-y: auto;
                padding: 8px 12px;
                border: 1px solid ${theme.colorBorderSecondary};
                border-radius: ${theme.borderRadius}px;
                background: ${theme.colorBgContainer};
              `}
            >
              <Checkbox.Group
                value={roleIds}
                onChange={vals => setRoleIds(vals as number[])}
                style={{ width: '100%' }}
              >
                <Flex vertical gap={6}>
                  {(overview?.roles || []).map(role => (
                    <Checkbox key={role.id} value={role.id}>
                      <Space size={6}>
                        <span>{role.name}</span>
                        {role.name.startsWith('看板-') && (
                          <Tag color="geekblue">看板包</Tag>
                        )}
                        {role.name === '看板查看者' && <Tag color="blue">推荐</Tag>}
                        {role.name === 'Admin' && (
                          <Tag color="orange">管理员</Tag>
                        )}
                        {role.rls_ids.length > 0 && (
                          <Tag>{role.rls_ids.length} 条 RLS</Tag>
                        )}
                      </Space>
                    </Checkbox>
                  ))}
                </Flex>
              </Checkbox.Group>
            </div>
          </div>

          <DataScopeEditor
            mode={scopeMode}
            values={scopeValues}
            overview={overview}
            onModeChange={setScopeMode}
            onValuesChange={setScopeValues}
          />
          {user && overview?.data_scopes?.[user.username] && (
            <Typography.Text type="secondary" style={{ fontSize: 12, marginTop: -10 }}>
              当前已保存策略：{formatDataScopeBadge(overview.data_scopes[user.username]).detail}
            </Typography.Text>
          )}

          <div
            css={css`
              padding: 12px;
              border-radius: ${theme.borderRadius}px;
              border: 1px solid ${theme.colorBorderSecondary};
              background: ${theme.colorFillAlter};
            `}
          >
            <Typography.Text strong>快捷重置密码</Typography.Text>
            <Flex gap={8} style={{ marginTop: 8 }}>
              <Input
                placeholder="输入新密码（至少 6 位）"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
              />
              <Button
                buttonStyle="secondary"
                onClick={() => setNewPassword(generateRandomPassword(12))}
              >
                随机生成
              </Button>
              <Button
                buttonStyle="primary"
                loading={resettingPwd}
                onClick={handleResetPassword}
              >
                执行重置
              </Button>
            </Flex>
          </div>

          {effective && (
            <div>
              <Flex align="center" gap={8} style={{ marginBottom: 8 }}>
                <Icons.LockOutlined />
                <Typography.Text strong>有效权限透视（按当前勾选实时计算）</Typography.Text>
              </Flex>
              <Collapse
                size="small"
                defaultActiveKey={['dashboards', 'rls']}
                items={[
                  {
                    key: 'dashboards',
                    label: `可见看板（完整 ${fullDashboards.length} 个 / 部分数据集 ${partialDashboards.length} 个）`,
                    children: (
                      <Flex wrap="wrap" gap={6}>
                        {effective.hasAllDataAccess ? (
                          <Tag color="gold">拥有全部看板与全量数据访问权限</Tag>
                        ) : fullDashboards.length === 0 &&
                          partialDashboards.length === 0 ? (
                          <Typography.Text type="secondary">
                            暂无可访问看板（请检查是否授予看板所需的数据集权限）
                          </Typography.Text>
                        ) : (
                          <>
                            {fullDashboards.map(item => (
                              <Tag key={item.dashboard.id} color="green">
                                {item.dashboard.dashboard_title}
                              </Tag>
                            ))}
                            {partialDashboards.map(item => (
                              <Tag key={item.dashboard.id} color="orange">
                                {item.dashboard.dashboard_title} ({item.grantedDatasets}/
                                {item.totalDatasets})
                              </Tag>
                            ))}
                          </>
                        )}
                      </Flex>
                    ),
                  },
                  {
                    key: 'datasets',
                    label: `可访问数据集（${effective.accessibleDatasets.length} 个）`,
                    children: (
                      <Flex wrap="wrap" gap={4}>
                        {effective.hasAllDataAccess ? (
                          <Tag color="gold">全库/全数据集访问</Tag>
                        ) : effective.accessibleDatasets.length === 0 ? (
                          <Typography.Text type="secondary">
                            未授予任何数据集权限
                          </Typography.Text>
                        ) : (
                          effective.accessibleDatasets.slice(0, 60).map(ds => (
                            <Tag key={ds.id}>
                              {ds.database_name}.{ds.table_name}
                            </Tag>
                          ))
                        )}
                        {!effective.hasAllDataAccess &&
                          effective.accessibleDatasets.length > 60 && (
                            <Typography.Text type="secondary">
                              等共 {effective.accessibleDatasets.length} 个数据集
                            </Typography.Text>
                          )}
                      </Flex>
                    ),
                  },
                  {
                    key: 'rls',
                    label: `命中的行级安全规则（${effective.effectiveRls.length} 条）`,
                    children:
                      effective.effectiveRls.length === 0 ? (
                        <Typography.Text type="secondary">
                          当前角色组合未命中任何 RLS 限制
                        </Typography.Text>
                      ) : (
                        <Flex vertical gap={8}>
                          {effective.effectiveRls.map(rule => (
                            <div
                              key={rule.id}
                              css={css`
                                padding: 8px 10px;
                                border-radius: 6px;
                                border: 1px solid ${theme.colorBorderSecondary};
                                background: ${theme.colorBgContainer};
                              `}
                            >
                              <Flex justify="space-between" align="center">
                                <Typography.Text strong>{rule.name}</Typography.Text>
                                <Tag
                                  color={
                                    rule.filter_type === 'Base' ? 'purple' : 'blue'
                                  }
                                >
                                  {rule.filter_type} · 绑定 {rule.table_ids.length} 张表
                                </Tag>
                              </Flex>
                              <pre
                                css={css`
                                  margin: 6px 0 0;
                                  font-size: 11px;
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
            </div>
          )}
        </Flex>
      )}
    </Drawer>
  );
}
