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
import { Button, Icons, Input, Modal } from '@superset-ui/core/components';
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

const Page = styled.main`
  max-width: 1160px;
  margin: 0 auto;
  padding: 28px 24px 64px;
  color: ${({ theme }) => theme.colorText};
  display: flex;
  flex-direction: column;
  gap: 20px;

  h1,
  h2,
  h3,
  p {
    margin: 0;
  }

  code {
    font-family: ${({ theme }) => theme.fontFamilyCode};
    font-size: 12px;
    padding: 2px 6px;
    border-radius: 5px;
    background: ${({ theme }) => theme.colorFillTertiary};
    color: ${({ theme }) => theme.colorText};
    overflow-wrap: anywhere;
  }

  /* Hero Banner */
  .hero {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    flex-wrap: wrap;
    padding: 24px 28px;
    border-radius: 14px;
    background: linear-gradient(
      135deg,
      ${({ theme }) => theme.colorPrimaryBg} 0%,
      ${({ theme }) => theme.colorBgContainer} 68%
    );
    border: 1px solid ${({ theme }) => theme.colorPrimaryBorder};
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
  }

  .hero-main {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    min-width: 0;
    flex: 1 1 420px;
  }

  .hero-icon {
    width: 46px;
    height: 46px;
    border-radius: 12px;
    background: ${({ theme }) => theme.colorPrimary};
    color: #fff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    box-shadow: 0 4px 12px rgba(22, 119, 255, 0.25);
  }

  .hero-eyebrow {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: ${({ theme }) => theme.colorPrimaryText};
    margin-bottom: 4px;
  }

  .hero h1 {
    font-size: 24px;
    font-weight: 700;
    line-height: 1.25;
    color: ${({ theme }) => theme.colorText};
  }

  .hero-desc {
    margin-top: 6px;
    font-size: 13.5px;
    line-height: 1.6;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .hero-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  .stat-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 12.5px;
    font-weight: 500;
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    color: ${({ theme }) => theme.colorText};
    white-space: nowrap;
  }

  .stat-pill .dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: ${({ theme }) => theme.colorSuccess};
  }

  /* Warning & Inline Alerts */
  .origin-warning {
    padding: 12px 16px;
    border-radius: 10px;
    border: 1px solid ${({ theme }) => theme.colorWarningBorder};
    background: ${({ theme }) => theme.colorWarningBg};
    color: ${({ theme }) => theme.colorText};
    font-size: 13px;
    line-height: 1.65;
  }

  .error-banner {
    padding: 10px 14px;
    border-radius: 8px;
    border: 1px solid ${({ theme }) => theme.colorErrorBorder};
    background: ${({ theme }) => theme.colorErrorBg};
    color: ${({ theme }) => theme.colorErrorText};
    font-size: 13px;
    line-height: 1.5;
  }

  /* Generic Surface Card */
  .surface-card {
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 14px;
    padding: 22px 24px;
    box-shadow: 0 1px 4px rgba(15, 23, 42, 0.03);
    min-width: 0;
  }

  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 16px;
  }

  .card-title-group {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .step-tag {
    display: inline-flex;
    align-items: center;
    padding: 2px 9px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorPrimaryText};
    background: ${({ theme }) => theme.colorPrimaryBg};
    border: 1px solid ${({ theme }) => theme.colorPrimaryBorder};
    white-space: nowrap;
  }

  .surface-card h2 {
    font-size: 16.5px;
    font-weight: 650;
    color: ${({ theme }) => theme.colorText};
  }

  .card-sub {
    font-size: 13px;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  /* Client Selector Grid */
  .client-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }

  .client-tab {
    text-align: left;
    padding: 14px 16px;
    border-radius: 12px;
    border: 1.5px solid ${({ theme }) => theme.colorBorderSecondary};
    background: ${({ theme }) => theme.colorFillQuaternary};
    cursor: pointer;
    transition: all 0.16s ease;
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: ${({ theme }) => theme.colorText};
  }

  .client-tab:hover {
    border-color: ${({ theme }) => theme.colorPrimaryBorder};
    background: ${({ theme }) => theme.colorBgContainer};
  }

  .client-tab.active {
    border-color: ${({ theme }) => theme.colorPrimary};
    background: ${({ theme }) => theme.colorPrimaryBg};
    box-shadow: 0 2px 10px rgba(22, 119, 255, 0.1);
  }

  .client-tab-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .client-tab-name {
    font-size: 14.5px;
    font-weight: 650;
    color: ${({ theme }) => theme.colorText};
  }

  .client-tab-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorPrimaryText};
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorPrimaryBorder};
    white-space: nowrap;
  }

  .client-tab-badge.green {
    color: ${({ theme }) => theme.colorSuccessText};
    border-color: ${({ theme }) => theme.colorSuccessBorder};
  }

  .client-tab-desc {
    font-size: 12.5px;
    line-height: 1.45;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  /* Active Guide Panel */
  .guide-panel {
    margin-top: 16px;
    padding: 18px 20px;
    border-radius: 12px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .steps-list {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }

  .step-item {
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 10px;
    padding: 14px 15px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .step-item-head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 650;
    color: ${({ theme }) => theme.colorText};
  }

  .step-num {
    width: 22px;
    height: 22px;
    border-radius: 999px;
    background: ${({ theme }) => theme.colorPrimary};
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .step-item-body {
    font-size: 12.5px;
    line-height: 1.65;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .guide-callout {
    padding: 10px 14px;
    border-radius: 9px;
    font-size: 12.5px;
    line-height: 1.6;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .guide-callout.warn {
    background: ${({ theme }) => theme.colorWarningBg};
    border: 1px solid ${({ theme }) => theme.colorWarningBorder};
    color: ${({ theme }) => theme.colorText};
  }

  .guide-callout.info {
    background: ${({ theme }) => theme.colorPrimaryBg};
    border: 1px solid ${({ theme }) => theme.colorPrimaryBorder};
    color: ${({ theme }) => theme.colorText};
  }

  .guide-callout.success {
    background: ${({ theme }) => theme.colorSuccessBg};
    border: 1px solid ${({ theme }) => theme.colorSuccessBorder};
    color: ${({ theme }) => theme.colorText};
  }

  .codex-table {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .codex-field {
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 9px;
    padding: 10px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .codex-field-meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .codex-field-label {
    font-size: 11.5px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .codex-field-val {
    font-size: 12.5px;
    color: ${({ theme }) => theme.colorText};
    word-break: break-all;
  }

  .warn-chip {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 5px;
    font-size: 11.5px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorWarningText};
    background: ${({ theme }) => theme.colorWarningBg};
    border: 1px solid ${({ theme }) => theme.colorWarningBorder};
  }

  /* Main Two-Column Action Grid */
  .main-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(300px, 1fr);
    gap: 20px;
    align-items: start;
  }

  .fields {
    display: grid;
    grid-template-columns: minmax(0, 1.8fr) minmax(140px, 1fr);
    gap: 14px;
    margin-bottom: 12px;
  }

  .field-label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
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

  .preset-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 16px;
    font-size: 12px;
    color: ${({ theme }) => theme.colorTextTertiary};
  }

  .preset-chip {
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    background: ${({ theme }) => theme.colorFillQuaternary};
    color: ${({ theme }) => theme.colorTextSecondary};
    border-radius: 999px;
    padding: 2px 10px;
    font-size: 12px;
    cursor: pointer;
    transition: all 0.14s ease;
  }

  .preset-chip:hover {
    border-color: ${({ theme }) => theme.colorPrimary};
    color: ${({ theme }) => theme.colorPrimaryText};
    background: ${({ theme }) => theme.colorPrimaryBg};
  }

  /* Receipt / Created Token Box */
  .receipt {
    margin-top: 18px;
    padding: 16px 18px;
    border-radius: 12px;
    background: ${({ theme }) => theme.colorSuccessBg};
    border: 1.5px solid ${({ theme }) => theme.colorSuccessBorder};
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .receipt-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .receipt-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14.5px;
    font-weight: 700;
    color: ${({ theme }) => theme.colorSuccessText};
  }

  .receipt-warn {
    font-size: 12px;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .actions {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }

  .code-shell {
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    background: ${({ theme }) => theme.colorBgContainer};
  }

  .code-shell-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 7px 12px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    font-size: 12px;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .code-shell-title {
    font-family: ${({ theme }) => theme.fontFamilyCode};
    font-weight: 600;
    color: ${({ theme }) => theme.colorText};
  }

  .config-preview {
    width: 100%;
    min-height: 158px;
    padding: 12px 14px;
    font-family: ${({ theme }) => theme.fontFamilyCode};
    font-size: 12.5px;
    line-height: 1.55;
    color: ${({ theme }) => theme.colorText};
    background: transparent;
    border: 0;
    outline: none;
    resize: vertical;
    box-sizing: border-box;
    display: block;
  }

  /* Identity & Endpoints Card */
  .identity-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .identity-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .identity-label {
    font-size: 12px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .identity-user {
    font-size: 15px;
    font-weight: 650;
    color: ${({ theme }) => theme.colorText};
  }

  .role-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .role-pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 9px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 500;
    background: ${({ theme }) => theme.colorFillTertiary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    color: ${({ theme }) => theme.colorText};
  }

  .role-pill.admin {
    background: ${({ theme }) => theme.colorWarningBg};
    border-color: ${({ theme }) => theme.colorWarningBorder};
    color: ${({ theme }) => theme.colorWarningText};
  }

  .role-pill.primary {
    background: ${({ theme }) => theme.colorPrimaryBg};
    border-color: ${({ theme }) => theme.colorPrimaryBorder};
    color: ${({ theme }) => theme.colorPrimaryText};
  }

  .shield-box {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 9px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    font-size: 12.5px;
    line-height: 1.55;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .endpoint-section {
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .endpoint-box {
    padding: 10px 12px;
    border-radius: 9px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .endpoint-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .endpoint-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  /* Connections Table */
  .table-scroll {
    overflow-x: auto;
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 10px;
  }

  table {
    width: 100%;
    min-width: 520px;
    border-collapse: collapse;
    text-align: left;
  }

  th,
  td {
    padding: 11px 14px;
    font-size: 13px;
    border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  }

  tbody tr:last-child td {
    border-bottom: 0;
  }

  tbody tr:hover td {
    background: ${({ theme }) => theme.colorFillAlter};
  }

  th {
    background: ${({ theme }) => theme.colorFillQuaternary};
    color: ${({ theme }) => theme.colorTextSecondary};
    font-size: 12px;
    font-weight: 600;
  }

  th:last-child,
  td:last-child {
    text-align: right;
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 9px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
  }

  .status-pill::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 999px;
  }

  .status-pill.active {
    color: ${({ theme }) => theme.colorSuccessText};
    background: ${({ theme }) => theme.colorSuccessBg};
  }
  .status-pill.active::before {
    background: ${({ theme }) => theme.colorSuccess};
  }

  .status-pill.revoked {
    color: ${({ theme }) => theme.colorErrorText};
    background: ${({ theme }) => theme.colorErrorBg};
  }
  .status-pill.revoked::before {
    background: ${({ theme }) => theme.colorError};
  }

  .status-pill.expired {
    color: ${({ theme }) => theme.colorTextTertiary};
    background: ${({ theme }) => theme.colorFillTertiary};
  }
  .status-pill.expired::before {
    background: ${({ theme }) => theme.colorTextTertiary};
  }

  .empty-state {
    padding: 28px 16px;
    text-align: center;
    border-radius: 10px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px dashed ${({ theme }) => theme.colorBorder};
    color: ${({ theme }) => theme.colorTextSecondary};
    font-size: 13px;
  }

  /* FAQ Details */
  .faq-details {
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 14px;
    padding: 16px 22px;
  }

  .faq-details summary {
    cursor: pointer;
    font-size: 14.5px;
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

  .faq-grid {
    margin-top: 14px;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .faq-item {
    padding: 12px 14px;
    border-radius: 10px;
    background: ${({ theme }) => theme.colorFillQuaternary};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    font-size: 12.5px;
    line-height: 1.65;
    color: ${({ theme }) => theme.colorTextSecondary};
  }

  .faq-item strong {
    display: block;
    margin-bottom: 4px;
    color: ${({ theme }) => theme.colorText};
    font-size: 13px;
  }

  @media (max-width: 920px) {
    .client-tabs,
    .steps-list,
    .main-grid,
    .codex-table,
    .faq-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 640px) {
    padding: 16px 14px 48px;
    .hero {
      padding: 18px;
    }
    .surface-card {
      padding: 16px;
    }
    .fields {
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
      addSuccessToast('个人接入令牌已生成，请立即复制或下载配置');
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
    addSuccessToast('已下载 mcp.json，可直接覆盖或合并到客户端配置文件');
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
    <Page>
      <header className="hero">
        <div className="hero-main">
          <div className="hero-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 3L14.6 8.4L20.5 9.2L16.2 13.3L17.3 19.2L12 16.4L6.7 19.2L7.8 13.3L3.5 9.2L9.4 8.4L12 3Z"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div>
            <div className="hero-eyebrow">SUPERSET · AI 助手 MCP 接入中心</div>
            <h1>连接您的 AI 助手</h1>
            <p className="hero-desc">
              3 步将 Superset 看板数据接入 WorkBuddy、ChatGPT、Codex 等 AI
              工具，随时用自然语言查数分析；全程严格沿用您的账号角色与店铺行级权限。
            </p>
          </div>
        </div>
        <div className="hero-stats">
          <span className="stat-pill">
            <span className="dot" />
            当前账号：{user?.username || '-'}
          </span>
          <span className="stat-pill">生效连接：{activeCount} 个</span>
          <span className="stat-pill">
            <Icons.LockOutlined iconSize="xs" /> 权限与看板同步
          </span>
        </div>
      </header>

      {isInsecureDirectIp && (
        <div className="origin-warning" role="note">
          当前通过非加密地址（<code>{window.location.origin}</code>
          ）访问，建议平时使用正式域名{' '}
          <a href={`${CANONICAL_MCP_ORIGIN}/mcp-connections/`}>
            {CANONICAL_MCP_ORIGIN}/mcp-connections/
          </a>{' '}
          打开页面；下方生成的个人令牌配置已自动使用稳定 HTTPS 直连地址{' '}
          <code>{url}</code>。
        </div>
      )}

      {error && !revokeTarget && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      {/* Step 1: Client Selector & Tailored 3-Step Guide */}
      <section className="surface-card" aria-labelledby="mcp-client-guide">
        <div className="card-head">
          <div className="card-title-group">
            <span className="step-tag">第 1 步</span>
            <h2 id="mcp-client-guide">先选择您使用的 AI 工具</h2>
          </div>
          <span className="card-sub">
            不同客户端填法不同，点选下方卡片只看对应步骤
          </span>
        </div>

        <div className="client-tabs" role="tablist" aria-label="选择 AI 客户端">
          <button
            type="button"
            role="tab"
            aria-selected={activeClient === 'workbuddy'}
            className={`client-tab ${activeClient === 'workbuddy' ? 'active' : ''}`}
            onClick={() => setActiveClient('workbuddy')}
          >
            <div className="client-tab-top">
              <span className="client-tab-name">
                WorkBuddy / Cursor / Cherry
              </span>
              <span className="client-tab-badge">
                {activeClient === 'workbuddy' && (
                  <Icons.CheckOutlined iconSize="xs" />
                )}
                JSON 一键粘贴
              </span>
            </div>
            <span className="client-tab-desc">
              Windows / Mac 同事最常用，支持一键复制或下载 <code>mcp.json</code>
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeClient === 'chatgpt'}
            className={`client-tab ${activeClient === 'chatgpt' ? 'active' : ''}`}
            onClick={() => setActiveClient('chatgpt')}
          >
            <div className="client-tab-top">
              <span className="client-tab-name">ChatGPT</span>
              <span className="client-tab-badge green">
                {activeClient === 'chatgpt' && (
                  <Icons.CheckOutlined iconSize="xs" />
                )}
                免令牌 · OAuth
              </span>
            </div>
            <span className="client-tab-desc">
              无需新建令牌，填好网址后直接跳转 Superset 账号一键登录授权
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeClient === 'codex'}
            className={`client-tab ${activeClient === 'codex' ? 'active' : ''}`}
            onClick={() => setActiveClient('codex')}
          >
            <div className="client-tab-top">
              <span className="client-tab-name">Codex 桌面端</span>
              <span className="client-tab-badge">
                {activeClient === 'codex' && (
                  <Icons.CheckOutlined iconSize="xs" />
                )}
                流式 HTTP 表单
              </span>
            </div>
            <span className="client-tab-desc">
              逐项复制 URL 与 Authorization 标头值填入表单，不踩环境变量坑
            </span>
          </button>
        </div>

        {activeClient === 'workbuddy' && (
          <div className="guide-panel" role="tabpanel">
            <div className="steps-list">
              <div className="step-item">
                <div className="step-item-head">
                  <span className="step-num">1</span>
                  <span>生成专属配置</span>
                </div>
                <div className="step-item-body">
                  在下方「生成个人接入令牌」输入备注名（如点一下{' '}
                  <code>WorkBuddy</code>），点击
                  <strong>「生成专属连接配置」</strong>。
                </div>
              </div>
              <div className="step-item">
                <div className="step-item-head">
                  <span className="step-num">2</span>
                  <span>一键复制或下载文件</span>
                </div>
                <div className="step-item-body">
                  点击<strong>「复制完整 JSON 配置」</strong>；如果 Windows
                  客户端里不方便粘贴，可直接点
                  <strong>「下载 mcp.json」</strong>。
                </div>
              </div>
              <div className="step-item">
                <div className="step-item-head">
                  <span className="step-num">3</span>
                  <span>全选覆盖粘贴并保存</span>
                </div>
                <div className="step-item-body">
                  打开 WorkBuddy「MCP 服务管理」（或用记事本打开{' '}
                  <code>C:\Users\&lt;用户名&gt;\.workbuddy\mcp.json</code>
                  ），<strong>清空原有内容后整段粘贴保存</strong>即可生效。
                </div>
              </div>
            </div>
            <div className="guide-callout warn">
              <span>
                <strong>防踩坑提醒：</strong>请直接粘贴下方生成的官方 JSON
                配置，<strong>切勿让 AI 自行在本机写脚本或尝试直连数据库</strong>
                ；配置里的地址 <code>{url}</code> 已针对公司 Windows
                环境做过免重置直连优化。
              </span>
            </div>
          </div>
        )}

        {activeClient === 'chatgpt' && (
          <div className="guide-panel" role="tabpanel">
            <div className="guide-callout success">
              <span>
                <strong>好消息：使用 ChatGPT 无需在下方手动新建令牌！</strong>
                直接复制下方 OAuth 专用地址填入 ChatGPT 即可一键登录。
              </span>
              <div className="actions">
                <code>{oauthUrl}</code>
                <Button
                  buttonStyle="primary"
                  size="small"
                  onClick={() =>
                    copy(oauthUrl, 'guide-oauth', '已复制 ChatGPT OAuth 接入地址')
                  }
                >
                  {copiedKey === 'guide-oauth' ? '✓ 已复制' : '复制 OAuth 地址'}
                </Button>
              </div>
            </div>
            <div className="steps-list">
              <div className="step-item">
                <div className="step-item-head">
                  <span className="step-num">1</span>
                  <span>新建自定义 MCP</span>
                </div>
                <div className="step-item-body">
                  在 ChatGPT 设置 → 连接器 / 应用中点击「添加自定义 MCP
                  服务器」，名称随意（如 <code>Superset</code>）。
                </div>
              </div>
              <div className="step-item">
                <div className="step-item-head">
                  <span className="step-num">2</span>
                  <span>填写地址并选 OAuth</span>
                </div>
                <div className="step-item-body">
                  服务器 URL 填写 <code>{oauthUrl}</code>，身份验证方式选择{' '}
                  <strong>OAuth</strong>（高级设置保持默认留空即可）。
                </div>
              </div>
              <div className="step-item">
                <div className="step-item-head">
                  <span className="step-num">3</span>
                  <span>登录并同意授权</span>
                </div>
                <div className="step-item-body">
                  提交后会自动跳转 Superset 登录页，输入本人账号密码并点
                  <strong>「同意授权」</strong>，自动跳回 ChatGPT
                  即连接成功（下方连接列表会自动出现 <code>OAuth:xxx</code>）。
                </div>
              </div>
            </div>
          </div>
        )}

        {activeClient === 'codex' && (
          <div className="guide-panel" role="tabpanel">
            <div className="codex-table">
              <div className="codex-field">
                <div className="codex-field-meta">
                  <span className="codex-field-label">1. 类型（Transport）</span>
                  <span className="codex-field-val">
                    选择 <strong>流式 HTTP / Streamable HTTP</strong>
                  </span>
                </div>
              </div>
              <div className="codex-field">
                <div className="codex-field-meta">
                  <span className="codex-field-label">2. URL 地址</span>
                  <span className="codex-field-val">
                    <code>{url}</code>
                  </span>
                </div>
                <Button
                  buttonStyle="secondary"
                  size="small"
                  onClick={() => copy(url, 'codex-url', '已复制 MCP 直连地址')}
                >
                  {copiedKey === 'codex-url' ? '✓ 已复制' : '复制'}
                </Button>
              </div>
              <div className="codex-field">
                <div className="codex-field-meta">
                  <span className="codex-field-label">
                    3. Bearer 令牌环境变量
                  </span>
                  <span className="codex-field-val">
                    <span className="warn-chip">务必留空不填！</span>{' '}
                    不要把令牌直接粘进这里
                  </span>
                </div>
              </div>
              <div className="codex-field">
                <div className="codex-field-meta">
                  <span className="codex-field-label">
                    4. 标头（Headers）键 / 值
                  </span>
                  <span className="codex-field-val">
                    键：<code>Authorization</code> · 值：
                    <code>
                      {created ? 'Bearer sfmcp_••••••（已就绪）' : 'Bearer <下方生成的令牌>'}
                    </code>
                  </span>
                </div>
                <div className="actions">
                  <Button
                    buttonStyle="secondary"
                    size="small"
                    onClick={() =>
                      copy('Authorization', 'codex-key', '已复制标头键 Authorization')
                    }
                  >
                    {copiedKey === 'codex-key' ? '✓ 已复制键' : '复制键'}
                  </Button>
                  {created && (
                    <Button
                      buttonStyle="primary"
                      size="small"
                      onClick={() =>
                        copy(
                          `Bearer ${created.token}`,
                          'codex-val',
                          '已复制完整 Authorization 标头值',
                        )
                      }
                    >
                      {copiedKey === 'codex-val' ? '✓ 已复制值' : '复制值'}
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <div className="guide-callout info">
              <span>
                先在下方「生成个人接入令牌」创建一个令牌，然后直接点
                <strong>「复制 Authorization 标头值」</strong>
                粘贴到 Codex 的标头值输入框，系统已自动拼好 <code>Bearer </code>
                空格前缀，避免手输拼错。
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Step 2: Create Token + Identity & Endpoints */}
      <div className="main-grid">
        <section className="surface-card" aria-labelledby="mcp-create">
          <div className="card-head">
            <div className="card-title-group">
              <span className="step-tag">第 2 步</span>
              <h2 id="mcp-create">生成个人接入令牌</h2>
            </div>
            <span className="card-sub">
              适用于 WorkBuddy、Codex、Cursor 等客户端
            </span>
          </div>

          {activeClient === 'chatgpt' && (
            <div
              className="guide-callout info"
              style={{ marginBottom: 14 }}
            >
              <span>
                您当前选中了 ChatGPT：OAuth
                模式无需在此新建令牌，按上方步骤直接登录授权即可。
              </span>
            </div>
          )}

          <form onSubmit={create}>
            <div className="fields">
              <label className="field-label">
                <span>连接备注名称</span>
                <Input
                  aria-label="连接备注名称"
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

            <div className="preset-row">
              <span>快速填入：</span>
              {QUICK_LABEL_PRESETS.map(preset => (
                <button
                  key={preset}
                  type="button"
                  className="preset-chip"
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
              <Icons.PlusOutlined iconSize="s" /> 生成专属连接配置
            </Button>
          </form>

          {created && (
            <div className="receipt" aria-live="polite">
              <div className="receipt-head">
                <div className="receipt-title">
                  <Icons.CheckOutlined iconSize="m" />
                  <span>专属配置已生成</span>
                </div>
                <span className="receipt-warn">
                  令牌仅本次明文展示，收起或刷新后不可再查看
                </span>
              </div>

              <div className="actions">
                <Button
                  buttonStyle="primary"
                  onClick={() =>
                    copy(
                      createdConfigJson,
                      'receipt-json',
                      '已复制完整 MCP JSON 配置，去客户端全选粘贴即可',
                    )
                  }
                >
                  <Icons.CopyOutlined iconSize="s" />{' '}
                  {copiedKey === 'receipt-json'
                    ? '✓ 已复制 JSON 配置'
                    : '复制完整 JSON 配置'}
                </Button>
                <Button
                  buttonStyle="secondary"
                  onClick={() => downloadConfigFile(createdConfigJson)}
                >
                  下载 mcp.json
                </Button>
                <Button
                  buttonStyle="secondary"
                  onClick={() =>
                    copy(
                      `Bearer ${created.token}`,
                      'receipt-auth',
                      '已复制完整 Authorization 标头值（含 Bearer 前缀）',
                    )
                  }
                >
                  {copiedKey === 'receipt-auth'
                    ? '✓ 已复制标头值'
                    : '复制 Authorization 标头值'}
                </Button>
                <Button
                  buttonStyle="link"
                  size="small"
                  onClick={() =>
                    copy(created.token, 'receipt-token', '已复制纯令牌')
                  }
                >
                  {copiedKey === 'receipt-token' ? '✓ 已复制' : '仅复制令牌'}
                </Button>
              </div>

              <div className="code-shell">
                <div className="code-shell-bar">
                  <span className="code-shell-title">
                    mcp.json（点击下方文本框自动全选）
                  </span>
                  <div className="actions">
                    <Button
                      buttonStyle="link"
                      size="small"
                      aria-pressed={!maskTokenInPreview}
                      onClick={() => setMaskTokenInPreview(prev => !prev)}
                    >
                      {maskTokenInPreview ? '显示明文令牌' : '隐藏明文令牌'}
                    </Button>
                    <Button
                      buttonStyle="link"
                      size="small"
                      onClick={() => setCreated(undefined)}
                    >
                      我已保存，收起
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
        </section>

        <aside className="surface-card" aria-labelledby="mcp-identity">
          <div className="card-head">
            <h2 id="mcp-identity">身份权限与接入地址</h2>
          </div>

          <div className="identity-list">
            <div className="identity-row">
              <span className="identity-label">当前登录账号</span>
              <span className="identity-user">{user?.username || '-'}</span>
            </div>

            <div className="identity-row">
              <span className="identity-label">已生效角色</span>
              <div className="role-pills">
                {roleNames.length === 0 ? (
                  <span className="role-pill">默认角色</span>
                ) : (
                  roleNames.map(role => (
                    <span
                      key={role}
                      className={`role-pill ${
                        role === 'Admin'
                          ? 'admin'
                          : role.startsWith('看板-') || role === '看板查看者'
                            ? 'primary'
                            : ''
                      }`}
                    >
                      {role}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="shield-box">
              <Icons.LockOutlined
                iconSize="s"
                style={{ marginTop: 2, flexShrink: 0 }}
              />
              <span>
                AI 助手严格沿用您的 Superset
                看板角色与店铺行级权限（RLS），只能查询您本人可见的经营数据。
              </span>
            </div>
          </div>

          <div className="endpoint-section">
            <div className="endpoint-box">
              <div className="endpoint-head">
                <span>个人令牌直连地址（WorkBuddy / Codex 推荐）</span>
              </div>
              <div className="endpoint-row">
                <code>{url}</code>
                <Button
                  buttonStyle="link"
                  size="small"
                  onClick={() =>
                    copy(url, 'aside-bearer', '已复制个人令牌直连地址')
                  }
                >
                  {copiedKey === 'aside-bearer' ? '✓ 已复制' : '复制'}
                </Button>
              </div>
            </div>

            {oauthUrl !== url && (
              <div className="endpoint-box">
                <div className="endpoint-head">
                  <span>OAuth 域名地址（ChatGPT 一键登录）</span>
                </div>
                <div className="endpoint-row">
                  <code>{oauthUrl}</code>
                  <Button
                    buttonStyle="link"
                    size="small"
                    onClick={() =>
                      copy(oauthUrl, 'aside-oauth', '已复制 OAuth 域名地址')
                    }
                  >
                    {copiedKey === 'aside-oauth' ? '✓ 已复制' : '复制'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Step 3: Active Connections Table */}
      <section className="surface-card" aria-labelledby="mcp-list">
        <div className="card-head">
          <div className="card-title-group">
            <span className="step-tag">连接管理</span>
            <h2 id="mcp-list">我的 AI 连接</h2>
          </div>
          <span className="card-sub">
            共 {connections.length} 条记录，{activeCount} 个使用中
          </span>
        </div>

        {loading && <div className="empty-state">正在加载连接列表...</div>}

        {!loading && available && connections.length === 0 && (
          <div className="empty-state">
            暂无历史连接。在上方输入备注名点击「生成专属连接配置」，或通过
            ChatGPT OAuth 登录即可自动生成记录。
          </div>
        )}

        {!loading && connections.length > 0 && (
          <div
            className="table-scroll"
            tabIndex={0}
            role="region"
            aria-label="我的 AI 连接"
          >
            <table>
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
                    <td>
                      <strong>{connection.label}</strong>
                    </td>
                    <td>
                      <span className={`status-pill ${connection.status}`}>
                        {statusLabel[connection.status]}
                      </span>
                    </td>
                    <td>{dateFmt.format(new Date(connection.expires_at * 1000))}</td>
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
                        <span className="card-sub">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Step 4: FAQ */}
      <details className="faq-details">
        <summary>
          <span>常见问题、取数技巧与安全说明</span>
          <span className="card-sub">点击展开</span>
        </summary>
        <div className="faq-grid">
          <div className="faq-item">
            <strong>浏览器直接打开 MCP 地址报 405？</strong>
            属于正常现象。<code>{url}</code> 与 <code>{oauthUrl}</code> 是给 AI
            客户端调用的协议接口，不需要用浏览器直接访问。
          </div>
          <div className="faq-item">
            <strong>开了代理 / 梯子后连接超时或断开？</strong>
            请在代理软件的直连（DIRECT / 绕过列表）中加入{' '}
            <code>8.163.67.219</code> 与 <code>superset.kakanuo.com</code>
            ，保存后重启 AI 客户端重试。
          </div>
          <div className="faq-item">
            <strong>查询宽表明细提示数据过大或耗时较长？</strong>
            建议在提问时指定具体月份、项目部或店铺筛选条件，并让 AI
            只拉取需要的核心指标列，响应速度会快很多。
          </div>
          <div className="faq-item">
            <strong>换电脑或怀疑令牌泄露怎么办？</strong>
            个人令牌等同于您的账号数据权限，请勿发给他人或群聊；不需要时在上方列表点击
            <strong>「撤销」</strong>即可立即失效（OAuth
            凭证也会同步失效）。
          </div>
        </div>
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
            客户端将立即失去访问权限，无法再查询您的 Superset 数据。
          </p>
          {error && (
            <div
              className="error-banner"
              role="alert"
              style={{ marginTop: 12 }}
            >
              {error}
            </div>
          )}
        </Modal>
      )}
    </Page>
  );
}
