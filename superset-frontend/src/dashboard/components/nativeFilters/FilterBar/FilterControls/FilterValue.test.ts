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
import {
  shouldApplyFilterOptionsRequestResult,
  shouldLoadFilterOptions,
  shouldStartFilterOptionsRequest,
} from './FilterValue';
import { createElement, useCallback, useState } from 'react';
import { Provider } from 'react-redux';
import {
  act,
  render,
  waitFor,
  fireEvent,
  screen,
  within,
} from 'spec/helpers/testing-library';
import CustomTimeFilterPlugin from 'src/filters/components/CustomTime/CustomTimeFilterPlugin';
import setupErrorMessages from 'src/setup/setupErrorMessages';
import dataMaskReducer from 'src/dataMask/reducer';
import { updateDataMask } from 'src/dataMask/actions';
import configureStore from 'redux-mock-store';
import thunk from 'redux-thunk';
import { SupersetClient } from '@superset-ui/core';
import { FilterBarOrientation } from 'src/dashboard/types';
import { getChartDataRequest } from 'src/components/Chart/chartAction';
import * as cascadeFilterOptions from './cascadeFilterOptions';
import FilterValue from './FilterValue';

jest.mock('src/components/Chart/chartAction', () => ({
  getChartDataRequest: jest.fn(),
}));

jest.mock('./cascadeFilterOptions', () => {
  const actual = jest.requireActual('./cascadeFilterOptions');
  return {
    ...actual,
    getCascadeFilterOptions: jest.fn(actual.getCascadeFilterOptions),
  };
});

const filterOptionsRequestMock =
  cascadeFilterOptions.getCascadeFilterOptions as unknown as jest.Mock;
const chartDataRequestMock = getChartDataRequest as unknown as jest.Mock;
const mockStore = configureStore([thunk]);

const createNativeFilter = (id: string, overrides = {}) => ({
  id,
  name: id,
  filterType: 'filter_custom_time',
  targets: [{ datasetId: 98, column: { name: 'earliest_ship_date' } }],
  chartsInScope: [1],
  ...overrides,
});

const childFilter = {
  id: 'shop',
  name: 'Shop',
  filterType: 'filter_select',
  targets: [{ datasetId: 98, column: { name: 'shop_name' } }],
  defaultDataMask: {},
  controlValues: {},
  cascadeParentIds: [],
  dataMask: {},
};

const createState = (nativeFilters: Record<string, any>) => ({
  dashboardInfo: { id: 44 },
  dashboardState: {
    isRefreshing: false,
    isFiltersRefreshing: false,
    sliceIds: [1],
    directPathToChild: [],
    directPathLastUpdated: 0,
  },
  dashboardLayout: {
    present: {
      'CHART-1': {
        type: 'CHART',
        id: 'CHART-1',
        meta: { chartId: 1 },
      },
    },
  },
  nativeFilters: { filters: nativeFilters },
  sliceEntities: { slices: { 1: { datasource_id: 98 } } },
});

const renderFilterValue = (
  nativeFilters: Record<string, any>,
  dataMaskSelected: Record<string, any> = {},
  initializedFilters: ReadonlySet<string> = new Set(),
) => {
  const store = mockStore(createState(nativeFilters));
  return render(
    createElement(
      Provider,
      { store },
      createElement(FilterValue, {
        filter: childFilter as any,
        dataMaskSelected: dataMaskSelected as any,
        initializedFilters,
        onFilterSelectionChange: jest.fn(),
        inView: true,
        isFilterActive: true,
        orientation: FilterBarOrientation.Vertical,
      }),
    ),
  );
};

