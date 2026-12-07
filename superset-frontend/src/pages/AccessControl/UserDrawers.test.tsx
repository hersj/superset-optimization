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
import { useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import * as api from './api';
import type { AccessOverview } from './types';
import { EditUserDrawer, QuickCreateUserDrawer } from './UserDrawers';

function makeOverview(extraUserCount = 0): AccessOverview {
  return {
    current_user_id: 1,
    dashboard_rbac_enabled: true,
    users: Array.from({ length: extraUserCount }, (_, i) => ({
      id: i + 10,
      username: `user_${i}`,
      first_name: '三',
      last_name: '张',
      email: `user_${i}@kakanuo.com`,
      active: true,
      role_ids: [22],
      roles: [{ id: 22, name: '看板查看者' }],
    })),
    roles: [
      {
        id: 22,
        name: '看板查看者',
        is_system: false,
        user_ids: [10],
        rls_ids: [],
        perm_count: 10,
        all_datasource_access: false,
        database_ids: [],
        dataset_ids: [],
        dashboard_ids: [],
      },
      {
        id: 23,
        name: '看板-销服利润',
        is_system: false,
        user_ids: [10],
        rls_ids: [],
        perm_count: 10,
        all_datasource_access: false,
        database_ids: [],
        dataset_ids: [],
        dashboard_ids: [],
      },
    ],
    databases: [],
    datasets: [],
    dashboards: [],
    rls: [],
    data_scopes: {
      user_0: {
        username: 'user_0',
        scope_mode: 'DEPT',
        scope_values: ['台LED部'],
        is_active: true,
        note: '',
        effective_count: 3,
        updated_at: null,
      },
    },
    data_scope_options: {
      departments: ['台LED部', '极简部'],
      shops: [
        { shop_id: '1001', shop_name: 'US-Store-A', department_label: '台LED部' },
      ],
    },
  };
}

function Harness() {
  const [open, setOpen] = useState(true);
  const [overview, setOverview] = useState<AccessOverview>(() =>
    makeOverview(0),
  );

  return (
    <>
      <button type="button" onClick={() => setOpen(false)}>
        close-harness
      </button>
      <button type="button" onClick={() => setOpen(true)}>
        reopen-harness
      </button>
      <QuickCreateUserDrawer
        open={open}
        overview={overview}
        onClose={() => setOpen(false)}
        onCreated={async () => {
          // Simulate parent loadData() replacing overview with a fresh object
          setOverview(makeOverview(1));
        }}
      />
    </>
  );
}

test('keeps created credentials visible after overview refresh and copies via clipboard or fallback', async () => {
  const createSpy = jest.spyOn(api, 'createAccessUser').mockResolvedValue({
    user: {
      id: 99,
      username: 'new_op',
      first_name: '四',
      last_name: '李',
      email: 'new_op@kakanuo.com',
      active: true,
      role_ids: [22, 23],
      roles: [
        { id: 22, name: '看板查看者' },
        { id: 23, name: '看板-销服利润' },
      ],
    },
  });

  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });

  render(<Harness />, { useRedux: true });

  await userEvent.type(screen.getByPlaceholderText('例如：张三'), '李四');
  await userEvent.type(screen.getByPlaceholderText('例如：zhangsan'), 'new_op');

  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: '立即创建并分配权限' }));
  });

  // Credential alert must stay visible even after onCreated() refreshes overview
  await waitFor(() => {
    expect(screen.getByText('账号创建成功')).toBeVisible();
  });
  expect(screen.getByText(/用户名：new_op/)).toBeVisible();

  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: '一键复制凭证' }));
  });
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText.mock.calls[0][0]).toContain('用户名：new_op');

  // Verify execCommand fallback when navigator.clipboard is unavailable
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  const execCommand = jest.fn().mockReturnValue(true);
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: execCommand,
  });
  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: '一键复制凭证' }));
  });
  expect(execCommand).toHaveBeenCalledWith('copy');

  // Closing and re-opening clears the previous credential card
  await userEvent.click(screen.getByRole('button', { name: 'close-harness' }));
  await userEvent.click(screen.getByRole('button', { name: 'reopen-harness' }));
  await waitFor(() => {
    expect(screen.queryByText('账号创建成功')).not.toBeInTheDocument();
  });

  createSpy.mockRestore();
});

test('EditUserDrawer displays reset password success and copy button inside the reset card', async () => {
  const resetSpy = jest
    .spyOn(api, 'resetAccessUserPassword')
    .mockResolvedValue({ ok: true, username: 'user_0' });
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });

  const overview = makeOverview(1);
  render(
    <EditUserDrawer
      user={overview.users[0]}
      overview={overview}
      onClose={jest.fn()}
      onSaved={jest.fn().mockResolvedValue(undefined)}
    />,
    { useRedux: true },
  );

  await userEvent.type(
    screen.getByPlaceholderText('输入新密码（至少 6 位）'),
    'ResetPass!88',
  );
  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: '执行重置' }));
  });

  await waitFor(() => {
    expect(resetSpy).toHaveBeenCalledWith(10, 'ResetPass!88');
    expect(screen.getByText(/密码已重置为：ResetPass!88/)).toBeVisible();
  });
  expect(screen.getByRole('button', { name: '一键复制新密码' })).toBeVisible();
  resetSpy.mockRestore();
});

test('EditUserDrawer clears stale scope values when switching from DEPT to SHOP_LIST', async () => {
  const updateSpy = jest
    .spyOn(api, 'updateAccessUser')
    .mockResolvedValue({ ok: true, user: makeOverview(1).users[0] });
  const overview = makeOverview(1);

  render(
    <EditUserDrawer
      user={overview.users[0]}
      overview={overview}
      onClose={jest.fn()}
      onSaved={jest.fn().mockResolvedValue(undefined)}
    />,
    { useRedux: true },
  );

  // Open the DataScope mode selector and switch from DEPT to SHOP_LIST
  const comboboxes = screen.getAllByRole('combobox');
  fireEvent.mouseDown(comboboxes[0]);
  const shopListOpt = await screen.findByText(/指定店铺白名单/);
  userEvent.click(shopListOpt);

  // Clicking save without choosing a shop must trigger validation instead of submitting stale '台LED部'
  userEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() => {
    expect(screen.getByText('指定店铺模式请至少选择一个店铺')).toBeVisible();
  });
  expect(updateSpy).not.toHaveBeenCalled();
  updateSpy.mockRestore();
});
