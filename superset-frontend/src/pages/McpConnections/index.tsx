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
import { FormEvent, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { SupersetClient } from '@superset-ui/core';
import { styled } from '@apache-superset/core/theme';
import { t } from '@apache-superset/core/translation';
import { Button, Input, Modal } from '@superset-ui/core/components';
import type { BootstrapUser } from 'src/types/bootstrapTypes';

type Connection = {
  id: string;
  label: string;
  status: 'active' | 'revoked' | 'expired';
  expires_at: number;
};

const endpoint = '/api/v1/mcp_connections/';
const CANONICAL_MCP_ORIGIN = 'https://superset.kakanuo.com';
const DIRECT_BEARER_MCP_URL = 'https://8.163.67.219/mcp';

export function resolveMcpConnectionUrl(
  loc: Pick<Location, 'protocol' | 'hostname' | 'port' | 'origin'>,
): {
  url: string;
  oauthUrl: string;
  isInsecureDirectIp: boolean;
} {
  const isLocal = loc.hostname === 'localhost' || loc.hostname === '127.0.0.1';
  if (isLocal) {
    const localUrl = new URL('/mcp', loc.origin).href;
    return {
      url: localUrl,
      oauthUrl: localUrl,
      isInsecureDirectIp: false,
    };
  }
  const isIpHost = /^(\d{1,3}\.){3}\d{1,3}$/.test(loc.hostname);
  const isInsecureDirectIp =
    loc.protocol === 'http:' && (isIpHost || loc.port === '8088');
  return {
    url: DIRECT_BEARER_MCP_URL,
    oauthUrl: `${CANONICAL_MCP_ORIGIN}/mcp`,
    isInsecureDirectIp,
  };
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below for HTTP or restricted Windows browsers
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
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

const Layout = styled.main`
  max-width: 1120px;
  margin: 0 auto;
  padding: 36px 24px 56px;
  color: ${({ theme }) => theme.colorText};

  h1,
  h2,
  h3,
  p {
    margin: 0;
  }
  h1 {
    margin: 14px 0 6px;
    font-size: 32px;
  }
  h2 {
    margin-bottom: 6px;
    font-size: 18px;
  }
  h3 {
    font-size: 15px;
  }
  p,
  .secondary {
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .setup {
    display: grid;
    grid-template-columns: minmax(0, 5fr) minmax(0, 3fr);
    gap: 16px;
    align-items: start;
    margin: 24px 0 16px;
  }

  section,
  aside {
    min-width: 0;
    padding: 20px;
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: ${({ theme }) => theme.borderRadiusLG}px;
  }

  aside,
  .receipt {
    background: ${({ theme }) => theme.colorPrimaryBg};
  }

  .fields {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(110px, 1fr);
    gap: 12px;
    margin: 16px 0;
  }

  label {
    display: grid;
    gap: 6px;
  }
  select {
    width: 100%;
    padding: 4px 10px;
    color: inherit;
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorder};
    border-radius: ${({ theme }) => theme.borderRadius}px;
  }
  :focus-visible {
    outline: 2px solid ${({ theme }) => theme.colorPrimary};
    outline-offset: 2px;
  }

  dl {
    margin: 12px 0;
  }
  dl div {
    display: flex;
    gap: 12px;
    margin: 6px 0;
  }
  dt {
    min-width: 66px;
    font-weight: 400;
  }
  dd {
    margin: 0;
  }
  .address {
    padding-top: 10px;
    border-top: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  }
  code {
    overflow-wrap: anywhere;
    font-size: 12px;
  }
  .actions {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin-top: 8px;
  }
  .receipt {
    margin-top: 16px;
    padding: 14px;
    border-radius: ${({ theme }) => theme.borderRadius}px;
  }
  .receipt p {
    margin: 5px 0;
  }
  .origin-warning {
    margin-top: 12px;
    padding: 10px 14px;
    border-radius: ${({ theme }) => theme.borderRadius}px;
    border: 1px solid ${({ theme }) => theme.colorWarningBorder};
    background: ${({ theme }) => theme.colorWarningBg};
    color: ${({ theme }) => theme.colorText};
    font-size: 13px;
    line-height: 1.6;
  }
  .config-preview {
    width: 100%;
    min-height: 156px;
    margin-top: 10px;
    padding: 10px 12px;
    font-family: ${({ theme }) => theme.fontFamilyCode};
    font-size: 12px;
    line-height: 1.5;
    color: ${({ theme }) => theme.colorText};
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorder};
    border-radius: ${({ theme }) => theme.borderRadius}px;
    resize: vertical;
    box-sizing: border-box;
  }
  .status-message {
    min-height: 22px;
    margin-top: 10px;
  }
  [role='alert'] {
    color: ${({ theme }) => theme.colorErrorText};
    margin-top: 8px;
  }

  .table-scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    min-width: 460px;
    border-collapse: collapse;
    margin-top: 12px;
    text-align: left;
  }
  th,
  td {
    padding: 9px 10px;
    border-top: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  }
  th {
    background: ${({ theme }) => theme.colorFillQuaternary};
    color: ${({ theme }) => theme.colorTextSecondary};
  }
  th:last-child,
  td:last-child {
    text-align: right;
  }
  td:first-child {
    overflow-wrap: anywhere;
  }
  tbody .active {
    color: ${({ theme }) => theme.colorSuccessText};
  }

  .sop-jump {
    margin-top: 10px;
    font-size: 13px;
  }
  .sop-jump a {
    color: ${({ theme }) => theme.colorPrimary};
  }

  .sop {
    margin-top: 16px;
  }
  .sop-subtitle {
    margin-top: 4px;
    font-size: 13px;
  }
  .sop-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
    margin-top: 14px;
  }
  .sop-card {
    padding: 16px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: ${({ theme }) => theme.borderRadius}px;
  }
  .sop-card-tag {
    display: inline-block;
    margin-bottom: 8px;
    padding: 2px 8px;
    font-size: 12px;
    font-weight: 500;
    color: ${({ theme }) => theme.colorPrimary};
    background: ${({ theme }) => theme.colorPrimaryBg};
    border-radius: 999px;
  }
  .sop-card h3 {
    margin-bottom: 8px;
  }
  .sop-card ol {
    margin: 0;
    padding-left: 18px;
    color: ${({ theme }) => theme.colorText};
    font-size: 13px;
    line-height: 1.75;
  }
  .sop-card li + li {
    margin-top: 4px;
  }
  .sop-note {
    margin-top: 10px;
    padding: 8px 10px;
    font-size: 12px;
    line-height: 1.6;
    color: ${({ theme }) => theme.colorTextSecondary};
    background: ${({ theme }) => theme.colorBgContainer};
    border-radius: ${({ theme }) => theme.borderRadiusSM}px;
  }
  .sop-faq {
    margin-top: 14px;
    padding: 12px 16px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: ${({ theme }) => theme.borderRadius}px;
  }
  .sop-faq summary {
    cursor: pointer;
    font-size: 14px;
    font-weight: 500;
    color: ${({ theme }) => theme.colorText};
  }
  .sop-faq ul {
    margin: 10px 0 0;
    padding-left: 18px;
    font-size: 13px;
    line-height: 1.75;
    color: ${({ theme }) => theme.colorText};
  }
  .sop-faq li + li {
    margin-top: 4px;
  }

  @media (max-width: 700px) {
    padding: 20px 16px;
    .setup,
    .fields,
    .sop-grid {
      grid-template-columns: 1fr;
    }
    h1 {
      font-size: 26px;
    }
  }
`;

export default function McpConnections() {
  const user = useSelector((state: { user: BootstrapUser }) => state.user);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [label, setLabel] = useState('');
  const [days, setDays] = useState(30);
  const [created, setCreated] = useState<{ id: string; token: string }>();
  const [showToken, setShowToken] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<Connection>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [available, setAvailable] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const { url, oauthUrl, isInsecureDirectIp } = resolveMcpConnectionUrl(
    window.location,
  );
  const date = new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
    dateStyle: 'medium',
  });

  useEffect(() => {
    const controller = new AbortController();
    SupersetClient.get({ endpoint, signal: controller.signal })
      .then(({ json }) => {
        setConnections((json as { result: Connection[] }).result);
        setAvailable(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t('Could not load connections. Refresh to retry.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    setSaving(true);
    try {
      const { json } = await SupersetClient.post({
        endpoint,
        jsonPayload: { label: label.trim(), days },
      });
      const { result, token } = json as { result: Connection; token: string };
      setConnections(previous => [result, ...previous]);
      setCreated({ id: result.id, token });
      setShowToken(false);
      setLabel('');
      setMessage(t('Connection created.'));
    } catch {
      setError(t('Could not create the connection. Try again.'));
    } finally {
      setSaving(false);
    }
  }

  async function revoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    setError('');
    setMessage('');
    try {
      await SupersetClient.delete({
        endpoint: endpoint + revokeTarget.id,
        parseMethod: 'raw',
      });
      setConnections(previous =>
        previous.map(item =>
          item.id === revokeTarget.id ? { ...item, status: 'revoked' } : item,
        ),
      );
      if (created?.id === revokeTarget.id) setCreated(undefined);
      setRevokeTarget(undefined);
      setMessage(t('Connection revoked.'));
    } catch {
      setError(t('Could not revoke the connection. Try again.'));
    } finally {
      setRevoking(false);
    }
  }

  async function copy(text: string) {
    setError('');
    setMessage('');
    const copied = await copyTextWithFallback(text);
    if (copied) {
      setMessage(t('Copied.'));
    } else {
      setError(
        '自动复制受限，请直接点击下方配置框按 Ctrl+C 手动复制，或点击「下载 mcp.json」。',
      );
    }
  }

  function downloadConfigFile(jsonText: string) {
    const blob = new Blob([`${jsonText}\n`], {
      type: 'application/json;charset=utf-8',
    });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = 'mcp.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
    setError('');
    setMessage('已下载 mcp.json，可直接覆盖或合并到客户端配置文件。');
  }

  const createdConfigJson = created
    ? JSON.stringify(
        {
          mcpServers: {
            superset: {
              url,
              headers: {
                Authorization: `Bearer ${created.token}`,
              },
            },
          },
        },
        null,
        2,
      )
    : '';

  const statusLabel = {
    active: t('Active'),
    expired: t('Expired'),
    revoked: t('Revoked'),
  };

  return (
    <Layout>
      <div className="secondary">{t('Personal settings')}</div>
      <h1>{t('Connect AI Assistant')}</h1>
      <p>{t('Query your Superset charts and data from your AI assistant.')}</p>
      {isInsecureDirectIp && (
        <div className="origin-warning" role="note">
          当前通过 IP/端口（<code>{window.location.origin}</code>
          ）访问，部分 Windows 浏览器会限制剪贴板且该端口不转发 MCP。建议改用正式域名{' '}
          <a href={`${CANONICAL_MCP_ORIGIN}/mcp-connections/`}>
            {CANONICAL_MCP_ORIGIN}/mcp-connections/
          </a>
          ；下方 MCP 连接地址已自动修正为 <code>{url}</code>。
        </div>
      )}

      <div className="setup">
        <section aria-labelledby="mcp-create">
          <h2 id="mcp-create">{t('New connection')}</h2>
          <form onSubmit={create}>
            <div className="fields">
              <label>
                {t('Connection name')}
                <Input
                  value={label}
                  onChange={event => setLabel(event.target.value)}
                  maxLength={32}
                  placeholder={t('e.g. Work computer')}
                  autoComplete="off"
                  required
                />
              </label>
              <label>
                {t('Expires in')}
                <select
                  value={days}
                  onChange={event => setDays(Number(event.target.value))}
                >
                  {[7, 30, 90, 180, 365].map(value => (
                    <option key={value} value={value}>
                      {t('%s days', value)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Button
              htmlType="submit"
              buttonStyle="primary"
              loading={saving}
              disabled={!available || !label.trim()}
            >
              {t('Create connection')}
            </Button>
          </form>
          {created && (
            <div className="receipt">
              <h3>{t('Connection created.')}</h3>
              <p>
                {t('Copy the configuration now. The token is shown only once.')}
              </p>
              <div className="actions">
                <code>{showToken ? created.token : '••••••••••••••••'}</code>
                <Button
                  buttonStyle="link"
                  aria-pressed={showToken}
                  onClick={() => setShowToken(previous => !previous)}
                >
                  {showToken ? t('Hide token') : t('Show token')}
                </Button>
              </div>
              <textarea
                className="config-preview"
                readOnly
                aria-label="MCP 连接配置 JSON"
                value={createdConfigJson}
                onFocus={event => event.currentTarget.select()}
                onClick={event => event.currentTarget.select()}
              />
              <div className="actions">
                <Button onClick={() => copy(createdConfigJson)}>
                  {t('Copy connection configuration')}
                </Button>
                <Button
                  buttonStyle="secondary"
                  onClick={() => downloadConfigFile(createdConfigJson)}
                >
                  下载 mcp.json
                </Button>
                <Button buttonStyle="link" onClick={() => copy(created.token)}>
                  {t('Copy token')}
                </Button>
                <Button
                  buttonStyle="link"
                  onClick={() => setCreated(undefined)}
                >
                  {t('Done')}
                </Button>
              </div>
            </div>
          )}
        </section>

        <aside aria-labelledby="mcp-identity">
          <h2 id="mcp-identity">{t('Identity and permissions')}</h2>
          <dl>
            <div>
              <dt>{t('Username')}</dt>
              <dd>{user?.username}</dd>
            </div>
            <div>
              <dt>{t('Roles')}</dt>
              <dd>{Object.keys(user?.roles ?? {}).join(', ')}</dd>
            </div>
            <div>
              <dt>{t('Data access')}</dt>
              <dd>{t('Uses your Superset permissions')}</dd>
            </div>
          </dl>
          <div className="address">
            <strong>个人令牌直连地址（WorkBuddy / Codex / Windows 推荐）</strong>
            <div className="actions">
              <code>{url}</code>
              <Button buttonStyle="link" onClick={() => copy(url)}>
                {t('Copy address')}
              </Button>
            </div>
            {oauthUrl !== url && (
              <>
                <strong style={{ display: 'block', marginTop: 10 }}>
                  OAuth 域名地址（ChatGPT 一键登录）
                </strong>
                <div className="actions">
                  <code>{oauthUrl}</code>
                  <Button buttonStyle="link" onClick={() => copy(oauthUrl)}>
                    复制 OAuth 地址
                  </Button>
                </div>
              </>
            )}
            <div className="sop-jump">
              <a href="#mcp-sop">查看接入指南（ChatGPT OAuth / 个人令牌 SOP）</a>
            </div>
          </div>
        </aside>
      </div>

      <section aria-labelledby="mcp-list">
        <h2 id="mcp-list">{t('My connections')}</h2>
        <p>
          {t(
            '%s active connections',
            connections.filter(item => item.status === 'active').length,
          )}
        </p>
        {loading && <p>{t('Loading...')}</p>}
        {available && connections.length === 0 && (
          <p>{t('Create a connection to get started.')}</p>
        )}
        {connections.length > 0 && (
          <div
            className="table-scroll"
            tabIndex={0}
            role="region"
            aria-label={t('My connections')}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">{t('Connection name')}</th>
                  <th scope="col">{t('Status')}</th>
                  <th scope="col">{t('Expiration date')}</th>
                  <th scope="col">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {connections.map(connection => (
                  <tr key={connection.id}>
                    <td>{connection.label}</td>
                    <td className={connection.status}>
                      {statusLabel[connection.status]}
                    </td>
                    <td>
                      {date.format(new Date(connection.expires_at * 1000))}
                    </td>
                    <td>
                      {connection.status === 'active' && (
                        <Button
                          buttonStyle="link"
                          danger
                          aria-label={t('Revoke %s', connection.label)}
                          onClick={() => {
                            setError('');
                            setRevokeTarget(connection);
                          }}
                        >
                          {t('Revoke')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sop" id="mcp-sop" aria-labelledby="mcp-sop-title">
        <h2 id="mcp-sop-title">接入指南（SOP）</h2>
        <p className="sop-subtitle">
          个人令牌客户端（WorkBuddy / Codex / Windows）推荐使用直连 HTTPS 地址{' '}
          <code>{url}</code>；ChatGPT OAuth 一键登录使用域名地址{' '}
          <code>{oauthUrl}</code>，两者均严格沿用您本人的 Superset
          角色与行级数据权限。
        </p>

        <div className="sop-grid">
          <div className="sop-card">
            <span className="sop-card-tag">方式一 · OAuth 一键登录</span>
            <h3>ChatGPT 等支持 OAuth 的客户端</h3>
            <ol>
              <li>
                进入客户端自定义 MCP / 插件设置，点击添加自定义 MCP 服务器。
              </li>
              <li>
                服务器 URL 填写 <code>{oauthUrl}</code>，身份验证选择{' '}
                <strong>OAuth</strong>（无需展开填写高级 OAuth 设置）。
              </li>
              <li>
                提交后会自动跳转至 Superset 授权页；使用本人账号登录并点击
                <strong>「同意授权」</strong>，跳回客户端即完成连接。
              </li>
            </ol>
            <div className="sop-note">
              无需在本页手动新建令牌；授权成功后会在上方「我的连接」自动生成{' '}
              <code>OAuth:xxx</code> 记录，可随时一键撤销。
            </div>
          </div>

          <div className="sop-card">
            <span className="sop-card-tag">方式二 · 个人令牌（Bearer）</span>
            <h3>Codex、WorkBuddy 及其他流式 HTTP 客户端</h3>
            <ol>
              <li>
                在上方「新建连接」输入名称并选择有效期，点击创建（令牌仅在创建时显示一次）。
              </li>
              <li>
                <strong>支持 JSON 配置的客户端</strong>：直接点
                <strong>「复制连接配置」</strong>粘贴即可。
              </li>
              <li>
                <strong>表单配置类客户端（如 Codex 桌面端）</strong>：类型选
                <strong>「流式 HTTP / Streamable HTTP」</strong>，URL 填{' '}
                <code>{url}</code>，在「标头 / Headers」添加键{' '}
                <code>Authorization</code>、值{' '}
                <code>Bearer &lt;粘贴令牌&gt;</code>（注意 <code>Bearer</code>{' '}
                后有一个英文空格）。
              </li>
            </ol>
            <div className="sop-note">
              注意：若客户端有「Bearer 令牌环境变量」输入框，请留空并填在
              「标头 / Headers」里，不要直接把令牌粘贴到环境变量名框中。Windows
              用户若客户端内无法直接粘贴，可点「下载 mcp.json」或用记事本打开{' '}
              <code>C:\Users\&lt;用户名&gt;\.workbuddy\mcp.json</code>{' '}
              覆盖保存（务必使用 <code>{url}</code>）。
            </div>
          </div>
        </div>

        <details className="sop-faq">
          <summary>常见问题、取数建议与安全说明（点击展开）</summary>
          <ul>
            <li>
              <strong>浏览器直接打开接入地址报 405</strong>：正常现象，
              <code>{url}</code> 是 AI 客户端协议接口，不能用浏览器直接访问。
            </li>
            <li>
              <strong>开了代理/梯子后连接超时或报 SSL 错误</strong>
              ：请在代理软件中将 <code>8.163.67.219</code> 与{' '}
              <code>superset.kakanuo.com</code>{' '}
              加入直连 / 绕过代理（DIRECT）规则后重试。
            </li>
            <li>
              <strong>查宽表明细提示数据过大或耗时较长</strong>
              ：请在提问中明确月份、项目部或店铺筛选条件，或让 AI
              仅选取所需的核心指标列分批拉取。
            </li>
            <li>
              <strong>安全与撤销</strong>
              ：个人令牌等同于您的账号数据权限，请勿发给他人或群聊；换设备、不再使用或怀疑泄露时，在上方「我的连接」点击对应记录的
              <strong>「撤销」</strong>即可立即失效（OAuth
              刷新凭证也会同步失效）。
            </li>
          </ul>
        </details>
      </section>

      <div className="status-message" role="status">
        {message}
      </div>
      {error && !revokeTarget && <div role="alert">{error}</div>}
      {revokeTarget && (
        <Modal
          show
          title={t('Revoke connection')}
          onHide={() => setRevokeTarget(undefined)}
          footer={
            <>
              <Button
                onClick={() => setRevokeTarget(undefined)}
                disabled={revoking}
              >
                {t('Cancel')}
              </Button>
              <Button
                buttonStyle="primary"
                danger
                onClick={revoke}
                loading={revoking}
              >
                {t('Revoke connection')}
              </Button>
            </>
          }
        >
          <p>
            {t(
              '%s will lose access through this connection.',
              revokeTarget.label,
            )}
          </p>
          {error && <div role="alert">{error}</div>}
        </Modal>
      )}
    </Layout>
  );
}