beforeEach(() => {
  filterOptionsRequestMock.mockReset();
  filterOptionsRequestMock.mockImplementation(
    jest.requireActual('./cascadeFilterOptions').getCascadeFilterOptions,
  );
  chartDataRequestMock.mockReset();
  chartDataRequestMock.mockResolvedValue({
    response: { status: 200 },
    json: { result: [] },
  });
  jest.spyOn(SupersetClient, 'post').mockResolvedValue({
    json: { result: {} },
  } as any);
  cascadeFilterOptions.clearSellerfoxCascadeFilterOptionsCache();
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('server-search filters preload column metadata before their first interaction', async () => {
  const filter = { ...childFilter, controlValues: { searchAllOptions: true } };
  const store = mockStore(createState({ shop: filter }));
  const props = {
    filter: filter as any,
    dataMaskSelected: {},
    onFilterSelectionChange: jest.fn(),
    inView: true,
    isFilterActive: false,
    orientation: FilterBarOrientation.Vertical,
  };
  const view = render(
    createElement(Provider, { store }, createElement(FilterValue, props)),
  );
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1),
  );
  view.rerender(
    createElement(
      Provider,
      { store },
      createElement(FilterValue, { ...props, isFilterActive: true }),
    ),
  );
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1),
  );
});

test('a superseded exact search uses cascade_filter_options, aborts prior signal, and never falls back to chart/data', async () => {
  filterOptionsRequestMock.mockImplementation(() => new Promise(() => {}));
  const filter = { ...childFilter, dataMask: { ownState: { search: 'a' } } };
  const store = mockStore(createState({ shop: filter }));
  const props = {
    filter: filter as any,
    dataMaskSelected: {},
    onFilterSelectionChange: jest.fn(),
    inView: true,
    isFilterActive: true,
    orientation: FilterBarOrientation.Vertical,
  };
  const view = render(
    createElement(Provider, { store }, createElement(FilterValue, props)),
  );
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1),
  );
  expect(chartDataRequestMock).not.toHaveBeenCalled();
  expect(filterOptionsRequestMock.mock.calls[0][5]).toEqual(
    expect.objectContaining({
      search: { column: 'shop_name', value: 'a' },
    }),
  );
  const first = filterOptionsRequestMock.mock.calls[0][5]
    .signal as AbortSignal;
  view.rerender(
    createElement(
      Provider,
      { store },
      createElement(FilterValue, {
        ...props,
        filter: { ...filter, dataMask: { ownState: { search: 'ab' } } } as any,
      }),
    ),
  );
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(2),
  );
  expect(chartDataRequestMock).not.toHaveBeenCalled();
  const second = filterOptionsRequestMock.mock.calls[1][5]
    .signal as AbortSignal;
  expect(first.aborted).toBe(true);
  expect(second.aborted).toBe(false);
  view.unmount();
  expect(second.aborted).toBe(true);
});

