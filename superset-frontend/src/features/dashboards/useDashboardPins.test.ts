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
import { act, renderHook } from '@testing-library/react-hooks';
import fetchMock from 'fetch-mock';
import useDashboardPins from './useDashboardPins';

const endpoint = 'glob:*/api/v1/dashboard/pins';
const first = {
  id: 1,
  url: '/dashboard/1',
  dashboard_title: 'First',
  published: true,
};
const second = {
  id: 2,
  url: '/dashboard/2',
  dashboard_title: 'Second',
  published: true,
};

afterEach(() => fetchMock.clearHistory().removeRoutes());

test('restores saved order across pages, then persists reorder and unpin', async () => {
  fetchMock.get(endpoint, { result: [2, 99, 1] });
  fetchMock.get('glob:*/api/v1/dashboard/?q=*', { result: [first, second] });
  fetchMock.put(endpoint, { result: [1, 2] });
  const error = jest.fn();
  const { result, waitFor, unmount } = renderHook(() =>
    useDashboardPins(1, error),
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.pins.map(pin => pin.id)).toEqual([2, 1]);
  const listUrl = fetchMock.callHistory.lastCall()?.url ?? '';
  expect(decodeURIComponent(listUrl)).toContain('value:!(2,99,1)');
  expect(decodeURIComponent(listUrl)).toContain(
    'select_columns:!(id,url,dashboard_title,published)',
  );
  await act(async () => result.current.savePins([first, second]));
  expect(result.current.pins).toEqual([first, second]);
  expect(
    JSON.parse(fetchMock.callHistory.lastCall()?.options.body as string),
  ).toEqual({ ids: [1, 2] });
  await act(async () => result.current.togglePin(first));
  expect(result.current.pins).toEqual([second]);
  expect(error).not.toHaveBeenCalled();
  unmount();
});

test('keeps the previous order on failed save', async () => {
  fetchMock.get(endpoint, { result: [] });
  fetchMock.put(endpoint, 500);
  const error = jest.fn();
  const { result, waitFor } = renderHook(() => useDashboardPins(1, error));
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(async () => result.current.togglePin(first));
  expect(result.current.pins).toEqual([]);
  expect(error).toHaveBeenCalledWith(
    'Unable to save pinned dashboards. Please try again.',
  );
  expect(result.current.saving).toBe(false);
});

test('clears old account shortcuts when the user changes', async () => {
  fetchMock.get(endpoint, { result: [1] });
  fetchMock.get('glob:*/api/v1/dashboard/?q=*', { result: [first] });
  const error = jest.fn();
  const { result, waitFor, rerender } = renderHook(
    ({ userId }) => useDashboardPins(userId, error),
    { initialProps: { userId: 1 as number | undefined } },
  );
  await waitFor(() => expect(result.current.pins).toHaveLength(1));
  rerender({ userId: undefined });
  expect(result.current.pins).toEqual([]);
  expect(result.current.loading).toBe(false);
});

test('reports failed loading and retries without clearing server preferences', async () => {
  let failed = true;
  fetchMock.get(endpoint, () => (failed ? 500 : { result: [] }));
  const { result, waitFor } = renderHook(() => useDashboardPins(1, jest.fn()));
  await waitFor(() => expect(result.current.failed).toBe(true));
  expect(result.current.loading).toBe(false);
  failed = false;
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.failed).toBe(false);
  expect(
    fetchMock.callHistory
      .calls()
      .every(call => (call.options.method ?? 'GET').toUpperCase() === 'GET'),
  ).toBe(true);
});

test('filters visible shortcuts through the access-filtered API without discarding saved order', async () => {
  fetchMock.get(endpoint, { result: [2, 1] });
  fetchMock.get('glob:*/api/v1/dashboard/?q=*', call => ({
    result: decodeURIComponent(call.url).includes('select_columns:!(id)')
      ? [{ id: 2 }]
      : [first, second],
  }));
  const error = jest.fn();
  const { result, waitFor, rerender } = renderHook(
    ({ filters }) => useDashboardPins(1, error, filters),
    {
      initialProps: {
        filters:
          [] as import('src/components/ListView/types').ListViewFilterValue[],
      },
    },
  );
  await waitFor(() =>
    expect(result.current.pins.map(pin => pin.id)).toEqual([2, 1]),
  );
  rerender({ filters: [{ id: 'published', operator: 'eq', value: false }] });
  await waitFor(() =>
    expect(result.current.visiblePins.map(pin => pin.id)).toEqual([2]),
  );
  expect(result.current.pins.map(pin => pin.id)).toEqual([2, 1]);
  expect(
    decodeURIComponent(fetchMock.callHistory.lastCall()?.url ?? ''),
  ).toContain('value:!f');
  expect(
    fetchMock.callHistory
      .calls()
      .every(call => (call.options.method ?? 'GET').toUpperCase() === 'GET'),
  ).toBe(true);
});
