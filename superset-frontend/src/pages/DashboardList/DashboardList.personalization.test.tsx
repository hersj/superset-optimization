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
import fetchMock from 'fetch-mock';
import userEvent from '@testing-library/user-event';
import { screen, waitFor, within } from 'spec/helpers/testing-library';
import {
  API_ENDPOINTS,
  mockAdminUser,
  mockDashboards,
  renderDashboardList,
  setupMocks,
  getLatestDashboardApiCall,
} from './DashboardList.testHelpers';

jest.setTimeout(30000);

afterEach(() => fetchMock.clearHistory().removeRoutes());

test('pins from the catalog, reorders, then unpins without changing favorites', async () => {
  setupMocks();
  fetchMock.put('glob:*/api/v1/dashboard/pins', { result: [] });
  renderDashboardList(mockAdminUser);
  const shelf = await screen.findByRole('region', {
    name: 'My pinned dashboards',
  });
  const firstButton = await screen.findByRole('button', {
    name: `Pin ${mockDashboards[0].dashboard_title}`,
  });
  await waitFor(() => expect(firstButton).toBeEnabled());
  userEvent.click(firstButton);
  await within(shelf).findByRole('link', {
    name: mockDashboards[0].dashboard_title,
  });
  userEvent.click(
    screen.getByRole('button', {
      name: `Pin ${mockDashboards[1].dashboard_title}`,
    }),
  );
  await within(shelf).findByRole('link', {
    name: mockDashboards[1].dashboard_title,
  });
  userEvent.click(
    within(shelf).getByRole('button', { name: 'Arrange shortcuts' }),
  );
  userEvent.click(
    within(shelf).getByRole('button', {
      name: `Move ${mockDashboards[1].dashboard_title} earlier`,
    }),
  );
  await waitFor(() =>
    expect(within(shelf).getAllByRole('link')[0]).toHaveTextContent(
      mockDashboards[1].dashboard_title,
    ),
  );
  userEvent.click(
    within(shelf).getByRole('button', {
      name: `Unpin ${mockDashboards[1].dashboard_title}`,
    }),
  );
  await waitFor(() =>
    expect(
      within(shelf).queryByRole('link', {
        name: mockDashboards[1].dashboard_title,
      }),
    ).not.toBeInTheDocument(),
  );
  userEvent.click(screen.getByRole('tab', { name: /My pinned dashboards/ }));
  await waitFor(() =>
    expect(screen.getByTestId('listview-table')).not.toBeVisible(),
  );
  userEvent.click(screen.getByRole('tab', { name: 'Favorite dashboards' }));
  await waitFor(() =>
    expect(getLatestDashboardApiCall()?.query?.filters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          col: 'id',
          opr: 'dashboard_is_favorite',
          value: true,
        }),
      ]),
    ),
  );
  expect(
    fetchMock.callHistory
      .calls()
      .filter(
        call =>
          call.options.method === 'POST' || call.options.method === 'DELETE',
      ),
  ).toHaveLength(0);
});

test('restored pins are excluded with an array filter after reloading', async () => {
  setupMocks();
  fetchMock.modifyRoute('dashboard-pins', { response: { result: [3, 1] } });
  renderDashboardList(mockAdminUser);
  await waitFor(() =>
    expect(getLatestDashboardApiCall()?.query?.filters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ col: 'id', opr: 'not_in', value: [3, 1] }),
      ]),
    ),
  );
});

test('collapses pinned shelf to two rows (6 cards) when more than 6 are pinned and expands on click', async () => {
  const sevenDashboards = Array.from({ length: 7 }, (_, i) => ({
    ...mockDashboards[0],
    id: i + 1,
    dashboard_title: `销服｜看板${i + 1}｜配送口径`,
    url: `/superset/dashboard/${i + 1}/`,
  }));
  setupMocks();
  fetchMock.modifyRoute(API_ENDPOINTS.DASHBOARDS, {
    response: {
      count: sevenDashboards.length,
      result: sevenDashboards,
    },
  });
  fetchMock.modifyRoute('dashboard-pins', {
    response: { result: [1, 2, 3, 4, 5, 6, 7] },
  });
  renderDashboardList(mockAdminUser);
  const shelf = await screen.findByRole('region', {
    name: 'My pinned dashboards',
  });
  await waitFor(() => expect(within(shelf).getAllByRole('link')).toHaveLength(6));
  const expandButton = within(shelf).getByRole('button', { name: 'Expand (7)' });
  userEvent.click(expandButton);
  await waitFor(() => expect(within(shelf).getAllByRole('link')).toHaveLength(7));
  userEvent.click(within(shelf).getByRole('button', { name: 'Collapse' }));
  await waitFor(() => expect(within(shelf).getAllByRole('link')).toHaveLength(6));
});

test('allows editing a pinned dashboard directly from the pinned shelf menu', async () => {
  setupMocks();
  fetchMock.modifyRoute('dashboard-pins', {
    response: { result: [mockDashboards[0].id] },
  });
  fetchMock.get(
    `glob:*/api/v1/dashboard/${mockDashboards[0].id}`,
    { result: mockDashboards[0] },
    { overwriteRoutes: true },
  );
  renderDashboardList(mockAdminUser);
  const shelf = await screen.findByRole('region', {
    name: 'My pinned dashboards',
  });
  const actionsButton = await within(shelf).findByRole('button', {
    name: `Actions for ${mockDashboards[0].dashboard_title}`,
  });
  userEvent.click(actionsButton);
  const editItem = await screen.findByText('Edit');
  userEvent.click(editItem);
  await waitFor(() =>
    expect(screen.getByText('Dashboard properties')).toBeInTheDocument(),
  );
});
