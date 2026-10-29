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
import React, { ComponentProps } from 'react';
import { Provider } from 'react-redux';
import configureStore from 'redux-mock-store';
import thunk from 'redux-thunk';
import { act, render, screen, waitFor } from 'spec/helpers/testing-library';
import { getChartDataRequest } from 'src/components/Chart/chartAction';
import setupErrorMessages from 'src/setup/setupErrorMessages';
import FilterValue from './FilterValue';

jest.mock('src/components/Chart/chartAction', () => ({
  getChartDataRequest: jest.fn(),
}));
jest.mock('@superset-ui/core', () => ({
  ...jest.requireActual('@superset-ui/core'),
  SuperChart: () => null,
}));

const request = jest.mocked(getChartDataRequest);
const makeStore = configureStore([thunk]);
const filter = {
  id: 'time',
  name: '日期',
  filterType: 'filter_custom_time',
  targets: [{ datasetId: 184, column: { name: 'biz_day' } }],
  controlValues: { defaultPreset: 'last_7d', defaultGrain: 'day' },
  defaultDataMask: {},
  dataMask: {},
  cascadeParentIds: [],
  chartsInScope: [1],
} as ComponentProps<typeof FilterValue>['filter'];

beforeAll(setupErrorMessages);
beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue({
    response: { status: 200 },
    json: { result: [{ data: [{ latest_date: '2026-10-20' }] }] },
  } as Awaited<ReturnType<typeof getChartDataRequest>>);
});

function fixture() {
  const store = makeStore({
    dashboardInfo: { id: 85 },
    dashboardState: {
      isRefreshing: false,
      isFiltersRefreshing: false,
      sliceIds: [1],
      directPathToChild: [],
      directPathLastUpdated: 0,
    },
    dashboardLayout: {
      present: {
        'CHART-1': { type: 'CHART', id: 'CHART-1', meta: { chartId: 1 } },
      },
    },
    nativeFilters: { filters: { time: filter } },
    sliceEntities: { slices: { 1: { datasource_id: 184 } } },
  });
  const onChange = jest.fn();
  const tree = (current = filter, refresh = false) => (
    <Provider
      store={
        refresh
          ? makeStore({
              ...store.getState(),
              dashboardState: {
                ...store.getState().dashboardState,
                isFiltersRefreshing: true,
              },
            })
          : store
      }
    >
      <FilterValue
        filter={current}
        dataMaskSelected={{}}
        initializedFilters={new Set()}
        onFilterSelectionChange={onChange}
        inView
        isFilterActive={false}
      />
    </Provider>
  );
  return { tree, onChange };
}

test('loads an unopened date filter freshly without requerying for a historical selection', async () => {
  const { tree } = fixture();
  const { rerender } = render(tree());
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  expect(request).toHaveBeenLastCalledWith(
    expect.objectContaining({ force: true }),
  );
  await act(async () => {});
  rerender(
    tree({
      ...filter,
      dataMask: { ownState: { comparisonStartDate: '2026-08-01' } },
    }),
  );
  await act(async () => {});
  expect(request).toHaveBeenCalledTimes(1);
  request.mockImplementationOnce(() => new Promise(() => {}));
  rerender(tree(filter, true));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(request).toHaveBeenLastCalledWith(
    expect.objectContaining({ force: true }),
  );
});

test('an empty source uses the existing error presentation and never clears a saved selection', async () => {
  request.mockResolvedValueOnce({
    response: { status: 200 },
    json: { result: [{ data: [{ latest_date: null }] }] },
  } as Awaited<ReturnType<typeof getChartDataRequest>>);
  const { tree, onChange } = fixture();
  render(tree());
  await waitFor(() =>
    expect(screen.getByText(/数据集中没有可用日期/)).toBeInTheDocument(),
  );
  expect(onChange).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});
