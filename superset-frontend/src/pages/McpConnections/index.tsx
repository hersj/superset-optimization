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
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { SupersetClient } from '@superset-ui/core';
import { styled } from '@apache-superset/core/theme';
import { Button, Input, Modal } from '@superset-ui/core/components';
import SubMenu from 'src/features/home/SubMenu';
import { useToasts } from 'src/components/MessageToasts/withToasts';
import type { BootstrapUser } from 'src/types/bootstrapTypes';

type Connection = {
  id: string;
  label: string;
  status: 'active' | 'revoked' | 'expired';
  expires_at: number;
};

type ClientGuideKey = 'workbuddy' | 'chatgpt' | 'codex';

const endpoint = '/api/v1/mcp_connections/';
const CANONICAL_MCP_ORIGIN = 'https://superset.kakanuo.com';
const DIRECT_BEARER_MCP_URL = 'https://8.163.67.219/mcp';
const QUICK_LABEL_PRESETS = ['WorkBuddy', '公司电脑', 'Codex'];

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

const PageBody = styled.div`
  max-width: 1120px;
  margin: 0 auto;
  padding: 4px 24px 56px;
  color: ${({ theme }) => theme.colorText};
  display: flex;
  flex-direction: column;
  gap: 16px;

  h2,
  h3,
  p {
    margin: 0;
  }

  code {
    font-family: ${({ theme }) => theme.fontFamilyCode};
    font-size: 12px;
    padding: 1px 5px;
    border-radius: 4px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    color: ${({ theme }) => theme.colorText};
    overflow-wrap: anywhere;
  }

  .page-intro {
    font-size: 13px;
    line-height: 1.6;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .notice-bar {
    padding: 10px 14px;
    border-radius: 6px;
    font-size: 13px;
    line-height: 1.6;
  }

  .notice-bar.warn {
    background: ${({ theme }) => theme.colorWarningBg};
    border: 1px solid ${({ theme }) => theme.colorWarningBorder};
    color: ${({ theme }) => theme.colorText};
  }

  .notice-bar.error {
    background: ${({ theme }) => theme.colorErrorBg};
    border: 1px solid ${({ theme }) => theme.colorErrorBorder};
    color: ${({ theme }) => theme.colorErrorText};
  }

  /* Native flat panel */
  .panel {
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 8px;
    overflow: hidden;
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 20px;
    border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  }

  .panel-header h2 {
    font-size: 15px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorText};
  }

  .panel-meta {
    font-size: 12.5px;
    color: ${({ theme }) => theme.colorTextTertiary};
  }

  .panel-body {
    padding: 20px;
  }

  /* Split Setup Panel */
  .split-panel {
    display: grid;
    grid-template-columns: minmax(0, 1.5fr) minmax(300px, 1fr);
  }

  .split-left {
    padding: 20px 24px;
    border-right: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    min-width: 0;
  }

  .split-right {
    padding: 20px 24px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .section-title {
    font-size: 15px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorText};
    margin-bottom: 4px;
  }

  .section-desc {
    font-size: 12.5px;
    color: ${({ theme }) => theme.colorTextSecondary};
    margin-bottom: 16px;
    line-height: 1.5;
  }

  .form-row {
    display: grid;
    grid-template-columns: minmax(0, 1.8fr) minmax(130px, 1fr);
    gap: 12px;
    margin-bottom: 10px;
  }

  .field-label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 500;
    color: ${({ theme }) => theme.colorText};
  }

  select.days-select {
    width: 100%;
    height: 32px;
    padding: 4px 10px;
    font-size: 13px;
    color: ${({ theme }) => theme.colorText};
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorder};
    border-radius: ${({ theme }) => theme.borderRadius}px;
  }

  .preset-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 16px;
    font-size: 12px;
    color: ${({ theme }) => theme.colorTextTertiary};
  }

  .preset-btn {
    border: 0;
    background: transparent;
    padding: 0;
    font-size: 12px;
    color: ${({ theme }) => theme.colorPrimaryText};
    cursor: pointer;
  }

  .preset-btn:hover {
    text-decoration: underline;
  }

  /* Receipt block (restrained enterprise style) */
  .receipt {
    margin-top: 18px;
    padding: 14px 16px;
    border-radius: 6px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-left: 3px solid ${({ theme }) => theme.colorSuccess};
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .receipt-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .receipt-title {
    font-size: 13.5px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorText};
  }

  .receipt-hint {
    font-size: 12px;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .code-box {
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 6px;
    background: ${({ theme }) => theme.colorBgContainer};
    overflow: hidden;
  }

  .code-box-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 6px 12px;
    border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    background: ${({ theme }) => theme.colorFillQuaternary};
    font-size: 12px;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .config-preview {
    width: 100%;
    min-height: 196px;
    padding: 10px 12px;
    font-family: ${({ theme }) => theme.fontFamilyCode};
    font-size: 12px;
    line-height: 1.55;
    color: ${({ theme }) => theme.colorText};
    background: transparent;
    border: 0;
    outline: none;
    resize: vertical;
    box-sizing: border-box;
    display: block;
    white-space: pre;
    overflow-x: auto;
  }

  /* Right identity & endpoints list */
  .meta-list {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .meta-row {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    gap: 8px;
    align-items: baseline;
    font-size: 13px;
  }

  .meta-row dt {
    color: ${({ theme }) => theme.colorTextSecondary};
    font-weight: 400;
  }

  .meta-row dd {
    margin: 0;
    color: ${({ theme }) => theme.colorText};
    word-break: break-word;
  }

  .role-list {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .role-tag {
    display: inline-block;
    padding: 1px 7px;
    border-radius: 4px;
    font-size: 12px;
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    color: ${({ theme }) => theme.colorText};
  }

  .divider {
    height: 1px;
    background: ${({ theme }) => theme.colorBorderSecondary};
  }

  .endpoint-group {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .endpoint-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .endpoint-label {
    font-size: 12px;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .endpoint-value {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  /* Clean Underline Tabs for Client Guide */
  .tab-bar {
    display: flex;
    align-items: center;
    gap: 24px;
    padding: 0 20px;
    border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    overflow-x: auto;
  }

  .tab-btn {
    border: 0;
    border-bottom: 2px solid transparent;
    background: transparent;
    padding: 12px 2px;
    font-size: 13.5px;
    font-weight: 500;
    color: ${({ theme }) => theme.colorTextSecondary};
    cursor: pointer;
    white-space: nowrap;
    margin-bottom: -1px;
    transition: color 0.14s ease, border-color 0.14s ease;
  }

  .tab-btn:hover {
    color: ${({ theme }) => theme.colorText};
  }

  .tab-btn.active {
    color: ${({ theme }) => theme.colorPrimary};
    border-bottom-color: ${({ theme }) => theme.colorPrimary};
    font-weight: 600;
  }

  .guide-body {
    padding: 18px 20px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .guide-steps {
    margin: 0;
    padding-left: 20px;
    font-size: 13px;
    line-height: 1.85;
    color: ${({ theme }) => theme.colorText};
  }

  .guide-steps li + li {
    margin-top: 4px;
  }

  .guide-note {
    padding: 8px 12px;
    border-left: 3px solid ${({ theme }) => theme.colorBorder};
    background: ${({ theme }) => theme.colorFillQuaternary};
    font-size: 12.5px;
    line-height: 1.6;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .guide-note.important {
    border-left-color: ${({ theme }) => theme.colorWarning};
  }

  .inline-copy-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 8px 12px;
    border-radius: 6px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    font-size: 12.5px;
  }

  /* Native compact tables (Codex mapping & My Connections) */
  .table-scroll {
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;
  }

  th,
  td {
    padding: 10px 16px;
    font-size: 13px;
    border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  }

  tbody tr:last-child td {
    border-bottom: 0;
  }

  th {
    background: ${({ theme }) => theme.colorFillQuaternary};
    color: ${({ theme }) => theme.colorTextSecondary};
    font-size: 12px;
    font-weight: 600;
  }

  .conn-table th:last-child,
  .conn-table td:last-child {
    text-align: right;
  }

  .conn-table tbody tr:hover td {
    background: ${({ theme }) => theme.colorFillAlter};
  }

  .codex-kv-table {
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 6px;
    overflow: hidden;
  }

  .codex-kv-table td:first-child {
    width: 190px;
    color: ${({ theme }) => theme.colorTextSecondary};
    background: ${({ theme }) => theme.colorFillQuaternary};
    font-weight: 500;
  }

  .codex-kv-table td:last-child {
    width: 130px;
    text-align: right;
  }

  .warn-text {
    color: ${({ theme }) => theme.colorErrorText};
    font-weight: 600;
  }

  .status-text {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
  }

  .status-text::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
  }

  .status-text.active::before {
    background: ${({ theme }) => theme.colorSuccess};
  }
  .status-text.revoked {
    color: ${({ theme }) => theme.colorTextSecondary};
  }
  .status-text.revoked::before {
    background: ${({ theme }) => theme.colorError};
  }
  .status-text.expired {
    color: ${({ theme }) => theme.colorTextTertiary};
  }
  .status-text.expired::before {
    background: ${({ theme }) => theme.colorTextTertiary};
  }

  .empty-row {
    padding: 24px 20px;
    text-align: center;
    font-size: 13px;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  /* Plain FAQ Accordion */
  .faq-details {
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 8px;
    padding: 13px 20px;
  }

  .faq-details summary {
    cursor: pointer;
    font-size: 13.5px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorText};
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .faq-details summary::-webkit-details-marker {
    display: none;
  }

  .faq-list {
    margin: 12px 0 0;
    padding: 12px 0 0 18px;
    border-top: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    font-size: 13px;
    line-height: 1.75;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .faq-list li + li {
    margin-top: 6px;
  }

  .faq-list strong {
    color: ${({ theme }) => theme.colorText};
    font-weight: 600;
  }

  @media (max-width: 860px) {
    .split-panel {
      grid-template-columns: 1fr;
    }
    .split-left {
      border-right: 0;
      border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    }
  }

  @media (max-width: 600px) {
    padding: 4px 14px 40px;
    .form-row {
      grid-template-columns: 1fr;
    }
  }
`;

