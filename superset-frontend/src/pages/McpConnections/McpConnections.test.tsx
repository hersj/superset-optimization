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
import { SupersetClient } from '@superset-ui/core';
import {
  act,
  render,
  screen,
  userEvent,
  within,
} from 'spec/helpers/testing-library';
import McpConnections, { resolveMcpConnectionUrl } from './index';

test('creates, copies JSON and Authorization header, and revokes a personal MCP connection', async () => {
  const connection = {
    id: 'b2a2f266-6f88-4c1c-8450-c17d264e8f6a',
    label: 'WorkBuddy',
    status: 'active',
    expires_at: 1893456000,
  };
  const get = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
    response: new Response(),
    json: { result: [] },
  });
  const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
    response: new Response(),
    json: { result: connection, token: 'sfmcp_test_only_credential' },
  });
  const revoke = jest.spyOn(SupersetClient, 'delete').mockResolvedValue({
    response: new Response(null, { status: 204 }),
  } as never);
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });

  render(<McpConnections />, { useRedux: true });

  expect(await screen.findByText(/暂无历史连接/)).toBeVisible();

  const expiration = screen.getByRole('combobox', { name: '有效期' });
  expect(expiration).toHaveValue('90');
  await userEvent.selectOptions(expiration, '365');

  // Click quick-fill preset chip instead of typing manually
  userEvent.click(screen.getByRole('button', { name: 'WorkBuddy' }));
  expect(screen.getByRole('textbox', { name: '连接备注名称' })).toHaveValue(
    'WorkBuddy',
  );

  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: /生成专属连接配置/ }));
  });

  expect(post).toHaveBeenCalledWith({
    endpoint: '/api/v1/mcp_connections/',
    jsonPayload: { label: 'WorkBuddy', days: 365 },
  });

  const copyJsonBtn = await screen.findByRole('button', {
    name: /复制完整 JSON 配置/,
  });
  await act(async () => {
    userEvent.click(copyJsonBtn);
  });
  expect(JSON.parse(writeText.mock.calls[0][0]).mcpServers.superset).toEqual({
    url: new URL('/mcp', window.location.origin).href,
    headers: { Authorization: 'Bearer sfmcp_test_only_credential' },
  });

  // Verify copying full Authorization header value (with Bearer prefix)
  await act(async () => {
    userEvent.click(
      screen.getByRole('button', { name: /复制 Authorization 标头值/ }),
    );
  });
  expect(writeText.mock.calls[1][0]).toBe('Bearer sfmcp_test_only_credential');

  // Revoke flow
  userEvent.click(screen.getByRole('button', { name: '撤销 WorkBuddy' }));
  await act(async () => {
    userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: '确认撤销',
      }),
    );
  });
  expect(revoke).toHaveBeenCalledWith({
    endpoint: `/api/v1/mcp_connections/${connection.id}`,
    parseMethod: 'raw',
  });
  expect(await screen.findByText('已撤销')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /复制完整 JSON 配置/ }),
  ).not.toBeInTheDocument();

  Reflect.deleteProperty(navigator, 'clipboard');
  get.mockRestore();
  post.mockRestore();
  revoke.mockRestore();
});

test('switches client setup tabs cleanly between WorkBuddy, ChatGPT OAuth, and Codex', async () => {
  const get = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
    response: new Response(),
    json: { result: [] },
  });
  render(<McpConnections />, { useRedux: true });

  await screen.findByText(/暂无历史连接/);
  expect(screen.getByRole('heading', { name: '连接您的 AI 助手' })).toBeVisible();
  expect(screen.getByText(/切勿让 AI 自行在本机写脚本/)).toBeVisible();

  userEvent.click(screen.getByRole('tab', { name: /ChatGPT/ }));
  expect(screen.getByText(/使用 ChatGPT 无需在下方手动新建令牌/)).toBeVisible();

  userEvent.click(screen.getByRole('tab', { name: /Codex 桌面端/ }));
  expect(screen.getByText(/务必留空不填/)).toBeVisible();

  get.mockRestore();
});

test('falls back to execCommand copy and renders selectable JSON preview when clipboard API is unavailable', async () => {
  const connection = {
    id: 'fallback-copy-id',
    label: 'Win PC',
    status: 'active',
    expires_at: 1893456000,
  };
  const get = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
    response: new Response(),
    json: { result: [] },
  });
  const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
    response: new Response(),
    json: { result: connection, token: 'sfmcp_win_test_token' },
  });
  Reflect.deleteProperty(navigator, 'clipboard');
  const execCommand = jest.fn().mockReturnValue(true);
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: execCommand,
  });

  render(<McpConnections />, { useRedux: true });
  await screen.findByText(/暂无历史连接/);
  await userEvent.type(
    screen.getByRole('textbox', { name: '连接备注名称' }),
    'Win PC',
  );
  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: /生成专属连接配置/ }));
  });

  const preview = (await screen.findByRole('textbox', {
    name: 'MCP 连接配置 JSON',
  })) as HTMLTextAreaElement;
  expect(
    JSON.parse(preview.value).mcpServers.superset.headers.Authorization,
  ).toBe('Bearer sfmcp_win_test_token');
  expect(
    screen.getByRole('button', { name: '下载 mcp.json' }),
  ).toBeVisible();

  await act(async () => {
    userEvent.click(
      screen.getByRole('button', { name: /复制完整 JSON 配置/ }),
    );
  });
  expect(execCommand).toHaveBeenCalledWith('copy');
  expect(
    await screen.findByRole('button', { name: /✓ 已复制 JSON 配置/ }),
  ).toBeVisible();

  get.mockRestore();
  post.mockRestore();
});

test('resolveMcpConnectionUrl uses direct IP HTTPS for Bearer and domain HTTPS for OAuth in production', () => {
  expect(
    resolveMcpConnectionUrl({
      protocol: 'http:',
      hostname: '8.163.67.219',
      port: '8088',
      origin: 'http://8.163.67.219:8088',
    }),
  ).toEqual({
    url: 'https://8.163.67.219/mcp',
    oauthUrl: 'https://superset.kakanuo.com/mcp',
    isInsecureDirectIp: true,
  });

  expect(
    resolveMcpConnectionUrl({
      protocol: 'https:',
      hostname: 'superset.kakanuo.com',
      port: '',
      origin: 'https://superset.kakanuo.com',
    }),
  ).toEqual({
    url: 'https://8.163.67.219/mcp',
    oauthUrl: 'https://superset.kakanuo.com/mcp',
    isInsecureDirectIp: false,
  });
});