describe('FilterValue request lifecycle guards', () => {
  test('starts a new options request when query context changes during an in-flight request', () => {
    expect(
      shouldStartFilterOptionsRequest({
        isRefreshing: true,
        formDataChanged: true,
        ownStateChanged: false,
        shouldRefresh: false,
      }),
    ).toBe(true);
  });

  test('does not duplicate refresh-only requests while a refresh request is already in flight', () => {
    expect(
      shouldStartFilterOptionsRequest({
        isRefreshing: true,
        formDataChanged: false,
        ownStateChanged: false,
        shouldRefresh: true,
      }),
    ).toBe(false);
  });

  test('does not start a first options request while a filter has not been opened', () => {
    expect(
      shouldLoadFilterOptions({
        defaultToFirstItem: false,
        hasLoadedOptions: false,
        isFilterActive: false,
      }),
    ).toBe(false);
    expect(
      shouldStartFilterOptionsRequest({
        isRefreshing: false,
        formDataChanged: true,
        ownStateChanged: false,
        shouldRefresh: false,
        shouldLoadOptions: false,
        hasLoadedOptions: false,
      }),
    ).toBe(false);
  });

  test('allows a batchable filter to preload its first options request', () => {
    expect(
      shouldLoadFilterOptions({
        defaultToFirstItem: false,
        hasLoadedOptions: false,
        isFilterActive: false,
        isBatchableFilter: true,
      }),
    ).toBe(true);
    expect(
      shouldStartFilterOptionsRequest({
        isRefreshing: false,
        formDataChanged: false,
        ownStateChanged: false,
        shouldRefresh: false,
        shouldLoadOptions: true,
        hasLoadedOptions: false,
      }),
    ).toBe(true);
  });

  test('preloads a range filter to obtain its minimum and maximum', () => {
    expect(
      shouldLoadFilterOptions({
        defaultToFirstItem: false,
        hasLoadedOptions: false,
        isFilterActive: false,
        isRangeFilter: true,
      }),
    ).toBe(true);
  });

  test('preloads the latest date without opening the custom time filter', () => {
    expect(
      shouldLoadFilterOptions({
        defaultToFirstItem: false,
        hasLoadedOptions: false,
        isFilterActive: false,
        isTimeFilter: true,
      }),
    ).toBe(true);
  });

  test('starts the first options request when a filter is opened', () => {
    expect(
      shouldLoadFilterOptions({
        defaultToFirstItem: false,
        hasLoadedOptions: false,
        isFilterActive: true,
      }),
    ).toBe(true);
    expect(
      shouldStartFilterOptionsRequest({
        isRefreshing: false,
        formDataChanged: false,
        ownStateChanged: false,
        shouldRefresh: false,
        shouldLoadOptions: true,
        hasLoadedOptions: false,
      }),
    ).toBe(true);
  });

  test('keeps loading options for filters that need an initial first item default', () => {
    expect(
      shouldLoadFilterOptions({
        defaultToFirstItem: true,
        hasLoadedOptions: false,
        isFilterActive: false,
      }),
    ).toBe(true);
  });

  test('allows already loaded filters to refresh their options', () => {
    expect(
      shouldLoadFilterOptions({
        defaultToFirstItem: false,
        hasLoadedOptions: true,
        isFilterActive: false,
      }),
    ).toBe(true);
    expect(
      shouldStartFilterOptionsRequest({
        isRefreshing: false,
        formDataChanged: false,
        ownStateChanged: false,
        shouldRefresh: true,
        shouldLoadOptions: true,
        hasLoadedOptions: true,
      }),
    ).toBe(true);
  });

  test('applies only the latest request for the current dashboard', () => {
    expect(
      shouldApplyFilterOptionsRequestResult({
        requestId: 3,
        currentRequestId: 3,
        requestDashboardId: 44,
        currentDashboardId: 44,
      }),
    ).toBe(true);
    expect(
      shouldApplyFilterOptionsRequestResult({
        requestId: 2,
        currentRequestId: 3,
        requestDashboardId: 44,
        currentDashboardId: 44,
      }),
    ).toBe(false);
    expect(
      shouldApplyFilterOptionsRequestResult({
        requestId: 3,
        currentRequestId: 3,
        requestDashboardId: 44,
        currentDashboardId: 51,
      }),
    ).toBe(false);
  });
});