export default function McpConnections() {
  const user = useSelector((state: { user: BootstrapUser }) => state.user);
  const { addSuccessToast, addDangerToast } = useToasts();
  const [activeClient, setActiveClient] = useState<ClientGuideKey>('workbuddy');
  const [connections, setConnections] = useState<Connection[]>([]);
  const [label, setLabel] = useState('');
  const [days, setDays] = useState(90);
  const [created, setCreated] = useState<{ id: string; token: string }>();
  const [maskTokenInPreview, setMaskTokenInPreview] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<Connection>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [available, setAvailable] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [faqOpen, setFaqOpen] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const { url, oauthUrl, isInsecureDirectIp } = resolveMcpConnectionUrl(
    window.location,
  );
  const dateFmt = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });

  useEffect(
    () => () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    SupersetClient.get({ endpoint, signal: controller.signal })
      .then(({ json }) => {
        setConnections((json as { result: Connection[] }).result);
        setAvailable(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('加载连接列表失败，请刷新页面重试。');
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
    setSaving(true);
    try {
      const { json } = await SupersetClient.post({
        endpoint,
        jsonPayload: { label: label.trim(), days },
      });
      const { result, token } = json as { result: Connection; token: string };
      setConnections(previous => [result, ...previous]);
      setCreated({ id: result.id, token });
      setMaskTokenInPreview(false);
      setLabel('');
      addSuccessToast('连接已创建，请立即复制或下载配置');
    } catch {
      setError('创建连接失败，请稍后重试。');
    } finally {
      setSaving(false);
    }
  }

  async function revoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    setError('');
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
      addSuccessToast(`已撤销连接「${revokeTarget.label}」`);
      setRevokeTarget(undefined);
    } catch {
      setError('撤销连接失败，请稍后重试。');
    } finally {
      setRevoking(false);
    }
  }

  async function copy(text: string, key: string, toastText: string) {
    setError('');
    const copied = await copyTextWithFallback(text);
    if (copied) {
      setCopiedKey(key);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 2000);
      addSuccessToast(toastText);
    } else {
      const fallbackMsg =
        '浏览器限制自动复制，请直接点击配置框按 Ctrl+C 手动复制，或点击「下载 mcp.json」。';
      setError(fallbackMsg);
      addDangerToast(fallbackMsg);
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
    addSuccessToast('已下载 mcp.json');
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

  const previewJson = created
    ? JSON.stringify(
        {
          mcpServers: {
            superset: {
              url,
              headers: {
                Authorization: maskTokenInPreview
                  ? 'Bearer ••••••••••••••••••••'
                  : `Bearer ${created.token}`,
              },
            },
          },
        },
        null,
        2,
      )
    : '';

  const activeCount = connections.filter(item => item.status === 'active').length;
  const roleNames = Object.keys(user?.roles ?? {});

  const statusLabel: Record<Connection['status'], string> = {
    active: '使用中',
    expired: '已过期',
    revoked: '已撤销',
  };

  return (
    <>
      <SubMenu name="AI 助手接入" />

      <PageBody>
        <p className="page-intro">
          通过 MCP 协议将 Superset 看板数据接入 WorkBuddy、ChatGPT、Codex
          等客户端，所有查询严格沿用当前账号的角色与行级数据权限。
        </p>

        {isInsecureDirectIp && (
          <div className="notice-bar warn" role="note">
            当前通过非加密地址（<code>{window.location.origin}</code>
            ）访问，建议平时使用{' '}
            <a href={`${CANONICAL_MCP_ORIGIN}/mcp-connections/`}>
              {CANONICAL_MCP_ORIGIN}/mcp-connections/
            </a>
            ；下方生成的配置已自动使用稳定 HTTPS 直连地址 <code>{url}</code>。
          </div>
        )}

        {error && !revokeTarget && (
          <div className="notice-bar error" role="alert">
            {error}
          </div>
        )}

        {/* Panel 1: Create Token + Account & Endpoints */}
        <section className="panel split-panel" aria-label="个人令牌与接入地址">
          <div className="split-left">
            <h2 className="section-title">新建个人令牌</h2>
            <p className="section-desc">
              适用于 WorkBuddy、Cursor、Codex 等客户端（使用 ChatGPT OAuth
              登录无需在此新建令牌）。
            </p>

            <form onSubmit={create}>
              <div className="form-row">
                <label className="field-label">
                  <span>连接名称</span>
                  <Input
                    aria-label="连接名称"
                    value={label}
                    onChange={event => setLabel(event.target.value)}
                    maxLength={32}
                    placeholder="例如：公司电脑 / WorkBuddy"
                    autoComplete="off"
                    required
                  />
                </label>
                <label className="field-label">
                  <span>有效期</span>
                  <select
                    aria-label="有效期"
                    className="days-select"
                    value={days}
                    onChange={event => setDays(Number(event.target.value))}
                  >
                    {[
                      { value: 30, text: '30 天' },
                      { value: 90, text: '90 天（推荐）' },
                      { value: 180, text: '180 天' },
                      { value: 365, text: '365 天' },
                    ].map(option => (
                      <option key={option.value} value={option.value}>
                        {option.text}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="preset-bar">
                <span>常用名称：</span>
                {QUICK_LABEL_PRESETS.map(preset => (
                  <button
                    key={preset}
                    type="button"
                    className="preset-btn"
                    onClick={() => setLabel(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <Button
                htmlType="submit"
                buttonStyle="primary"
                loading={saving}
                disabled={!available || !label.trim()}
              >
                创建连接
              </Button>
            </form>

            {created && (
              <div className="receipt" aria-live="polite">
                <div className="receipt-head">
                  <span className="receipt-title">连接已创建</span>
                  <span className="receipt-hint">
                    令牌仅本次明文展示，收起或刷新后不可再次查看
                  </span>
                </div>

                <div className="actions">
                  <Button
                    buttonStyle="primary"
                    size="small"
                    onClick={() =>
                      copy(
                        createdConfigJson,
                        'receipt-json',
                        '已复制 JSON 配置',
                      )
                    }
                  >
                    {copiedKey === 'receipt-json' ? '已复制 JSON' : '复制 JSON 配置'}
                  </Button>
                  <Button
                    buttonStyle="secondary"
                    size="small"
                    onClick={() => downloadConfigFile(createdConfigJson)}
                  >
                    下载 mcp.json
                  </Button>
                  <Button
                    buttonStyle="secondary"
                    size="small"
                    onClick={() =>
                      copy(
                        `Bearer ${created.token}`,
                        'receipt-auth',
                        '已复制 Authorization 标头值',
                      )
                    }
                  >
                    {copiedKey === 'receipt-auth'
                      ? '已复制标头值'
                      : '复制 Authorization 标头值'}
                  </Button>
                  <Button
                    buttonStyle="link"
                    size="small"
                    onClick={() =>
                      copy(created.token, 'receipt-token', '已复制令牌')
                    }
                  >
                    {copiedKey === 'receipt-token' ? '已复制' : '仅复制令牌'}
                  </Button>
                </div>

                <div className="code-box">
                  <div className="code-box-bar">
                    <span>mcp.json（点击内容自动全选）</span>
                    <div className="actions">
                      <Button
                        buttonStyle="link"
                        size="small"
                        aria-pressed={!maskTokenInPreview}
                        onClick={() => setMaskTokenInPreview(prev => !prev)}
                      >
                        {maskTokenInPreview ? '显示令牌' : '隐藏令牌'}
                      </Button>
                      <Button
                        buttonStyle="link"
                        size="small"
                        onClick={() => setCreated(undefined)}
                      >
                        收起
                      </Button>
                    </div>
                  </div>
                  <textarea
                    className="config-preview"
                    readOnly
                    aria-label="MCP 连接配置 JSON"
                    value={previewJson}
                    onFocus={event => event.currentTarget.select()}
                    onClick={event => event.currentTarget.select()}
                  />
                </div>
              </div>
            )}
          </div>

          <aside className="split-right" aria-label="账号权限与接入地址">
            <div>
              <h2 className="section-title" style={{ marginBottom: 12 }}>
                账号与权限
              </h2>
              <dl className="meta-list">
                <div className="meta-row">
                  <dt>当前账号</dt>
                  <dd>
                    <strong>{user?.username || '-'}</strong>
                  </dd>
                </div>
                <div className="meta-row">
                  <dt>所属角色</dt>
                  <dd>
                    <div className="role-list">
                      {roleNames.length === 0 ? (
                        <span className="role-tag">默认角色</span>
                      ) : (
                        roleNames.map(role => (
                          <span key={role} className="role-tag">
                            {role}
                          </span>
                        ))
                      )}
                    </div>
                  </dd>
                </div>
                <div className="meta-row">
                  <dt>数据范围</dt>
                  <dd>与您在 Superset 的看板及店铺权限一致</dd>
                </div>
              </dl>
            </div>

            <div className="divider" />

            <div className="endpoint-group">
              <h2 className="section-title" style={{ marginBottom: 2 }}>
                接入地址
              </h2>
              <div className="endpoint-item">
                <span className="endpoint-label">
                  个人令牌直连（WorkBuddy / Codex / Windows）
                </span>
                <div className="endpoint-value">
                  <code>{url}</code>
                  <Button
                    buttonStyle="link"
                    size="small"
                    onClick={() => copy(url, 'aside-bearer', '已复制直连地址')}
                  >
                    {copiedKey === 'aside-bearer' ? '已复制' : '复制'}
                  </Button>
                </div>
              </div>

              {oauthUrl !== url && (
                <div className="endpoint-item">
                  <span className="endpoint-label">
                    OAuth 登录地址（ChatGPT）
                  </span>
                  <div className="endpoint-value">
                    <code>{oauthUrl}</code>
                    <Button
                      buttonStyle="link"
                      size="small"
                      onClick={() =>
                        copy(oauthUrl, 'aside-oauth', '已复制 OAuth 地址')
                      }
                    >
                      {copiedKey === 'aside-oauth' ? '已复制' : '复制'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </section>

        {/* Panel 2: Client Setup Instructions (Clean Underline Tabs) */}
        <section className="panel" aria-labelledby="mcp-guide-title">
          <div className="panel-header">
            <h2 id="mcp-guide-title">客户端配置说明</h2>
            <span className="panel-meta">按您使用的客户端切换查看</span>
          </div>

          <div className="tab-bar" role="tablist" aria-label="客户端类型">
            <button
              type="button"
              role="tab"
              aria-selected={activeClient === 'workbuddy'}
              className={`tab-btn ${activeClient === 'workbuddy' ? 'active' : ''}`}
              onClick={() => setActiveClient('workbuddy')}
            >
              WorkBuddy / Cursor / Cherry
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeClient === 'chatgpt'}
              className={`tab-btn ${activeClient === 'chatgpt' ? 'active' : ''}`}
              onClick={() => setActiveClient('chatgpt')}
            >
              ChatGPT（OAuth）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeClient === 'codex'}
              className={`tab-btn ${activeClient === 'codex' ? 'active' : ''}`}
              onClick={() => setActiveClient('codex')}
            >
              Codex 桌面端
            </button>
          </div>

          {activeClient === 'workbuddy' && (
            <div className="guide-body" role="tabpanel">
              <ol className="guide-steps">
                <li>
                  在上方「新建个人令牌」填写名称并点击
                  <strong>创建连接</strong>。
                </li>
                <li>
                  点击<strong>复制 JSON 配置</strong>；若客户端内不方便粘贴，可直接点击
                  <strong>下载 mcp.json</strong>。
                </li>
                <li>
                  打开 WorkBuddy「MCP 服务管理」（或用记事本打开{' '}
                  <code>C:\Users\&lt;用户名&gt;\.workbuddy\mcp.json</code>
                  ），清空原有内容后整段粘贴保存即可。
                </li>
              </ol>
              <div className="guide-note important">
                直接粘贴官方生成的 JSON 配置即可，请勿让 AI
                在本机自建脚本或尝试直连数据库；生成的直连地址{' '}
                <code>{url}</code> 已适配公司 Windows 环境。
              </div>
            </div>
          )}

          {activeClient === 'chatgpt' && (
            <div className="guide-body" role="tabpanel">
              <div className="inline-copy-bar">
                <span>
                  ChatGPT 走 OAuth 一键登录，
                  <strong>无需在上方新建令牌</strong>。服务器 URL：
                  <code>{oauthUrl}</code>
                </span>
                <Button
                  buttonStyle="secondary"
                  size="small"
                  onClick={() =>
                    copy(oauthUrl, 'guide-oauth', '已复制 OAuth 地址')
                  }
                >
                  {copiedKey === 'guide-oauth' ? '已复制' : '复制地址'}
                </Button>
              </div>
              <ol className="guide-steps">
                <li>在 ChatGPT 设置中点击添加自定义 MCP 服务器。</li>
                <li>
                  服务器 URL 填写 <code>{oauthUrl}</code>，身份验证选择{' '}
                  <strong>OAuth</strong>（高级设置保持默认留空）。
                </li>
                <li>
                  提交后跳转至 Superset 登录页，输入本人账号并点击
                  <strong>同意授权</strong>，返回 ChatGPT 即连接完成。
                </li>
              </ol>
            </div>
          )}

          {activeClient === 'codex' && (
            <div className="guide-body" role="tabpanel">
              <div className="table-scroll codex-kv-table">
                <table>
                  <tbody>
                    <tr>
                      <td>类型（Transport）</td>
                      <td>
                        选择 <strong>流式 HTTP / Streamable HTTP</strong>
                      </td>
                      <td />
                    </tr>
                    <tr>
                      <td>URL</td>
                      <td>
                        <code>{url}</code>
                      </td>
                      <td>
                        <Button
                          buttonStyle="link"
                          size="small"
                          onClick={() => copy(url, 'codex-url', '已复制 URL')}
                        >
                          {copiedKey === 'codex-url' ? '已复制' : '复制'}
                        </Button>
                      </td>
                    </tr>
                    <tr>
                      <td>Bearer 令牌环境变量</td>
                      <td>
                        <span className="warn-text">留空不填</span>
                        （不要把令牌粘在此输入框）
                      </td>
                      <td />
                    </tr>
                    <tr>
                      <td>标头（Headers）键</td>
                      <td>
                        <code>Authorization</code>
                      </td>
                      <td>
                        <Button
                          buttonStyle="link"
                          size="small"
                          onClick={() =>
                            copy('Authorization', 'codex-key', '已复制标头键')
                          }
                        >
                          {copiedKey === 'codex-key' ? '已复制' : '复制'}
                        </Button>
                      </td>
                    </tr>
                    <tr>
                      <td>标头（Headers）值</td>
                      <td>
                        <code>
                          {created
                            ? 'Bearer sfmcp_••••••（已在上方生成）'
                            : 'Bearer <上方创建的个人令牌>'}
                        </code>
                      </td>
                      <td>
                        {created ? (
                          <Button
                            buttonStyle="link"
                            size="small"
                            onClick={() =>
                              copy(
                                `Bearer ${created.token}`,
                                'codex-val',
                                '已复制 Authorization 标头值',
                              )
                            }
                          >
                            {copiedKey === 'codex-val' ? '已复制' : '复制值'}
                          </Button>
                        ) : (
                          <span className="panel-meta">先创建令牌</span>
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="guide-note">
                创建令牌后请直接点击上方「复制 Authorization 标头值」，已自动拼接{' '}
                <code>Bearer </code> 空格前缀，避免手写拼错。
              </div>
            </div>
          )}
        </section>

        {/* Panel 3: My Connections */}
        <section className="panel" aria-labelledby="mcp-list">
          <div className="panel-header">
            <h2 id="mcp-list">我的连接</h2>
            <span className="panel-meta">
              共 {connections.length} 条 · {activeCount} 个使用中
            </span>
          </div>

          {loading && <div className="empty-row">正在加载连接列表...</div>}

          {!loading && available && connections.length === 0 && (
            <div className="empty-row">
              暂无连接记录。在上方创建个人令牌或通过 ChatGPT OAuth
              登录后会显示在此处。
            </div>
          )}

          {!loading && connections.length > 0 && (
            <div
              className="table-scroll"
              tabIndex={0}
              role="region"
              aria-label="我的连接"
            >
              <table className="conn-table">
                <thead>
                  <tr>
                    <th scope="col">连接名称</th>
                    <th scope="col">状态</th>
                    <th scope="col">到期时间</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {connections.map(connection => (
                    <tr key={connection.id}>
                      <td>{connection.label}</td>
                      <td>
                        <span className={`status-text ${connection.status}`}>
                          {statusLabel[connection.status]}
                        </span>
                      </td>
                      <td>
                        {dateFmt.format(new Date(connection.expires_at * 1000))}
                      </td>
                      <td>
                        {connection.status === 'active' ? (
                          <Button
                            buttonStyle="link"
                            danger
                            size="small"
                            aria-label={`撤销 ${connection.label}`}
                            onClick={() => {
                              setError('');
                              setRevokeTarget(connection);
                            }}
                          >
                            撤销
                          </Button>
                        ) : (
                          <span className="panel-meta">-</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Bottom: Clean FAQ */}
        <details
          className="faq-details"
          open={faqOpen}
          onToggle={event => setFaqOpen(event.currentTarget.open)}
        >
          <summary aria-expanded={faqOpen}>
            <span>常见问题与安全说明</span>
            <span className="panel-meta">{faqOpen ? '收起' : '展开'}</span>
          </summary>
          <ul className="faq-list">
            <li>
              <strong>浏览器直接打开接入地址报 405</strong>：正常现象，
              <code>{url}</code> 与 <code>{oauthUrl}</code> 仅供 AI
              客户端调用，无需用浏览器直接打开。
            </li>
            <li>
              <strong>开了代理 / 梯子后连接超时或断开</strong>
              ：请在代理软件的直连（DIRECT / 绕过列表）中加入{' '}
              <code>8.163.67.219</code> 与 <code>superset.kakanuo.com</code>{' '}
              并重启客户端。
            </li>
            <li>
              <strong>查询宽表明细数据过大或较慢</strong>
              ：请在提问时指定具体月份、项目部或店铺筛选条件，并按需选取核心指标列。
            </li>
            <li>
              <strong>安全与撤销</strong>
              ：个人令牌等同于您的账号数据权限，请勿发给他人或群聊；换设备或不再使用时，在上方列表点击「撤销」即可立即失效（OAuth
              凭证也会同步失效）。
            </li>
          </ul>
        </details>

        {revokeTarget && (
          <Modal
            show
            title="确认撤销此连接？"
            onHide={() => setRevokeTarget(undefined)}
            footer={
              <>
                <Button
                  buttonStyle="secondary"
                  onClick={() => setRevokeTarget(undefined)}
                  disabled={revoking}
                >
                  取消
                </Button>
                <Button
                  buttonStyle="danger"
                  onClick={revoke}
                  loading={revoking}
                >
                  确认撤销
                </Button>
              </>
            }
          >
            <p>
              撤销后，使用连接 <strong>「{revokeTarget.label}」</strong> 的 AI
              客户端将立即失去访问权限。
            </p>
            {error && (
              <div
                className="notice-bar error"
                role="alert"
                style={{ marginTop: 12 }}
              >
                {error}
              </div>
            )}
          </Modal>
        )}
      </PageBody>
    </>
  );
}
