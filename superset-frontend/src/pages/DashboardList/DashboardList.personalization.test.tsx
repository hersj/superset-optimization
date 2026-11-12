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
  mockAdminUser,
  mockDashboards,
  renderDashboardList,
  setupMocks,
  getLatestDashboardApiCall,
} from './DashboardList.testHelpers';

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