describe('FilterValue custom time dependency integration', () => {
  test.each([
    ['pending', createNativeFilter('time')],
    ['invalid', createNativeFilter('time')],
    [
      'conflict',
      {
        timeA: createNativeFilter('timeA', {
          defaultDataMask: {
            extraFormData: { time_range: '2026-01-01 : 2026-01-07' },
          },
        }),
        timeB: createNativeFilter('timeB', {
          defaultDataMask: {
            extraFormData: { time_range: '2026-02-01 : 2026-02-07' },
          },
        }),
      },
    ],
  ])(
    'does not request cascade or chart data when the time dependency is %s',
    async (status, timeFilters) => {
      const nativeFilters = {
        ...(status === 'conflict'
          ? timeFilters
          : { time: timeFilters as Record<string, any> }),
        shop: childFilter,
      };
      const selected =
        status === 'invalid'
          ? {
              time: {
                id: 'time',
                extraFormData: { filters: [] },
                filterState: { value: null },
              },
            }
          : {};
      const initialized = status === 'invalid' ? new Set(['time']) : new Set();

      renderFilterValue(nativeFilters, selected, initialized);

      await waitFor(() => {
        expect(filterOptionsRequestMock).not.toHaveBeenCalled();
        expect(chartDataRequestMock).not.toHaveBeenCalled();
      });
    },
  );

  test('retries the child with the selected time range after a blocked parent becomes valid', async () => {
    const nativeFilters = {
      time: createNativeFilter('time'),
      shop: childFilter,
    };
    const initiallyCleared = {
      time: {
        id: 'time',
        extraFormData: { filters: [] },
        filterState: { value: null },
      },
    };
    const initialized = new Set(['time']);
    const { rerender } = renderFilterValue(
      nativeFilters,
      initiallyCleared,
      initialized,
    );

    await waitFor(() => {
      expect(filterOptionsRequestMock).not.toHaveBeenCalled();
      expect(chartDataRequestMock).not.toHaveBeenCalled();
    });

    const selectedRange = '2026-03-01 : 2026-03-31';
    const validDataMask = {
      time: {
        id: 'time',
        extraFormData: {
          filters: [
            {
              col: 'earliest_ship_date',
              op: 'TEMPORAL_RANGE',
              val: selectedRange,
            },
          ],
        },
        filterState: { value: selectedRange },
      },
    };

    rerender(
      createElement(
        Provider,
        { store: mockStore(createState(nativeFilters)) },
        createElement(FilterValue, {
          filter: childFilter as any,
          dataMaskSelected: validDataMask as any,
          initializedFilters: initialized,
          onFilterSelectionChange: jest.fn(),
          inView: true,
          isFilterActive: true,
          orientation: FilterBarOrientation.Vertical,
        }),
      ),
    );

    await waitFor(() => {
      expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1);
    });
    expect(SupersetClient.post).toBeDefined();
    const request = await waitFor(() => {
      const call = (SupersetClient.post as unknown as jest.Mock).mock.calls[0];
      expect(call).toBeDefined();
      return call[0];
    });
    expect(request.jsonPayload).toEqual(
      expect.objectContaining({ time_range: selectedRange }),
    );
    expect(chartDataRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        formData: expect.objectContaining({
          extra_form_data: { time_range: selectedRange },
        }),
      }),
    );
  });
});

test('a contains preview keeps the batch cascade path and its five-name search', async () => {
  const original = childFilter.dataMask;
  const controls = childFilter.controlValues;
  childFilter.controlValues = { allowFuzzyMatch: true };
  childFilter.dataMask = {
    filterState: { value: ['品牌'], matchMode: 'contains' },
    ownState: { search: '品牌', searchMatchMode: 'contains' },
  };
  filterOptionsRequestMock.mockResolvedValueOnce({
    shop_name: { data: [], colnames: ['shop_name'], coltypes: [1] },
  });
  try {
    renderFilterValue({ shop: childFilter });
    await waitFor(() =>
      expect(filterOptionsRequestMock).toHaveBeenCalledWith(
        44,
        98,
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.objectContaining({
          search: { column: 'shop_name', value: '品牌' },
        }),
      ),
    );
    expect(chartDataRequestMock).not.toHaveBeenCalled();
  } finally {
    childFilter.dataMask = original;
    childFilter.controlValues = controls;
  }
});

test.each(['resolve', 'reject'])(
  'an old %s after the time parent becomes invalid cannot query or restore old options',
  async outcome => {
    let settle!: (value?: any) => void;
    const pending = new Promise((resolve, reject) => {
      settle = outcome === 'resolve' ? resolve : reject;
    });
    filterOptionsRequestMock.mockImplementationOnce(() => pending);
    const filters = { time: createNativeFilter('time'), shop: childFilter };
    const selected = {
      time: {
        id: 'time',
        extraFormData: { time_range: '2026-10-01 : 2026-11-01' },
      },
    };
    const initialized = new Set(['time']);
    const { rerender } = renderFilterValue(filters, selected, initialized);
    await waitFor(() =>
      expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1),
    );
    rerender(
      createElement(
        Provider,
        { store: mockStore(createState(filters)) },
        createElement(FilterValue, {
          filter: childFilter as any,
          dataMaskSelected: {
            time: {
              id: 'time',
              extraFormData: {},
              filterState: { value: null },
            },
          } as any,
          initializedFilters: initialized,
          onFilterSelectionChange: jest.fn(),
          inView: true,
          isFilterActive: true,
          orientation: FilterBarOrientation.Vertical,
        }),
      ),
    );
    await act(async () => {
      settle(outcome === 'resolve' ? {} : new Error('late failed options'));
    });
    expect(chartDataRequestMock).not.toHaveBeenCalled();
  },
);

