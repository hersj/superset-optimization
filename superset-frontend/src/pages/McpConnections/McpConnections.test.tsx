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

test('creates, copies and revokes a personal MCP connection', async () => {
  const connection = {
    id: 'b2a2f266-6f88-4c1c-8450-c17d264e8f6a',
    label: 'Work laptop',
    status: 'active',
    expires_at: 1893456000,
  };
  const get = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
    response: new Response(),
    json: { result: [] },
  });
  const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
    response: new Response(null, { status: 201 }),
    json: { result: connection, token: 'test-only-credential' },
  });
  const revoke = jest
    .spyOn(SupersetClient, 'delete')
    .mockResolvedValue(new Response(null, { status: 204 }));
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  render(<McpConnections />, { useRedux: true });

  await screen.findByText('Create a connection to get started.');
  const expiration = screen.getByRole('combobox', { name: 'Expires in' });
  expect(expiration).toHaveValue('30');
  expect(
    within(expiration).getByRole('option', { name: '180 days' }),
  ).toBeVisible();
  await userEvent.selectOptions(expiration, '365');
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Connection name' }),
    connection.label,
  );
  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: 'Create connection' }));
  });
  const copyConfiguration = await screen.findByRole('button', {
    name: 'Copy connection configuration',
  });
  await act(async () => {
    userEvent.click(copyConfiguration);
  });
  expect(post).toHaveBeenCalledWith({
    endpoint: '/api/v1/mcp_connections/',
    jsonPayload: { label: connection.label, days: 365 },
  });
  expect(JSON.parse(writeText.mock.calls[0][0]).mcpServers.superset).toEqual({
    url: new URL('/mcp', window.location.origin).href,
    headers: { Authorization: 'Bearer test-only-credential' },
  });

  await userEvent.click(
    screen.getByRole('button', { name: `Revoke ${connection.label}` }),
  );
  await act(async () => {
    userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Revoke connection',
      }),
    );
  });
  expect(revoke).toHaveBeenCalledWith({
    endpoint: `/api/v1/mcp_connections/${connection.id}`,
    parseMethod: 'raw',
  });
  expect(await screen.findByText('Revoked')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Copy connection configuration' }),
  ).not.toBeInTheDocument();
  Reflect.deleteProperty(navigator, 'clipboard');
  get.mockRestore();
  post.mockRestore();
  revoke.mockRestore();
});

test('renders MCP OAuth and Bearer setup SOP guide', async () => {
  const get = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
    response: new Response(),
    json: { result: [] },
  });
  render(<McpConnections />, { useRedux: true });

  await screen.findByText('Create a connection to get started.');
  expect(
    screen.getByRole('heading', { name: '接入指南（SOP）' }),
  ).toBeVisible();
  expect(screen.getByText(/方式一 · OAuth 一键登录/)).toBeVisible();
  expect(screen.getByText(/方式二 · 个人令牌（Bearer）/)).toBeVisible();
  expect(
    screen.getByText('常见问题、取数建议与安全说明（点击展开）'),
  ).toBeVisible();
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
  await screen.findByText('Create a connection to get started.');
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Connection name' }),
    'Win PC',
  );
  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: 'Create connection' }));
  });

  const preview = (await screen.findByRole('textbox', {
    name: 'MCP 连接配置 JSON',
  })) as HTMLTextAreaElement;
  expect(JSON.parse(preview.value).mcpServers.superset.headers.Authorization).toBe(
    'Bearer sfmcp_win_test_token',
  );
  expect(
    screen.getByRole('button', { name: '下载 mcp.json' }),
  ).toBeVisible();

  await act(async () => {
    userEvent.click(
      screen.getByRole('button', { name: 'Copy connection configuration' }),
    );
  });
  expect(execCommand).toHaveBeenCalledWith('copy');
  expect(await screen.findByText('Copied.')).toBeVisible();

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
