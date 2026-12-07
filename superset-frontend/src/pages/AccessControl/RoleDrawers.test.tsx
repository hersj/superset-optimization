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
  render,
  screen,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import * as api from './api';
import type { AccessOverview } from './types';
import { EditRoleDrawer } from './RoleDrawers';

function makeOverview(): AccessOverview {
  return {
    current_user_id: 1,
    default_role: 'Gamma',
    dashboard_rbac_enabled: true,
    users: [
      {
        id: 10,
        username: 'alice',
        first_name: '丽',
        last_name: '王',
        email: 'alice@kakanuo.com',
        active: true,
        role_ids: [23],
        roles: [{ id: 23, name: '看板-销服利润' }],
        login_count: 5,
        last_login: null,
      },
      {
        id: 11,
        username: 'bob',
        first_name: '强',
        last_name: '李',
        email: 'bob@kakanuo.com',
        active: true,
        role_ids: [],
        roles: [],
        login_count: 1,
        last_login: null,
      },
    ],
    roles: [
      {
        id: 23,
        name: '看板-销服利润',
        is_system: false,
        user_ids: [10],
        database_ids: [],
        dataset_ids: [100, 101],
        dashboard_ids: [85],
        rls_ids: [],
        all_datasource_access: false,
        perm_count: 10,
      },
    ],
    databases: [{ id: 1, database_name: 'sellfox_prod', perm: '[sellfox_prod].(id:1)' }],
    datasets: [
      {
        id: 100,
        table_name: 'profit_shared',
        schema: 'public',
        database_id: 1,
        database_name: 'sellfox_prod',
        perm: '[sellfox_prod].[profit_shared](id:100)',
      },
      {
        id: 101,
        table_name: 'profit_daily',
        schema: 'public',
        database_id: 1,
        database_name: 'sellfox_prod',
        perm: '[sellfox_prod].[profit_daily](id:101)',
      },
      {
        id: 102,
        table_name: 'bsr_report',
        schema: 'public',
        database_id: 1,
        database_name: 'sellfox_prod',
        perm: '[sellfox_prod].[bsr_report](id:102)',
      },
    ],
    dashboards: [
      {
        id: 85,
        dashboard_title: '销服｜销售利润趋势',
        slug: 'profit-trend',
        published: true,
        dataset_ids: [100, 101],
        role_ids: [23],
      },
      {
        id: 87,
        dashboard_title: '销服｜SKU经营分析',
        slug: 'sku-analysis',
        published: true,
        dataset_ids: [100, 102],
        role_ids: [23],
      },
    ],
    rls: [],
    data_scopes: {},
    data_scope_options: { departments: [], shops: [] },
  };
}

test('searching members or datasets and toggling one does NOT wipe unselected/filtered-out items', async () => {
  const updateSpy = jest
    .spyOn(api, 'updateAccessRole')
    .mockResolvedValue({ ok: true, role: { id: 23, name: '看板-销服利润' } });

  const overview = makeOverview();
  render(
    <EditRoleDrawer
      role={overview.roles[0]}
      overview={overview}
      onClose={jest.fn()}
      onSaved={jest.fn().mockResolvedValue(undefined)}
      onEditRls={jest.fn()}
    />,
    { useRedux: true },
  );

  // Switch to 成员管理 tab, search for bob only, and check bob
  userEvent.click(screen.getByRole('tab', { name: /成员管理/ }));
  await userEvent.type(
    screen.getByPlaceholderText('搜索用户名、姓名或邮箱...'),
    'bob',
  );
  userEvent.click(screen.getByRole('checkbox', { name: /bob/ }));

  // Switch to 数据库与数据集 tab, search for bsr_report only, and check bsr_report
  userEvent.click(screen.getByRole('tab', { name: /数据库与数据集/ }));
  await userEvent.type(
    screen.getByPlaceholderText('搜索数据集名称或 schema...'),
    'bsr_report',
  );
  userEvent.click(screen.getByRole('checkbox', { name: /bsr_report/ }));

  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: '保存角色授权' }));
  });

  await waitFor(() => {
    expect(updateSpy).toHaveBeenCalledWith(
      23,
      expect.objectContaining({
        // Must preserve alice (10) while adding bob (11)
        user_ids: [10, 11],
        // Must preserve profit_shared (100) & profit_daily (101) while adding bsr_report (102)
        dataset_ids: [100, 101, 102],
        dashboard_ids: [85],
      }),
    );
  });

  updateSpy.mockRestore();
});

test('granting and revoking dashboard updates dashboard_ids under DASHBOARD_RBAC and preserves shared datasets', async () => {
  const updateSpy = jest
    .spyOn(api, 'updateAccessRole')
    .mockResolvedValue({ ok: true, role: { id: 23, name: '看板-销服利润' } });

  const overview = makeOverview();
  render(
    <EditRoleDrawer
      role={overview.roles[0]}
      overview={overview}
      onClose={jest.fn()}
      onSaved={jest.fn().mockResolvedValue(undefined)}
      onEditRls={jest.fn()}
    />,
    { useRedux: true },
  );

  // Grant second dashboard (id=87, datasets=[100, 102])
  const grantButtons = screen.getAllByRole('button', { name: '授权此看板' });
  userEvent.click(grantButtons[1]);

  // Now revoke first dashboard (id=85, datasets=[100, 101]):
  // dataset 100 is shared with dashboard 87 so it must be kept; dataset 101 should be removed.
  const revokeButtons = screen.getAllByRole('button', { name: /撤\s*销/ });
  userEvent.click(revokeButtons[0]);

  await act(async () => {
    userEvent.click(screen.getByRole('button', { name: '保存角色授权' }));
  });

  await waitFor(() => {
    expect(updateSpy).toHaveBeenCalledWith(
      23,
      expect.objectContaining({
        dashboard_ids: [87],
        dataset_ids: [100, 102],
      }),
    );
  });

  updateSpy.mockRestore();
});

test('refreshing overview with same role id preserves unsaved role edits', async () => {
  function Harness() {
    const [ov, setOv] = useState<AccessOverview>(() => makeOverview());
    return (
      <>
        <button type="button" onClick={() => setOv(makeOverview())}>
          reload-overview
        </button>
        <EditRoleDrawer
          role={ov.roles[0]}
          overview={ov}
          onClose={jest.fn()}
          onSaved={jest.fn().mockResolvedValue(undefined)}
          onEditRls={jest.fn()}
        />
      </>
    );
  }

  render(<Harness />, { useRedux: true });
  const nameInput = screen.getByDisplayValue('看板-销服利润');
  await userEvent.clear(nameInput);
  await userEvent.type(nameInput, '看板-销服利润-新版');

  userEvent.click(screen.getByRole('button', { name: 'reload-overview' }));
  expect(screen.getByDisplayValue('看板-销服利润-新版')).toBeInTheDocument();
});