test('changing only B or turning comparison off reloads candidate options with the same A', async () => {
  (SupersetClient.post as jest.Mock).mockResolvedValue({
    json: {
      result: {
        shop_name: { data: [], colnames: ['shop_name'], coltypes: [1] },
      },
    },
  });
  const filters = { time: createNativeFilter('time'), shop: childFilter };
  const current = '2026-10-01 : 2026-11-01';
  const mask = (comparison: string) => ({
    time: {
      id: 'time',
      extraFormData: {
        time_range: current,
        filters: [
          { col: 'earliest_ship_date', op: 'TEMPORAL_RANGE', val: current },
        ],
        custom_form_data: {
          custom_period_comparison: {
            currentTimeRange: current,
            comparisonTimeRange: comparison,
            timeColumn: 'earliest_ship_date',
          },
        },
      },
    },
  });
  const { rerender } = renderFilterValue(
    filters,
    mask('2025-10-01 : 2025-11-01'),
    new Set(['time']),
  );
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1),
  );
  const rerenderWith = (comparison: string, enabled: boolean) => {
    const state = createState(filters) as any;
    state.dashboardState.dashboardChartControls = {
      timeCompareEnabled: enabled,
      showValueEnabled: true,
    };
    rerender(
      createElement(
        Provider,
        { store: mockStore(state) },
        createElement(FilterValue, {
          filter: childFilter as any,
          dataMaskSelected: mask(comparison) as any,
          initializedFilters: new Set(['time']),
          onFilterSelectionChange: jest.fn(),
          inView: true,
          isFilterActive: true,
          orientation: FilterBarOrientation.Vertical,
        }),
      ),
    );
  };
  rerenderWith('2024-10-01 : 2024-11-01', true);
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(2),
  );
  rerenderWith('2024-10-01 : 2024-11-01', false);
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(3),
  );
  expect(filterOptionsRequestMock.mock.calls[2][5].comparisonEnabled).toBe(
    false,
  );
  const payloads = (SupersetClient.post as jest.Mock).mock.calls.map(
    call => call[0].jsonPayload,
  );
  expect(payloads.map(payload => payload.comparison_time_ranges)).toEqual([
    ['2025-10-01 : 2025-11-01'],
    ['2024-10-01 : 2024-11-01'],
    undefined,
  ]);
  expect(payloads.every(payload => payload.time_range === current)).toBe(true);
  expect(chartDataRequestMock).not.toHaveBeenCalled();
});

test('failed comparison candidate queries never fall back to current-period-only options', async () => {
  setupErrorMessages();
  let reject!: (error: Error) => void;
  filterOptionsRequestMock.mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  const current = '2026-10-01 : 2026-11-01';
  renderFilterValue(
    { time: createNativeFilter('time'), shop: childFilter },
    {
      time: {
        id: 'time',
        extraFormData: {
          time_range: current,
          filters: [
            { col: 'earliest_ship_date', op: 'TEMPORAL_RANGE', val: current },
          ],
          time_compare: ['1 month ago'],
        },
      },
    } as any,
    new Set(['time']),
  );
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1),
  );
  await act(async () =>
    reject(new Error('temporary comparison options failure')),
  );
  expect(
    screen.getByText('temporary comparison options failure'),
  ).toBeInTheDocument();
  expect(chartDataRequestMock).not.toHaveBeenCalled();
});

