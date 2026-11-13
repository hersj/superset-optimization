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
import { renderHook } from '@testing-library/react-hooks';
import fetchMock from 'fetch-mock';
import {
  prefetchDashboard,
  useDashboard,
  useDashboardCharts,
  useDashboardDatasets,
} from './dashboards';

test('useDashboard excludes thumbnail_url from request', async () => {
  fetchMock.get('glob:*/api/v1/dashboard/5?q=*', {
    result: {
      id: 5,
      dashboard_title: 'Test',
      json_metadata: '{}',
      position_json: '{}',
      owners: [],
    },
  });

  const { waitForNextUpdate } = renderHook(() => useDashboard(5));
  await waitForNextUpdate();

  const calledUrl = fetchMock.callHistory.lastCall()?.url ?? '';
  expect(calledUrl).toContain('?q=');
  expect(calledUrl).not.toContain('thumbnail_url');

  fetchMock.clearHistory().removeRoutes();
});

// eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
describe('useDashboardDatasets', () => {
  const mockDatasets = [
    {
      id: 1,
      metrics: [
        {
          metric_name: 'count',
          currency: { symbol: 'GBP', symbolPosition: 'prefix' },
        },
        {
          metric_name: 'revenue',
          currency: { symbol: 'USD', symbolPosition: 'suffix' },
        },
        { metric_name: 'no_currency' },
      ],
    },
    {
      id: 2,
      metrics: [{ metric_name: 'no_currency' }],
    },
    {
      id: 3,
      metrics: [
        {
          metric_name: 'other_currency',
          currency: { symbol: 'CNY', symbolPosition: 'suffix' },
        },
      ],
    },
  ];

  beforeEach(() => {
    fetchMock.clearHistory().removeRoutes();
  });

  test('adds currencyFormats to datasets', async () => {
    fetchMock.get('glob:*/api/v1/dashboard/*/datasets', {
      result: mockDatasets,
    });

    const { result, waitForNextUpdate } = renderHook(() =>
      useDashboardDatasets(1),
    );
    await waitForNextUpdate();
    expect(fetchMock.callHistory.lastCall()?.options).toMatchObject({
      mode: 'cors',
      credentials: 'same-origin',
    });

    const expectedContent = [
      {
        ...mockDatasets[0],
        currencyFormats: {
          count: { symbol: 'GBP', symbolPosition: 'prefix' },
          revenue: { symbol: 'USD', symbolPosition: 'suffix' },
        },
      },
      {
        ...mockDatasets[1],
        currencyFormats: {},
      },
      {
        ...mockDatasets[2],
        currencyFormats: {
          other_currency: { symbol: 'CNY', symbolPosition: 'suffix' },
        },
      },
    ];
    expect(result.current.result).toEqual(expectedContent);
  });
});

test('navigation consumes the prefetched dashboard and chart definitions once', async () => {
  fetchMock.clearHistory().removeRoutes();
  fetchMock.get('glob:*/api/v1/dashboard/preloaded-slug?q=*', {
    result: {
      id: 901,
      dashboard_title: 'Prefetched',
      json_metadata: '{}',
      position_json: '{}',
      owners: [],
    },
  });
  fetchMock.get('glob:*/api/v1/dashboard/preloaded-slug/charts', {
    result: [{ id: 910, slice_name: 'Revenue' }],
  });
  await prefetchDashboard('preloaded-slug');
  const { result, waitFor } = renderHook(() => ({
    dashboard: useDashboard('preloaded-slug'),
    charts: useDashboardCharts('preloaded-slug'),
  }));
  await waitFor(() =>
    expect(result.current.charts.result?.[0].slice_name).toBe('Revenue'),
  );
  expect(result.current.dashboard.result?.dashboard_title).toBe('Prefetched');
  expect(fetchMock.callHistory.calls()).toHaveLength(2);
  fetchMock.clearHistory().removeRoutes();
});

test('navigation retries a failed optional prefetch', async () => {
  fetchMock.get('glob:*/api/v1/dashboard/retry-slug?q=*', 503);
  fetchMock.get('glob:*/api/v1/dashboard/retry-slug/charts', { result: [] });
  await expect(prefetchDashboard('retry-slug')).rejects.toBeDefined();
  fetchMock.clearHistory().removeRoutes();
  fetchMock.get('glob:*/api/v1/dashboard/retry-slug?q=*', {
    result: {
      id: 902,
      dashboard_title: 'Recovered',
      json_metadata: '{}',
      position_json: '{}',
      owners: [],
    },
  });
  const { result, waitFor } = renderHook(() => useDashboard('retry-slug'));
  await waitFor(() =>
    expect(result.current.result?.dashboard_title).toBe('Recovered'),
  );
  expect(fetchMock.callHistory.calls()).toHaveLength(1);
  fetchMock.clearHistory().removeRoutes();
});


test('chart definitions consume the same authenticated preload mode', async () => {
  fetchMock.get('glob:*/api/v1/dashboard/5/charts', { result: [] });
  const { waitForNextUpdate } = renderHook(() => useDashboardCharts(5));
  await waitForNextUpdate();
  expect(fetchMock.callHistory.lastCall()?.options).toMatchObject({
    mode: 'cors',
    credentials: 'same-origin',
  });
  expect(fetchMock.callHistory.calls()).toHaveLength(1);
  fetchMock.clearHistory().removeRoutes();
});