test.each([false, true])(
  'real CustomTime invalid draft recovers child options, pending candidates=%s',
  async pending => {
    (SupersetClient.post as jest.Mock).mockResolvedValue({
      json: {
        result: {
          shop_name: {
            data: [{ shop_name: 'Shop A' }],
            colnames: ['shop_name'],
            coltypes: [1],
          },
        },
      },
    });
    const filters = { time: createNativeFilter('time'), shop: childFilter };
    const store = mockStore(createState(filters));
    const current = '2026-10-16 : 2026-10-23';
    setupErrorMessages();
    const emitted = jest.fn();
    function Harness() {
      const [selected, setSelected] = useState<Record<string, any>>({
        shop: {
          id: 'shop',
          filterState: { value: ['Shop A'] },
          extraFormData: {},
        },
      });
      const select = useCallback((mask: any) => {
        emitted(mask);
        setSelected(previous =>
          dataMaskReducer(previous as any, updateDataMask('time', mask)),
        );
      }, []);
      return createElement(
        Provider,
        { store },
        createElement(CustomTimeFilterPlugin, {
          formData: {
            groupby: ['earliest_ship_date'],
            defaultGrain: 'day',
            enableCustomComparison: true,
          },
          filterState: selected.time?.filterState || {
            value: current,
            grain: 'day',
          },
          ownState: selected.time?.ownState || {},
          setDataMask: select,
          width: 215,
        }),
        createElement(FilterValue, {
          filter: { ...childFilter, dataMask: selected.shop } as any,
          dataMaskSelected: selected as any,
          initializedFilters: new Set(['time']),
          onFilterSelectionChange: jest.fn(),
          inView: true,
          isFilterActive: true,
          orientation: FilterBarOrientation.Vertical,
        }),
        createElement(
          'output',
          { 'aria-label': 'selected shops' },
          JSON.stringify(selected.shop.filterState.value),
        ),
      );
    }
    render(createElement(Harness));
    await waitFor(() =>
      expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1),
    );
    let resolveCandidates!: (result: any) => void;
    if (pending) {
      (SupersetClient.post as jest.Mock).mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveCandidates = resolve;
          }),
      );
    }
    const details = screen
      .getByRole('group', { name: '对比期间' })
      .querySelector('details')!;
    fireEvent.click(within(details).getByText('对比期间'));
    const picker = within(screen.getByRole('group', { name: '对比开始日期' }));
    fireEvent.change(picker.getByLabelText('快速跳转月份'), {
      target: { value: '2026-10-01' },
    });
    fireEvent.click(picker.getByRole('button', { name: '2026-10-09' }));
    fireEvent.click(screen.getByRole('button', { name: '修改对比结束日期' }));
    const endPicker = within(
      screen.getByRole('group', { name: '对比结束日期' }),
    );
    fireEvent.change(endPicker.getByLabelText('快速跳转月份'), {
      target: { value: '2026-10-01' },
    });
    fireEvent.click(endPicker.getByRole('button', { name: '2026-10-08' }));
    await waitFor(() =>
      expect(
        screen.getByText('Custom comparison period is invalid'),
      ).toBeInTheDocument(),
    );
    expect(emitted.mock.calls.at(-1)[0].filterState.validateStatus).toBe(
      'error',
    );
    fireEvent.click(endPicker.getByRole('button', { name: '2026-10-15' }));
    await waitFor(() => {
      expect(
        emitted.mock.calls.at(-1)[0].filterState.validateStatus,
      ).toBeUndefined();
      expect(
        screen.queryByText('Custom comparison period is invalid'),
      ).not.toBeInTheDocument();
    });
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(3);
    expect(screen.getByLabelText('selected shops')).toHaveTextContent(
      '["Shop A"]',
    );
    if (pending) {
      await act(async () =>
        resolveCandidates({
          json: {
            result: {
              shop_name: {
                data: [{ shop_name: 'Shop A' }],
                colnames: ['shop_name'],
                coltypes: [1],
              },
            },
          },
        }),
      );
    }
    expect(
      (SupersetClient.post as jest.Mock).mock.calls.at(-1)[0].jsonPayload
        .comparison_time_ranges,
    ).toEqual(['2026-10-09 : 2026-10-16']);
    fireEvent.click(screen.getByRole('button', { name: '修改对比结束日期' }));
    fireEvent.change(endPicker.getByLabelText('快速跳转月份'), {
      target: { value: '2026-10-01' },
    });
    fireEvent.click(endPicker.getByRole('button', { name: '2026-10-08' }));
    await waitFor(() =>
      expect(
        screen.getByText('Custom comparison period is invalid'),
      ).toBeInTheDocument(),
    );
    fireEvent.click(endPicker.getByRole('button', { name: '2026-10-15' }));
    await waitFor(() =>
      expect(
        screen.queryByText('Custom comparison period is invalid'),
      ).not.toBeInTheDocument(),
    );
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(4);
  },
);

test('non-query ownState updates (coltypeMap / empty search) do not duplicate cascade_filter_options requests', async () => {
  filterOptionsRequestMock.mockResolvedValue({
    shop_name: {
      colnames: ['shop_name'],
      coltypes: [1],
      data: [{ shop_name: 'Shop A' }],
      rowcount: 1,
    },
  });
  const filter = { ...childFilter, controlValues: { searchAllOptions: true } };
  const store = mockStore(createState({ shop: filter }));
  const props = {
    filter: filter as any,
    dataMaskSelected: {},
    onFilterSelectionChange: jest.fn(),
    inView: true,
    isFilterActive: false,
    orientation: FilterBarOrientation.Vertical,
  };
  const view = render(
    createElement(Provider, { store }, createElement(FilterValue, props)),
  );
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1),
  );
  view.rerender(
    createElement(
      Provider,
      { store },
      createElement(FilterValue, {
        ...props,
        filter: {
          ...filter,
          dataMask: {
            ownState: {
              coltypeMap: { shop_name: 1 },
              search: '',
              searchMatchMode: 'exact',
            },
          },
        } as any,
      }),
    ),
  );
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1);
  expect(chartDataRequestMock).not.toHaveBeenCalled();
});

test('hidden inactive-tab filter pauses background cascade refreshes until visible again', async () => {
  filterOptionsRequestMock.mockResolvedValue({
    shop_name: {
      colnames: ['shop_name'],
      coltypes: [1],
      data: [{ shop_name: 'Shop A' }],
      rowcount: 1,
    },
  });
  const parentFilter = {
    id: 'country',
    name: 'Country',
    filterType: 'filter_select',
    targets: [{ datasetId: 98, column: { name: 'country' } }],
    chartsInScope: [1],
    scope: { rootPath: ['ROOT_ID'], excluded: [] },
  };
  const dependentChildFilter = {
    ...childFilter,
    cascadeParentIds: ['country'],
  };
  const store = mockStore(
    createState({ country: parentFilter, shop: dependentChildFilter }),
  );
  const baseProps = {
    filter: dependentChildFilter as any,
    dataMaskSelected: {},
    onFilterSelectionChange: jest.fn(),
    inView: true,
    isFilterActive: false,
    orientation: FilterBarOrientation.Vertical,
  };
  const view = render(
    createElement(Provider, { store }, createElement(FilterValue, baseProps)),
  );
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1),
  );

  // Switch away to another tab (inView=false) and update parent filter: no background fetch.
  const updatedMask = {
    country: {
      id: 'country',
      extraFormData: { filters: [{ col: 'country', op: 'IN', val: ['US'] }] },
    },
  };
  view.rerender(
    createElement(
      Provider,
      { store },
      createElement(FilterValue, {
        ...baseProps,
        inView: false,
        dataMaskSelected: updatedMask as any,
      }),
    ),
  );
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(filterOptionsRequestMock).toHaveBeenCalledTimes(1);

  // Return to this tab (inView=true): immediately fetches with the latest parent filter.
  view.rerender(
    createElement(
      Provider,
      { store },
      createElement(FilterValue, {
        ...baseProps,
        inView: true,
        dataMaskSelected: updatedMask as any,
      }),
    ),
  );
  await waitFor(() =>
    expect(filterOptionsRequestMock).toHaveBeenCalledTimes(2),
  );
  expect(chartDataRequestMock).not.toHaveBeenCalled();
});
