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
  act,
  createStore,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import { FeatureFlag, SupersetClient, VizType } from '@superset-ui/core';
import type { DataMask, QueryFormData } from '@superset-ui/core';
import buildMixedQuery from '../../../../../plugins/plugin-chart-echarts/src/MixedTimeseries/buildQuery';
import { updateDataMask } from 'src/dataMask/actions';
import * as redux from 'redux';
import {
  chartRenderingSucceeded,
  chartUpdateSucceeded,
  triggerQuery,
  updateQueryFormData,
} from 'src/components/Chart/chartAction';
import {
  readPersonalChartViewport,
  updatePersonalChartViewport,
} from '../../../util/personalChartViewport';

import * as exploreUtils from 'src/explore/exploreUtils';
import * as chartStateConverter from '../../../util/chartStateConverter';
import { setPivotTemplateLibrary } from '../../../actions/personalChartLayout';
import { setDatasource } from '../../../actions/datasources';
import { setChartRowLimit } from '../../../actions/chartRowLimits';
import { setDashboardChartControls } from '../../../actions/dashboardState';
import { DEFAULT_DASHBOARD_CHART_CONTROLS } from '../../../util/charts/getDashboardChartControls';
import reducerIndex from 'spec/helpers/reducerIndex';
import { sliceEntitiesForChart as sliceEntities } from 'spec/fixtures/mockSliceEntities';
import mockDatasource from 'spec/fixtures/mockDatasource';
import chartQueries, {
  sliceId as queryId,
} from 'spec/fixtures/mockChartQueries';
import Chart from './Chart';
import {
  pivotTotalsStorageKey,
  readPivotTotals,
  writePivotTotals,
} from '../../../util/pivotTotalsStorage';
import {
  legendStorageKey,
  readLegendState,
  writeLegendState,
} from '../../../util/legendStateStorage';

let capturedChartContainerProps: Record<string, unknown> = {};
const capturedChartContainerHistory: Record<string, unknown>[] = [];
jest.mock('src/components/Chart/ChartContainer', () => {
  const MockChartContainer = (props: Record<string, unknown>) => {
    capturedChartContainerProps = props;
    capturedChartContainerHistory.push(props);
    return (
      <div data-test="chart-container" data-personal-sort-scroll="table" />
    );
  };
  return { __esModule: true, default: MockChartContainer };
});

const props = {
  id: queryId,
  width: 100,
  height: 100,
  updateSliceName() {},
  // from redux
  maxRows: 500, // will be overwritten with SQL_MAX_ROW from conf
  formData: chartQueries[queryId].form_data,
  datasource: (mockDatasource as Record<string, unknown>)[
    sliceEntities.slices[queryId].datasource
  ],
  sliceName: sliceEntities.slices[queryId].slice_name,
  timeout: 60,
  filters: {},
  refreshChart() {},
  toggleExpandSlice() {},
  addFilter() {},
  logEvent() {},
  handleToggleFullSize() {},
  changeFilter() {},
  setFocusedFilterField() {},
  unsetFocusedFilterField() {},
  addSuccessToast() {},
  addDangerToast() {},
  exportCSV() {},
  exportFullCSV() {},
  exportXLSX() {},
  exportFullXLSX() {},
  componentId: 'test',
  dashboardId: 111,
};

const defaultState = {
  charts: chartQueries,
  sliceEntities: {
    ...sliceEntities,
    slices: {
      [queryId]: {
        ...sliceEntities.slices[queryId],
        description_markdown: 'markdown',
        owners: [],
        viz_type: VizType.Table,
      },
    },
  },
  datasources: mockDatasource,
  dashboardState: { editMode: false, expandedSlices: {} },
  dashboardInfo: {
    id: props.dashboardId,
    superset_can_explore: false,
    superset_can_share: false,
    superset_can_csv: false,
    common: { conf: { SUPERSET_WEBSERVER_TIMEOUT: 0, SQL_MAX_ROW: 666 } },
  },
  dashboardLayout: {
    present: {},
    past: [],
    future: [],
  },
};

function setup(
  overrideProps: Record<string, unknown> = {},
  overrideState: Record<string, unknown> = {},
) {
  return render(<Chart {...props} {...overrideProps} />, {
    useRedux: true,
    useRouter: true,
    initialState: { ...defaultState, ...overrideState },
  });
}

const refreshChart = jest.fn();
const logEvent = jest.fn();
const changeFilter = jest.fn();
const addSuccessToast = jest.fn();
const addDangerToast = jest.fn();
const toggleExpandSlice = jest.fn();
const setFocusedFilterField = jest.fn();
const unsetFocusedFilterField = jest.fn();
beforeAll(() => {
  jest.spyOn(redux, 'bindActionCreators').mockImplementation(() => ({
    refreshChart,
    logEvent,
    changeFilter,
    addSuccessToast,
    addDangerToast,
    toggleExpandSlice,
    setFocusedFilterField,
    unsetFocusedFilterField,
  }));
});

afterEach(() => {
  jest.clearAllMocks();
  capturedChartContainerHistory.length = 0;
});

test('should render a SliceHeader', () => {
  const { getByTestId, container } = setup();
  expect(getByTestId('slice-header')).toBeInTheDocument();
  expect(container.querySelector('.slice_description')).not.toBeInTheDocument();
});

test('should render a ChartContainer', () => {
  const { getByTestId } = setup();
  expect(getByTestId('chart-container')).toBeInTheDocument();
});

test('should trigger a query when dashboard chart controls change', async () => {
  const store = createStore(
    {
      ...defaultState,
      dashboardState: {
        ...defaultState.dashboardState,
        dashboardChartControls: DEFAULT_DASHBOARD_CHART_CONTROLS,
      },
    },
    reducerIndex,
  );
  const dispatchSpy = jest.spyOn(store, 'dispatch');

  render(<Chart {...props} />, {
    store,
    useRouter: true,
  });

  store.dispatch(
    setDashboardChartControls({
      ...DEFAULT_DASHBOARD_CHART_CONTROLS,
      showValueEnabled: false,
    }),
  );

  await waitFor(() => {
    expect(dispatchSpy).toHaveBeenCalledWith({
      type: 'TRIGGER_QUERY',
      value: true,
      key: queryId,
    });
    expect(capturedChartContainerProps.formData).toEqual(
      expect.objectContaining({ show_value: false }),
    );
  });
});

test('should render a description if it has one and isExpanded=true', () => {
  const { container } = setup(
    {},
    {
      dashboardState: {
        ...defaultState.dashboardState,
        expandedSlices: { [props.id]: true },
      },
    },
  );
  expect(container.querySelector('.slice_description')).toBeInTheDocument();
});

test('should call refreshChart when SliceHeader calls forceRefresh', () => {
  const { getByText, getByRole } = setup({});
  fireEvent.click(getByRole('button', { name: 'More Options' }));
  fireEvent.click(getByText('Force refresh'));
  expect(refreshChart).toHaveBeenCalled();
});

/* oxlint-disable-next-line jest/no-disabled-tests */
test.skip('should call changeFilter when ChartContainer calls changeFilter', () => {
  const mockChangeFilter = jest.fn();
  const wrapper = setup({ changeFilter: mockChangeFilter }) as any;
  wrapper.instance().changeFilter();
  expect((mockChangeFilter as any).callCount).toBe(1);
});

test('should call exportChart when exportCSV is clicked', async () => {
  const stubbedExportCSV = jest
    .spyOn(exploreUtils, 'exportChart')
    .mockImplementation((() => {}) as any);
  const { findByText, getByRole } = setup(
    {},
    {
      dashboardInfo: { ...defaultState.dashboardInfo, superset_can_csv: true },
    },
  );
  fireEvent.click(getByRole('button', { name: 'More Options' }));
  fireEvent.mouseOver(getByRole('menuitem', { name: 'Download right' }));
  const exportAction = await findByText('Export to .CSV');
  fireEvent.click(exportAction);
  expect(stubbedExportCSV).toHaveBeenCalledTimes(1);
  expect(stubbedExportCSV).toHaveBeenCalledWith(
    expect.objectContaining({
      formData: expect.objectContaining({
        dashboardId: 111,
      }),
      resultType: 'full',
      resultFormat: 'csv',
    }),
  );
  stubbedExportCSV.mockRestore();
});

test('should call exportChart with row_limit props.maxRows when exportFullCSV is clicked', async () => {
  (global as any).featureFlags = {
    [FeatureFlag.AllowFullCsvExport]: true,
  };
  const stubbedExportCSV = jest
    .spyOn(exploreUtils, 'exportChart')
    .mockImplementation((() => {}) as any);
  const { findByText, getByRole } = setup(
    {},
    {
      dashboardInfo: { ...defaultState.dashboardInfo, superset_can_csv: true },
    },
  );
  fireEvent.click(getByRole('button', { name: 'More Options' }));
  fireEvent.mouseOver(getByRole('menuitem', { name: 'Download right' }));
  const exportAction = await findByText('Export to full .CSV');
  fireEvent.click(exportAction);
  expect(stubbedExportCSV).toHaveBeenCalledTimes(1);
  expect(stubbedExportCSV).toHaveBeenCalledWith(
    expect.objectContaining({
      formData: expect.objectContaining({
        row_limit: 666,
        dashboardId: 111,
      }),
      resultType: 'full',
      resultFormat: 'csv',
    }),
  );
  stubbedExportCSV.mockRestore();
});

test('should call exportChart when exportXLSX is clicked', async () => {
  const stubbedExportXLSX = jest
    .spyOn(exploreUtils, 'exportChart')
    .mockImplementation((() => {}) as any);
  const { findByText, getByRole } = setup(
    {},
    {
      dashboardInfo: { ...defaultState.dashboardInfo, superset_can_csv: true },
    },
  );
  fireEvent.click(getByRole('button', { name: 'More Options' }));
  fireEvent.mouseOver(getByRole('menuitem', { name: 'Download right' }));
  const exportAction = await findByText('Export to Excel');
  fireEvent.click(exportAction);
  expect(stubbedExportXLSX).toHaveBeenCalledTimes(1);
  expect(stubbedExportXLSX).toHaveBeenCalledWith(
    expect.objectContaining({
      resultType: 'full',
      resultFormat: 'xlsx',
    }),
  );
  stubbedExportXLSX.mockRestore();
});

test('should call exportChart with row_limit props.maxRows when exportFullXLSX is clicked', async () => {
  (global as any).featureFlags = {
    [FeatureFlag.AllowFullCsvExport]: true,
  };
  const stubbedExportXLSX = jest
    .spyOn(exploreUtils, 'exportChart')
    .mockImplementation((() => {}) as any);
  const { findByText, getByRole } = setup(
    {},
    {
      dashboardInfo: { ...defaultState.dashboardInfo, superset_can_csv: true },
    },
  );
  fireEvent.click(getByRole('button', { name: 'More Options' }));
  fireEvent.mouseOver(getByRole('menuitem', { name: 'Download right' }));
  const exportAction = await findByText('Export to full Excel');
  fireEvent.click(exportAction);
  expect(stubbedExportXLSX).toHaveBeenCalledTimes(1);
  expect(stubbedExportXLSX).toHaveBeenCalledWith(
    expect.objectContaining({
      formData: expect.objectContaining({
        row_limit: 666,
        dashboardId: 111,
      }),
      resultType: 'full',
      resultFormat: 'xlsx',
    }),
  );

  stubbedExportXLSX.mockRestore();
});

test('should re-render when chart becomes visible', () => {
  const { rerender, getByTestId } = setup({ isComponentVisible: false });
  expect(getByTestId('chart-container')).toBeInTheDocument();

  rerender(<Chart {...props} isComponentVisible />);
  expect(getByTestId('chart-container')).toBeInTheDocument();
});

test('should re-render when componentId changes', () => {
  const { rerender, getByTestId } = setup({
    isComponentVisible: true,
    componentId: 'test-1',
  });
  expect(getByTestId('chart-container')).toBeInTheDocument();

  rerender(<Chart {...props} isComponentVisible componentId="test-2" />);
  expect(getByTestId('chart-container')).toBeInTheDocument();
});

test('should re-render when cacheBusterProp changes', () => {
  const { rerender, getByTestId } = setup({
    isComponentVisible: true,
    cacheBusterProp: 'v1',
  });
  expect(getByTestId('chart-container')).toBeInTheDocument();

  rerender(<Chart {...props} isComponentVisible cacheBusterProp="v2" />);
  expect(getByTestId('chart-container')).toBeInTheDocument();
});

test('should handle chart state conversion when converter exists', () => {
  const mockChartState = { sortColumn: 'column1', sortOrder: 'asc' };
  const mockConvertedState = { sort: [{ columnId: 'column1', order: 'asc' }] };

  jest
    .spyOn(chartStateConverter, 'hasChartStateConverter')
    .mockReturnValue(true);
  jest
    .spyOn(chartStateConverter, 'convertChartStateToOwnState')
    .mockReturnValue(mockConvertedState);

  const { getByTestId } = setup(
    {},
    {
      ...defaultState,
      dashboardState: {
        ...defaultState.dashboardState,
        chartStates: {
          [queryId]: { state: mockChartState },
        },
      },
    },
  );

  expect(getByTestId('chart-container')).toBeInTheDocument();
  expect(chartStateConverter.hasChartStateConverter).toHaveBeenCalledWith(
    VizType.Table,
  );
});

test('should fallback to formData state when runtime state not available', () => {
  const mockFormDataState = { sortColumn: 'column2', sortOrder: 'desc' };
  const mockConvertedState = { sort: [{ columnId: 'column2', order: 'desc' }] };

  jest
    .spyOn(chartStateConverter, 'hasChartStateConverter')
    .mockReturnValue(true);
  jest
    .spyOn(chartStateConverter, 'convertChartStateToOwnState')
    .mockReturnValue(mockConvertedState);

  const { getByTestId } = setup(
    {},
    {
      ...defaultState,
      charts: {
        ...defaultState.charts,
        [queryId]: {
          ...defaultState.charts[queryId],
          form_data: {
            ...defaultState.charts[queryId].form_data,
            table_state: mockFormDataState,
          },
        },
      },
    },
  );

  expect(getByTestId('chart-container')).toBeInTheDocument();
});

test('should not show a close button on chart error banners', () => {
  const { queryByRole } = setup(
    {},
    {
      ...defaultState,
      charts: {
        ...defaultState.charts,
        [queryId]: {
          ...defaultState.charts[queryId],
          chartStatus: 'failed',
          chartAlert: 'Something went wrong',
          queriesResponse: [
            {
              message: 'Something went wrong',
              errors: [],
            },
          ],
        },
      },
    },
  );

  expect(queryByRole('button', { name: /close/i })).not.toBeInTheDocument();
});

test('should handle chart state when no converter exists', () => {
  jest
    .spyOn(chartStateConverter, 'hasChartStateConverter')
    .mockReturnValue(false);
  jest.spyOn(chartStateConverter, 'convertChartStateToOwnState');

  const { getByTestId } = setup(
    {},
    {
      ...defaultState,
      dashboardState: {
        ...defaultState.dashboardState,
        chartStates: {
          [queryId]: { state: { someState: 'value' } },
        },
      },
    },
  );

  expect(getByTestId('chart-container')).toBeInTheDocument();
  expect(
    chartStateConverter.convertChartStateToOwnState,
  ).not.toHaveBeenCalled();
});

test('should merge base ownState with converted chart state', () => {
  const baseOwnState = { existingProp: 'value' };
  const mockChartState = { sortColumn: 'column1', sortOrder: 'asc' };
  const mockConvertedState = { sort: [{ columnId: 'column1', order: 'asc' }] };

  jest
    .spyOn(chartStateConverter, 'hasChartStateConverter')
    .mockReturnValue(true);
  jest
    .spyOn(chartStateConverter, 'convertChartStateToOwnState')
    .mockReturnValue(mockConvertedState);

  const { getByTestId } = setup(
    {},
    {
      ...defaultState,
      dataMask: {
        [queryId]: {
          ownState: baseOwnState,
        },
      },
      dashboardState: {
        ...defaultState.dashboardState,
        chartStates: {
          [queryId]: { state: mockChartState },
        },
      },
    },
  );

  expect(getByTestId('chart-container')).toBeInTheDocument();
});

test('should re-query when persisted comparison differs from the last query', async () => {
  const chartWithOldComparison = {
    ...chartQueries[queryId],
    triggerQuery: false,
    latestQueryFormData: {
      ...(chartQueries[queryId].latestQueryFormData || {}),
      time_compare: ['1 day ago'],
      extra_form_data: { time_compare: ['1 day ago'] },
    },
  };
  const store = createStore(
    {
      ...defaultState,
      charts: { ...chartQueries, [queryId]: chartWithOldComparison },
      dashboardState: {
        ...defaultState.dashboardState,
        dashboardChartControls: {
          timeCompareEnabled: false,
          showValueEnabled: true,
        },
      },
    },
    reducerIndex,
  );
  const dispatchSpy = jest.spyOn(store, 'dispatch');

  render(<Chart {...props} />, { store, useRouter: true });

  await waitFor(() => {
    expect(dispatchSpy).toHaveBeenCalledWith({
      type: 'TRIGGER_QUERY',
      value: true,
      key: queryId,
    });
  });
});
test('should pass filterState from dataMask to ChartContainer', () => {
  const mockFilterState = { value: ['bar'], selectedValues: ['bar'] };

  setup(
    {},
    {
      ...defaultState,
      dataMask: {
        [queryId]: {
          filterState: mockFilterState,
        },
      },
    },
  );

  expect(capturedChartContainerProps).toHaveProperty(
    'filterState',
    mockFilterState,
  );
});

const rememberedLayout = {
  version: 1,
  ordered_metric_ids: ['profit', 'sales'],
  hidden_metric_ids: ['sales'],
  frozen_column_key: 'profit',
};
const previousLayout = {
  version: 1,
  ordered_metric_ids: ['sales', 'profit'],
  hidden_metric_ids: [],
};
function setupPivot(
  userId?: number,
  overrideProps: Record<string, unknown> = {},
  extraFormData: Record<string, unknown> = {},
  extraState: Record<string, unknown> = {},
) {
  return setup(overrideProps, {
    user: { userId },
    charts: {
      ...chartQueries,
      [queryId]: {
        ...chartQueries[queryId],
        form_data: {
          ...chartQueries[queryId].form_data,
          viz_type: VizType.PivotTable,
          metrics: ['sales', 'profit'],
          groupbyRows: ['date', 'lt'],
          rowSubTotals: true,
          colSubTotals: true,
          rowTotals: true,
          colTotals: true,
          ...extraFormData,
        },
      },
    },
    sliceEntities: {
      ...defaultState.sliceEntities,
      slices: {
        [queryId]: {
          ...defaultState.sliceEntities.slices[queryId],
          viz_type: VizType.PivotTable,
        },
      },
    },
    dashboardState: {
      ...defaultState.dashboardState,
      personalChartLayouts: { [queryId]: previousLayout },
      pivotTemplateLibrary: {
        version: 2,
        templates: [
          {
            slot: 1,
            name: '利润布局',
            is_default: false,
            layout: rememberedLayout,
          },
        ],
        defaults: {},
        legacy_layout: null,
      },
    },
    ...extraState,
  });
}

test('using a template persists before changing the rendered chart layout', async () => {
  let finish!: (value: Awaited<ReturnType<typeof SupersetClient.put>>) => void;
  const put = jest.spyOn(SupersetClient, 'put').mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      }),
  );
  setupPivot();
  userEvent.click(screen.getByRole('button', { name: /列模板：/ }));
  userEvent.click(await screen.findByText('利润布局'));
  expect(put).toHaveBeenCalledWith({
    endpoint: '/api/v1/dashboard/111/pivot_templates',
    jsonPayload: {
      action: 'apply',
      chart_id: queryId,
      layout: rememberedLayout,
      selection: 1,
    },
  });
  expect(capturedChartContainerProps.ownState).toEqual(
    expect.objectContaining({ pivot_table_metric_layout: previousLayout }),
  );
  finish({
    json: {
      result: {
        version: 2,
        templates: [],
        defaults: { [queryId]: rememberedLayout },
        legacy_layout: null,
      },
    },
  } as never);
  await waitFor(() =>
    expect(capturedChartContainerProps.ownState).toEqual(
      expect.objectContaining({ pivot_table_metric_layout: rememberedLayout }),
    ),
  );
});

test('failed template persistence keeps the previous chart layout and reports the failure', async () => {
  jest.spyOn(SupersetClient, 'put').mockRejectedValueOnce(new Error('offline'));
  setupPivot();
  userEvent.click(screen.getByRole('button', { name: /列模板：/ }));
  userEvent.click(await screen.findByText('利润布局'));
  await waitFor(() =>
    expect(addDangerToast).toHaveBeenCalledWith('个人列布局保存失败，请重试'),
  );
  expect(capturedChartContainerProps.ownState).toEqual(
    expect.objectContaining({ pivot_table_metric_layout: previousLayout }),
  );
});

test('system default persists all current metrics with no hidden or frozen columns', async () => {
  const put = jest.spyOn(SupersetClient, 'put').mockResolvedValueOnce({
    json: {
      result: {
        version: 2,
        templates: [],
        defaults: {},
        legacy_layout: null,
      },
    },
  } as never);
  setupPivot();
  userEvent.click(screen.getByRole('button', { name: /列模板：/ }));
  userEvent.click(await screen.findByText('系统默认'));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith({
      endpoint: '/api/v1/dashboard/111/pivot_templates',
      jsonPayload: {
        action: 'apply',
        chart_id: queryId,
        selection: 'system-default',
        layout: {
          ...previousLayout,
          frozen_column_count: 0,
          frozen_column_key: null,
        },
      },
    }),
  );
});

test('reload restores the selected name even when another template has identical columns', async () => {
  const store = createStore(defaultState, reducerIndex);
  store.dispatch(
    setPivotTemplateLibrary(
      {
        version: 2,
        templates: [
          {
            slot: 1,
            name: '第一模板',
            is_default: false,
            layout: rememberedLayout,
          },
          {
            slot: 2,
            name: '第二模板',
            is_default: false,
            layout: rememberedLayout,
          },
        ],
        defaults: { [queryId]: rememberedLayout },
        selections: { [queryId]: 2 },
        legacy_layout: null,
      },
      true,
    ),
  );
  const state = store.getState();
  render(<Chart {...props} />, {
    useRouter: true,
    useRedux: true,
    initialState: {
      ...state,
      charts: {
        ...chartQueries,
        [queryId]: {
          ...chartQueries[queryId],
          form_data: {
            ...chartQueries[queryId].form_data,
            viz_type: VizType.PivotTable,
            metrics: ['sales', 'profit'],
          },
        },
      },
      sliceEntities: {
        ...defaultState.sliceEntities,
        slices: {
          [queryId]: {
            ...defaultState.sliceEntities.slices[queryId],
            viz_type: VizType.PivotTable,
          },
        },
      },
    },
  });
  expect(
    screen.getByRole('button', { name: '列模板：第二模板' }),
  ).toBeInTheDocument();
  expect(capturedChartContainerProps.ownState).toEqual(
    expect.objectContaining({ pivot_table_metric_layout: rememberedLayout }),
  );
});

test('restores a personal limit into query data and refreshes when the limit changes', async () => {
  const chart = {
    ...chartQueries[queryId],
    triggerQuery: false,
    latestQueryFormData: {
      ...chartQueries[queryId].form_data,
      row_limit: 10000,
    },
  };
  const store = createStore(
    {
      ...defaultState,
      charts: { ...chartQueries, [queryId]: chart },
      dashboardState: {
        ...defaultState.dashboardState,
        chartRowLimits: { [queryId]: 50 },
      },
    },
    reducerIndex,
  );
  const dispatchSpy = jest.spyOn(store, 'dispatch');
  render(<Chart {...props} />, { store, useRouter: true });
  expect(
    (capturedChartContainerProps.formData as Record<string, unknown>).row_limit,
  ).toBe(50);
  await waitFor(() =>
    expect(dispatchSpy).toHaveBeenCalledWith({
      type: 'TRIGGER_QUERY',
      value: true,
      key: queryId,
    }),
  );
  await act(async () => {
    store.dispatch(setChartRowLimit(queryId, 100));
  });
  await waitFor(() =>
    expect(
      (capturedChartContainerProps.formData as Record<string, unknown>)
        .row_limit,
    ).toBe(100),
  );
});

test('commits a selected limit only after saving and retains it if a later save fails', async () => {
  const chart = {
    ...chartQueries[queryId],
    form_data: { ...chartQueries[queryId].form_data, row_limit: 10000 },
  };
  const store = createStore(
    {
      ...defaultState,
      charts: { ...chartQueries, [queryId]: chart },
      dashboardState: { ...defaultState.dashboardState, chartRowLimits: {} },
    },
    reducerIndex,
  );
  const put = jest
    .spyOn(SupersetClient, 'put')
    .mockResolvedValueOnce({ json: { result: 50 } } as any);
  render(<Chart {...props} />, { store, useRouter: true });
  await userEvent.click(screen.getByRole('combobox', { name: '行限制' }));
  await userEvent.click(screen.getByText('行限制：50'));
  await waitFor(() =>
    expect(store.getState().dashboardState.chartRowLimits[queryId]).toBe(50),
  );
  expect(put).toHaveBeenCalledWith({
    endpoint: '/api/v1/dashboard/111/chart_row_limits',
    jsonPayload: { chart_id: queryId, row_limit: 50 },
  });
  put.mockRejectedValueOnce(new Error('save failed'));
  await userEvent.click(screen.getByRole('combobox', { name: '行限制' }));
  await userEvent.click(screen.getByText('行限制：250'));
  await waitFor(() =>
    expect(addDangerToast).toHaveBeenCalledWith(
      'Unable to save row limit. Please try again.',
    ),
  );
  expect(store.getState().dashboardState.chartRowLimits[queryId]).toBe(50);
  put.mockRestore();
});

test('persists the personal legend selection across auto-refresh and dashboard remounts', () => {
  const key = legendStorageKey(1, props.dashboardId, props.id);
  const initial = { 'current:费用': false, 'current:销售额': true };
  writeLegendState(key, initial);
  const view = setup({ isComponentVisible: true }, { user: { userId: 1 } });
  expect(capturedChartContainerProps.legendState).toEqual(initial);
  const next = { ...initial, 'current:销售额': false };
  act(() =>
    (
      capturedChartContainerProps.onLegendStateChanged as (
        state: Record<string, boolean>,
      ) => void
    )(next),
  );
  expect(readLegendState(key)).toEqual(next);
  view.rerender(<Chart {...props} isComponentVisible suppressLoadingSpinner />);
  expect(capturedChartContainerProps.legendState).toEqual(next);
  view.unmount();
  const remounted = setup(
    { isComponentVisible: true },
    { user: { userId: 1 } },
  );
  expect(capturedChartContainerProps.legendState).toEqual(next);
  remounted.rerender(<Chart {...props} isComponentVisible dashboardId={112} />);
  expect(capturedChartContainerProps.legendState).toBeUndefined();
  remounted.rerender(<Chart {...props} isComponentVisible />);
  expect(capturedChartContainerProps.legendState).toEqual(next);
  remounted.unmount();
  const otherUser = setup(
    { isComponentVisible: true },
    { user: { userId: 2 } },
  );
  expect(capturedChartContainerProps.legendState).toBeUndefined();
  otherUser.unmount();
  localStorage.removeItem(key!);
});

test('keeps an S2 pivot mounted behind a loading indicator during refresh', () => {
  setup(
    { isComponentVisible: true },
    {
      sliceEntities: {
        ...defaultState.sliceEntities,
        slices: {
          [queryId]: {
            ...defaultState.sliceEntities.slices[queryId],
            viz_type: 'pivot_table_v2',
          },
        },
      },
      charts: {
        ...chartQueries,
        [queryId]: {
          ...chartQueries[queryId],
          chartStatus: 'loading',
          form_data: {
            ...chartQueries[queryId].form_data,
            pivot_renderer: 's2',
          },
        },
      },
    },
  );

  expect(capturedChartContainerProps.suppressLoadingSpinner).toBe(true);
  expect(
    screen.getByRole('status', { name: 'Loading...' }),
  ).toBeInTheDocument();
});

test('waits for replacement S2 dimensions instead of rendering the old period rows', () => {
  const store = createStore(
    {
      ...defaultState,
      sliceEntities: {
        ...defaultState.sliceEntities,
        slices: {
          [queryId]: {
            ...defaultState.sliceEntities.slices[queryId],
            viz_type: 'pivot_table_v2',
          },
        },
      },
      charts: {
        ...chartQueries,
        [queryId]: {
          ...chartQueries[queryId],
          chartStatus: 'rendered',
          form_data: {
            ...chartQueries[queryId].form_data,
            pivot_renderer: 's2',
            groupbyRows: ['date', 'asin'],
            groupbyColumns: [],
          },
          queriesResponse: [{ colnames: ['date', 'lt'], data: [] }],
        },
      },
    },
    reducerIndex,
  );
  render(<Chart {...props} isComponentVisible />, { store, useRouter: true });
  expect(capturedChartContainerProps.chartStatus).toBe('loading');
  expect(capturedChartContainerProps.suppressLoadingSpinner).toBe(false);

  act(() =>
    store.dispatch(
      chartUpdateSucceeded(
        [{ colnames: ['date', 'asin'], data: [] }] as never,
        queryId,
      ),
    ),
  );
  expect(capturedChartContainerProps.chartStatus).toBe('success');
  expect(capturedChartContainerProps.suppressLoadingSpinner).toBe(true);
});

test('waits for replacement table-rendered pivot dimensions across period queries', () => {
  const store = createStore(
    {
      ...defaultState,
      sliceEntities: {
        ...defaultState.sliceEntities,
        slices: {
          [queryId]: {
            ...defaultState.sliceEntities.slices[queryId],
            viz_type: 'pivot_table_v2',
          },
        },
      },
      charts: {
        ...chartQueries,
        [queryId]: {
          ...chartQueries[queryId],
          chartStatus: 'rendered',
          form_data: {
            ...chartQueries[queryId].form_data,
            pivot_renderer: 'table',
            groupbyRows: ['biz_day', 'shop_name'],
            groupbyColumns: [],
          },
          queriesResponse: [
            { colnames: ['biz_day', 'lt'], data: [] },
            { colnames: ['biz_day', 'lt'], data: [] },
          ],
        },
      },
    },
    reducerIndex,
  );
  render(<Chart {...props} isComponentVisible />, { store, useRouter: true });
  expect(capturedChartContainerProps.chartStatus).toBe('loading');

  act(() =>
    store.dispatch(
      chartUpdateSucceeded(
        [
          { colnames: ['biz_day', 'shop_name'], data: [] },
          { colnames: ['biz_day', 'shop_name'], data: [] },
        ] as never,
        queryId,
      ),
    ),
  );
  expect(capturedChartContainerProps.chartStatus).toBe('success');
});

test('table sort events reset the page once and cannot replay stale selection after refresh', async () => {
  const save = jest.spyOn(SupersetClient, 'put').mockResolvedValue({} as never);
  const sort = { mode: 'metric', field: 'sales', direction: 'asc' };
  const store = createStore(
    {
      ...defaultState,
      user: { userId: 999 },
      dashboardState: { ...defaultState.dashboardState, chartSorts: {} },
      charts: {
        ...chartQueries,
        [queryId]: {
          ...chartQueries[queryId],
          form_data: {
            ...chartQueries[queryId].form_data,
            viz_type: 'table',
            metrics: ['sales'],
            groupby: ['sku'],
          },
        },
      },
      dataMask: {
        [queryId]: {
          ownState: {
            personalSort: sort,
            currentPage: 4,
            pageSize: 20,
            otherSelection: ['SKU-a'],
          },
        },
      },
    },
    reducerIndex,
  );
  render(<Chart {...props} />, { store, useRouter: true });
  await waitFor(() =>
    expect(store.getState().dashboardState.chartSorts[queryId]).toEqual(sort),
  );
  expect(store.getState().dataMask[queryId].ownState).toMatchObject({
    currentPage: 0,
    pageSize: 20,
    otherSelection: ['SKU-a'],
  });
  expect(
    store.getState().dataMask[queryId].ownState.personalSort,
  ).toBeUndefined();
  await waitFor(() => expect(save).toHaveBeenCalled());
  save.mockRestore();
});

test('successful chart rendering keeps viewport restoration and scroll persistence active through rendered status', async () => {
  const userId = 314159;
  const signature = JSON.stringify({
    mode: 'metric',
    field: 'sales',
    direction: 'asc',
  });
  updatePersonalChartViewport(userId, props.dashboardId, queryId, signature, {
    positions: { table: { top: 195, left: 25 } },
    currentPage: 3,
    pageSize: 200,
  });
  const store = createStore(
    {
      ...defaultState,
      user: { userId },
      dashboardState: {
        ...defaultState.dashboardState,
        chartSorts: { [queryId]: JSON.parse(signature) },
      },
      charts: {
        ...chartQueries,
        [queryId]: { ...chartQueries[queryId], chartStatus: 'success' },
      },
      dataMask: { [queryId]: { ownState: { currentPage: 3, pageSize: 200 } } },
    },
    reducerIndex,
  );
  const first = render(<Chart {...props} />, { store, useRouter: true });
  // Rendering finishes synchronously before the pending restore animation frame.
  act(() => {
    store.dispatch(chartRenderingSucceeded(queryId));
  });
  expect(store.getState().charts[queryId].chartStatus).toBe('rendered');
  await act(async () => {
    await new Promise(resolve => requestAnimationFrame(resolve));
  });
  expect(first.getByTestId('chart-container').scrollTop).toBe(195);
  expect(first.getByTestId('chart-container').scrollLeft).toBe(25);
  first.getByTestId('chart-container').scrollTop = 230;
  fireEvent.scroll(first.getByTestId('chart-container'));
  await act(async () => {
    await new Promise(resolve => requestAnimationFrame(resolve));
  });
  expect(
    readPersonalChartViewport(userId, props.dashboardId, queryId, signature),
  ).toEqual({
    positions: { table: { top: 230, left: 25 } },
    currentPage: 3,
    pageSize: 200,
  });
  first.unmount();
  const second = render(<Chart {...props} />, { store, useRouter: true });
  await act(async () => {
    await new Promise(resolve => requestAnimationFrame(resolve));
  });
  expect(second.getByTestId('chart-container').scrollTop).toBe(230);
  expect(
    readPersonalChartViewport(userId, props.dashboardId, queryId, signature)
      ?.currentPage,
  ).toBe(3);
  second.unmount();
});

function createMonthHydrationState(loaded: boolean) {
  const dateId = `NATIVE_DATE_LATE_METADATA_${loaded}`;
  const formData = {
    ...chartQueries[queryId].form_data,
    datasource: '98__table',
    viz_type: VizType.PivotTable,
    groupbyRows: ['earliest_ship_date', 'department_label'],
    groupbyColumns: [],
    metrics: ['profit'],
    time_grain_sqla: 'P1D',
    row_limit: 2000,
  };
  return {
    ...defaultState,
    datasources: loaded
      ? {
          '98__table': {
            uid: '98__table',
            columns: [{ column_name: 'earliest_ship_date', is_dttm: true }],
          },
        }
      : {},
    charts: {
      ...chartQueries,
      [queryId]: {
        ...chartQueries[queryId],
        chartStatus: 'rendered',
        triggerQuery: false,
        form_data: formData,
        latestQueryFormData: {
          ...formData,
          extra_form_data: { time_grain_sqla: 'P1M' },
          temporal_columns_lookup: {},
          show_value: true,
          personal_sort: null,
        },
      },
    },
    sliceEntities: {
      ...defaultState.sliceEntities,
      slices: {
        [queryId]: {
          ...defaultState.sliceEntities.slices[queryId],
          viz_type: VizType.PivotTable,
        },
      },
    },
    dashboardState: {
      ...defaultState.dashboardState,
      sliceIds: [queryId],
      dashboardChartControls: DEFAULT_DASHBOARD_CHART_CONTROLS,
      chartSorts: {},
    },
    nativeFilters: {
      filters: {
        [dateId]: {
          id: dateId,
          filterType: 'filter_custom_time',
          chartsInScope: [queryId],
        },
      },
    },
    dataMask: {
      [dateId]: {
        id: dateId,
        filterState: { grain: 'month', value: 'this_month' },
        ownState: { activeGrain: 'month' },
        extraFormData: {
          time_grain_sqla: 'P1M',
          filters: [
            {
              col: 'earliest_ship_date',
              op: 'TEMPORAL_RANGE',
              val: '2026-10-01 : 2026-11-01',
            },
          ],
        },
      },
    },
  };
}

test.each([undefined, 's2'])(
  'does not apply a new comparison grain to old pivot results (%s)',
  renderer => {
    const state = createMonthHydrationState(true);
    const dateId = Object.keys(state.dataMask)[0];
    const period = {
      currentTimeRange: '2026-10-01 : 2026-11-01',
      comparisonTimeRange: '2026-07-01 : 2026-08-01',
      timeColumn: 'earliest_ship_date',
    };
    const custom = { custom_period_comparison: period };
    const query = state.charts[queryId];
    const store = createStore(
      {
        ...state,
        charts: {
          ...state.charts,
          [queryId]: {
            ...query,
            form_data: { ...query.form_data, pivot_renderer: renderer },
            latestQueryFormData: {
              ...query.latestQueryFormData,
              temporal_columns_lookup: { earliest_ship_date: true },
              extra_form_data: {
                time_grain_sqla: 'P1D',
                custom_form_data: custom,
              },
            },
            queriesResponse: [
              {
                colnames: ['earliest_ship_date', 'department_label'],
                data: [],
              },
            ],
          },
        },
        dataMask: {
          [dateId]: {
            ...state.dataMask[dateId],
            extraFormData: {
              ...state.dataMask[dateId].extraFormData,
              custom_form_data: custom,
            },
          },
        },
      },
      reducerIndex,
    );
    render(<Chart {...props} isComponentVisible />, { store, useRouter: true });
    expect(capturedChartContainerHistory.length).toBeGreaterThan(0);
    expect(
      capturedChartContainerHistory.every(p => p.chartStatus === 'loading'),
    ).toBe(true);
    expect(capturedChartContainerProps.suppressLoadingSpinner).toBe(false);

    act(() => {
      store.dispatch(
        updateQueryFormData(
          capturedChartContainerProps.formData as QueryFormData,
          queryId,
        ),
      );
      store.dispatch(triggerQuery(false, queryId));
      store.dispatch(
        chartUpdateSucceeded(
          [
            { colnames: ['earliest_ship_date', 'department_label'], data: [] },
          ] as never,
          queryId,
        ),
      );
    });
    expect(capturedChartContainerProps.chartStatus).toBe('success');
  },
);

const calendarId = 'NATIVE_FILTER-ship-date';
const shipDate = 'earliest_ship_date';
const january = '2026-01-01 : 2026-02-01';
const august = '2026-08-01 : 2026-09-01';
const preset = { filterState: { value: 'last_7d' }, extraFormData: {} };

function openVariantCalendar({
  mask = preset,
  defaultPreset = 'last_7d',
  savedA = 'No filter',
  savedB = 'No filter',
  excluded = [],
  rootPath = ['ROOT_ID'],
  chartStart = 0,
  editMode = false,
}: {
  mask?: DataMask;
  defaultPreset?: string;
  savedA?: string;
  savedB?: string;
  excluded?: number[];
  rootPath?: string[];
  chartStart?: number;
  editMode?: boolean;
} = {}) {
  const saved = (range: string) => [
    {
      expressionType: 'SIMPLE',
      clause: 'WHERE',
      subject: shipDate,
      operator: 'TEMPORAL_RANGE',
      comparator: range,
    },
  ];
  const store = createStore(
    {
      ...defaultState,
      charts: {
        [queryId]: {
          ...chartQueries[queryId],
          triggerQuery: true,
          chartUpdateStartTime: chartStart,
          queriesResponse: null,
          latestQueryFormData: {},
          form_data: {
            datasource: '98__table',
            viz_type: 'mixed_timeseries',
            slice_id: queryId,
            x_axis: shipDate,
            metrics: ['orders'],
            metrics_b: ['profit'],
            time_grain_sqla: 'P1D',
            adhoc_filters: saved(savedA),
            adhoc_filters_b: saved(savedB),
          },
        },
      },
      sliceEntities: {
        ...defaultState.sliceEntities,
        slices: {
          [queryId]: {
            ...defaultState.sliceEntities.slices[queryId],
            viz_type: 'mixed_timeseries',
          },
        },
      },
      dashboardState: {
        ...defaultState.dashboardState,
        editMode,
        sliceIds: [queryId],
      },
      dashboardLayout: {
        ...defaultState.dashboardLayout,
        present: {
          [props.componentId]: {
            id: props.componentId,
            type: 'CHART',
            meta: { chartId: queryId },
            parents: ['ROOT_ID', 'TAB-1', 'ROW-1'],
          },
        },
      },
      nativeFilters: {
        filters: {
          [calendarId]: {
            id: calendarId,
            filterType: 'filter_custom_time',
            scope: { rootPath, excluded },
            targets: [{ datasetId: 98, column: { name: shipDate } }],
            controlValues: { defaultPreset },
            defaultDataMask: {},
          },
        },
      },
      dataMask: { [calendarId]: { id: calendarId, ...mask } },
    },
    reducerIndex,
  );
  render(<Chart {...props} />, { store, useRouter: true });
  return store;
}

test('defers the mixed chart first request until its scoped preset supplies a range for both queries', () => {
  const week = '2026-11-05 : 2026-11-12';
  const store = openVariantCalendar();
  expect(capturedChartContainerProps.triggerQuery).toBe(false);
  act(() => {
    store.dispatch(
      updateDataMask(calendarId, {
        filterState: { value: 'last_7d' },
        extraFormData: {
          time_range: week,
          filters: [{ col: shipDate, op: 'TEMPORAL_RANGE', val: week }],
        },
      }),
    );
  });
  expect(capturedChartContainerProps.triggerQuery).toBe(true);
  const { queries } = buildMixedQuery(
    capturedChartContainerProps.formData as QueryFormData,
  );
  expect(queries).toHaveLength(2);
  for (const query of queries) {
    expect(query.time_range).toBe(week);
    expect(query.filters).toContainEqual({
      col: shipDate,
      op: 'TEMPORAL_RANGE',
      val: week,
    });
  }
});

test('preserves both disjoint persisted periods alongside the saved No filter placeholders on the first POST', () => {
  const periods = [january, august];
  openVariantCalendar({
    mask: {
      filterState: { value: '2026-01-01 : 2026-09-01' },
      extraFormData: {
        time_range: '2026-01-01 : 2026-09-01',
        time_grain_sqla: 'P1M',
        filters: [{ col: shipDate, op: 'TEMPORAL_RANGE', val: periods }],
      },
    },
  });
  expect(capturedChartContainerProps.triggerQuery).toBe(true);
  const { queries } = buildMixedQuery(
    capturedChartContainerProps.formData as QueryFormData,
  );
  expect(queries).toHaveLength(2);
  for (const query of queries) {
    expect(query.filters).toContainEqual({
      col: shipDate,
      op: 'TEMPORAL_RANGE',
      val: periods,
    });
    expect(query.extras?.time_grain_sqla).toBe('P1M');
  }
});

test.each<[string, Parameters<typeof openVariantCalendar>[0]]>([
  ['one bounded saved series', { savedA: january }],
  ['a default preset before the first data mask', { mask: {} }],
  [
    'a restored manual selection before its predicate',
    { mask: { filterState: { value: august } }, defaultPreset: '' },
  ],
])('holds an unbounded first request for %s', (_name, options) => {
  openVariantCalendar(options);
  expect(capturedChartContainerProps.triggerQuery).toBe(false);
});

test.each<[string, Parameters<typeof openVariantCalendar>[0]]>([
  [
    'explicitly cleared calendar',
    {
      mask: {
        filterState: { value: null },
        extraFormData: { time_range: 'No filter' },
      },
    },
  ],
  ['no selected value or configured preset', { mask: {}, defaultPreset: '' }],
  ['out-of-scope tab', { rootPath: ['TAB-2'] }],
  ['excluded chart', { excluded: [queryId] }],
  ['both chart queries already bounded', { savedA: january, savedB: august }],
  ['subsequent refresh', { chartStart: 123 }],
  ['edit mode without a mounted filter bar', { editMode: true }],
])('allows the original chart query for %s', (_name, overrides) => {
  openVariantCalendar(overrides);
  expect(capturedChartContainerProps.triggerQuery).toBe(true);
});

test('does not wait for a calendar disabled by the dashboard URL', () => {
  const originalUrl = window.location.href;
  window.history.replaceState(null, '', '?show_filters=0');
  try {
    openVariantCalendar();
    expect(capturedChartContainerProps.triggerQuery).toBe(true);
  } finally {
    window.history.replaceState(null, '', originalUrl);
  }
});

test('requeries an already rendered month chart when temporal metadata arrives late', async () => {
  const store = createStore(createMonthHydrationState(false), reducerIndex);
  const spy = jest.spyOn(store, 'dispatch');
  render(<Chart {...props} />, { store, useRouter: true });
  expect(
    (capturedChartContainerProps.formData as any).temporal_columns_lookup,
  ).toEqual({});
  spy.mockClear();
  await act(async () => {
    store.dispatch(
      setDatasource(
        {
          uid: '98__table',
          columns: [{ column_name: 'earliest_ship_date', is_dttm: true }],
        } as any,
        '98__table',
      ),
    );
  });
  await waitFor(() =>
    expect(
      (capturedChartContainerProps.formData as any).temporal_columns_lookup,
    ).toEqual({ earliest_ship_date: true }),
  );
  expect(
    (capturedChartContainerProps.formData as any).extra_form_data
      .time_grain_sqla,
  ).toBe('P1M');
  await waitFor(() =>
    expect(spy).toHaveBeenCalledWith({
      type: 'TRIGGER_QUERY',
      value: true,
      key: queryId,
    }),
  );
});

test('corrects a rendered query made before temporal metadata without changing its sort', async () => {
  const store = createStore(createMonthHydrationState(true), reducerIndex);
  const spy = jest.spyOn(store, 'dispatch');
  render(<Chart {...props} />, { store, useRouter: true });
  expect(
    (capturedChartContainerProps.formData as any).temporal_columns_lookup,
  ).toEqual({ earliest_ship_date: true });
  expect(
    (capturedChartContainerProps.formData as any).personal_sort,
  ).toBeNull();
  await waitFor(() =>
    expect(spy).toHaveBeenCalledWith({
      type: 'TRIGGER_QUERY',
      value: true,
      key: queryId,
    }),
  );
});

test('does not query again for temporal metadata unrelated to the chart dimensions', () => {
  const state = createMonthHydrationState(true);
  state.charts[queryId].form_data.groupbyRows = ['department_label'];
  state.charts[queryId].latestQueryFormData.groupbyRows = ['department_label'];
  const oldId = Object.keys(state.dataMask)[0];
  const id = 'NATIVE_DATE_UNRELATED_COLUMN';
  state.dataMask = { [id]: { ...state.dataMask[oldId], id } };
  state.nativeFilters.filters = {
    [id]: { ...state.nativeFilters.filters[oldId], id },
  };
  const store = createStore(state, reducerIndex);
  const spy = jest.spyOn(store, 'dispatch');
  render(<Chart {...props} />, { store, useRouter: true });
  expect(spy).not.toHaveBeenCalledWith({
    type: 'TRIGGER_QUERY',
    value: true,
    key: queryId,
  });
});

test('requeries when the restored native grain differs from the rendered query', async () => {
  const state = createMonthHydrationState(true);
  state.charts[queryId].latestQueryFormData.temporal_columns_lookup = {
    earliest_ship_date: true,
  };
  state.charts[queryId].latestQueryFormData.extra_form_data.time_grain_sqla =
    'P1D';
  const store = createStore(state, reducerIndex);
  const spy = jest.spyOn(store, 'dispatch');
  render(<Chart {...props} />, { store, useRouter: true });
  await waitFor(() =>
    expect(spy).toHaveBeenCalledWith({
      type: 'TRIGGER_QUERY',
      value: true,
      key: queryId,
    }),
  );
});

test('pivot buttons remember their view without changing query data or personal templates', async () => {
  localStorage.clear();
  const { unmount } = setupPivot(1);
  const { formData } = capturedChartContainerProps;
  const { pivot_table_metric_layout: originalLayout } =
    capturedChartContainerProps.ownState as Record<string, unknown>;
  const initial = {
    rowSubTotals: true,
    colSubTotals: false,
    rowTotals: false,
    colTotals: false,
  };
  expect(capturedChartContainerProps.ownState).toEqual(
    expect.objectContaining({ pivot_table_totals: initial }),
  );
  await userEvent.click(screen.getByRole('button', { name: '列总计' }));
  await userEvent.click(screen.getByRole('button', { name: '行小计' }));
  const remembered = { ...initial, rowSubTotals: false, colTotals: true };
  expect(capturedChartContainerProps.ownState).toEqual(
    expect.objectContaining({
      pivot_table_totals: remembered,
      pivot_table_metric_layout: originalLayout,
    }),
  );
  expect(capturedChartContainerProps.formData).toBe(formData);
  expect(
    readPivotTotals(pivotTotalsStorageKey(1, props.dashboardId, props.id)),
  ).toEqual(remembered);
  unmount();
  const restored = setupPivot(1);
  expect(screen.getByRole('button', { name: '行小计' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(screen.getByRole('button', { name: '列总计' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  restored.unmount();
  const otherUser = setupPivot(2);
  expect(capturedChartContainerProps.ownState).toEqual(
    expect.objectContaining({ pivot_table_totals: initial }),
  );
  otherUser.unmount();
  localStorage.clear();
});

test('changing dashboards restores the new owner before rendering the chart', () => {
  localStorage.clear();
  const otherDashboard = props.dashboardId + 1;
  const stored = {
    rowSubTotals: false,
    colSubTotals: false,
    rowTotals: false,
    colTotals: true,
  };
  writePivotTotals(pivotTotalsStorageKey(1, otherDashboard, props.id), stored);
  const { rerender } = setupPivot(1, { isComponentVisible: true });
  rerender(
    <Chart {...props} dashboardId={otherDashboard} isComponentVisible />,
  );
  expect(capturedChartContainerProps.ownState).toEqual(
    expect.objectContaining({ pivot_table_totals: stored }),
  );
  localStorage.clear();
});

test('summary controls are not shown for other chart types', () => {
  setup();
  expect(
    screen.queryByRole('button', { name: '行小计' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '列总计' }),
  ).not.toBeInTheDocument();
});

test('system defaults restore configured auxiliary exclusions without changing personal templates', async () => {
  const put = jest.spyOn(SupersetClient, 'put').mockResolvedValueOnce({
    json: {
      result: {
        version: 2,
        templates: [],
        defaults: {},
        legacy_layout: null,
      },
    },
  } as never);
  setupPivot(undefined, {}, { pivot_default_hidden_metric_ids: ['profit'] });
  await userEvent.click(screen.getByRole('button', { name: /列模板：/ }));
  await userEvent.click(await screen.findByText('系统默认'));
  expect(put).toHaveBeenCalledWith(
    expect.objectContaining({
      jsonPayload: expect.objectContaining({
        action: 'apply',
        selection: 'system-default',
        layout: expect.objectContaining({ hidden_metric_ids: ['profit'] }),
      }),
    }),
  );
  await waitFor(() =>
    expect(capturedChartContainerProps.ownState).toEqual(
      expect.objectContaining({
        pivot_table_metric_layout: expect.objectContaining({
          hidden_metric_ids: ['profit'],
        }),
      }),
    ),
  );
});

test('saving a template applies the returned linked layout immediately', async () => {
  const changed = {
    version: 1,
    ordered_metric_ids: ['profit', 'sales'],
    hidden_metric_ids: [],
    frozen_column_count: 0,
    frozen_column_key: null,
  };
  const put = jest.spyOn(SupersetClient, 'put').mockResolvedValueOnce({
    json: {
      result: {
        version: 2,
        templates: [
          { slot: 1, name: '利润布局', is_default: false, layout: changed },
        ],
        defaults: { [queryId]: changed },
        selections: { [queryId]: 1 },
        legacy_layout: null,
      },
    },
  } as never);
  setupPivot();
  await userEvent.click(screen.getByRole('button', { name: 'More Options' }));
  await userEvent.click(await screen.findByText('Customize columns'));
  await userEvent.click(await screen.findByRole('button', { name: '选择模板' }));
  await userEvent.click(await screen.findByText('利润布局'));
  await userEvent.click(screen.getByRole('checkbox', { name: 'sales' }));
  await userEvent.click(
    await screen.findByRole('button', { name: '更新当前模板' }),
  );
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      expect.objectContaining({
        jsonPayload: expect.objectContaining({
          action: 'save',
          slot: 1,
          template: expect.objectContaining({ name: '利润布局' }),
        }),
      }),
    ),
  );
  await waitFor(() =>
    expect(capturedChartContainerProps.ownState).toEqual(
      expect.objectContaining({ pivot_table_metric_layout: changed }),
    ),
  );
});

test('default indicator uses the current chart selection from the library response', async () => {
  jest.spyOn(SupersetClient, 'put').mockResolvedValueOnce({
    json: {
      result: {
        version: 2,
        templates: [
          {
            slot: 1,
            name: '利润布局',
            is_default: false,
            layout: rememberedLayout,
          },
        ],
        defaults: { [queryId]: rememberedLayout },
        selections: { [queryId]: 1 },
        legacy_layout: null,
      },
    },
  } as never);
  setupPivot();
  await userEvent.click(screen.getByRole('button', { name: 'More Options' }));
  await userEvent.click(await screen.findByText('Customize columns'));
  await userEvent.click(await screen.findByRole('button', { name: '选择模板' }));
  await userEvent.click(await screen.findByRole('button', { name: '设为默认' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '已默认' })).toBeInTheDocument(),
  );
});

test.each(['loading', 'success', 'rendered'])(
  'exposes render completion only in the rendered state (%s)',
  status => {
    const { container } = setup(
      {},
      {
        charts: {
          [queryId]: {
            ...chartQueries[queryId],
            chartStatus: status,
            chartUpdateStartTime: 1000,
            chartUpdateEndTime: 3000,
          },
        },
      },
    );
    const holder = container.querySelector('.dashboard-chart');
    expect(holder).toHaveAttribute('data-query-started-at', '1000');
    if (status === 'rendered') {
      expect(holder).toHaveAttribute('data-rendered-at', '3000');
    } else {
      expect(holder).not.toHaveAttribute('data-rendered-at');
    }
  },
);

test('column resize saves a user layout snapshot without overwriting its template', async () => {
  const columnWidths = {
    '["dimension","date"]': 144,
    '["metric","sales"]': 88,
  };
  const layout = { ...previousLayout, column_widths: columnWidths };
  const put = jest.spyOn(SupersetClient, 'put').mockResolvedValueOnce({
    json: {
      result: {
        version: 2,
        templates: [],
        defaults: { [queryId]: layout },
        legacy_layout: null,
      },
    },
  } as never);
  setupPivot(
    1,
    {},
    {},
    {
      dataMask: {
        [queryId]: {
          ownState: { pivotColumnWidths: columnWidths, otherSelection: ['A'] },
        },
      },
    },
  );
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith({
      endpoint: '/api/v1/dashboard/111/pivot_templates',
      jsonPayload: {
        action: 'apply',
        chart_id: queryId,
        layout,
        selection: null,
      },
    }),
  );
  await waitFor(() =>
    expect(capturedChartContainerProps.ownState).toEqual(
      expect.objectContaining({
        pivot_table_metric_layout: layout,
        otherSelection: ['A'],
      }),
    ),
  );
  expect(capturedChartContainerProps.ownState).not.toHaveProperty(
    'pivotColumnWidths',
  );
  expect(put).toHaveBeenCalledTimes(1);
});

test('hiding a pivot metric does not re-query, while un-hiding an unqueried metric triggers one re-query', async () => {
  const hiddenSalesLayout = {
    version: 1,
    ordered_metric_ids: ['sales', 'profit'],
    hidden_metric_ids: ['sales'],
  };
  const showAllLayout = {
    version: 1,
    ordered_metric_ids: ['sales', 'profit'],
    hidden_metric_ids: [],
  };
  const store = createStore(
    {
      ...defaultState,
      sliceEntities: {
        ...defaultState.sliceEntities,
        slices: {
          [queryId]: {
            ...defaultState.sliceEntities.slices[queryId],
            viz_type: VizType.PivotTable,
          },
        },
      },
      charts: {
        ...chartQueries,
        [queryId]: {
          ...chartQueries[queryId],
          chartStatus: 'rendered',
          triggerQuery: false,
          form_data: {
            ...chartQueries[queryId].form_data,
            viz_type: VizType.PivotTable,
            pivot_renderer: 's2',
            metrics: ['sales', 'profit'],
            groupbyRows: ['date', 'lt'],
          },
          queriesResponse: [
            { colnames: ['date', 'lt', 'profit'], data: [] },
          ],
        },
      },
      dashboardState: {
        ...defaultState.dashboardState,
        personalChartLayouts: { [queryId]: hiddenSalesLayout },
      },
    },
    reducerIndex,
  );
  render(<Chart {...props} isComponentVisible />, { store, useRouter: true });
  expect(capturedChartContainerProps.chartStatus).toBe('rendered');
  expect(store.getState().charts[queryId].triggerQuery).toBe(false);

  // Un-hide `sales`, which was pruned from queriesResponse[0].colnames.
  act(() => {
    store.dispatch({
      type: 'UPSERT_PERSONAL_CHART_LAYOUT',
      chartId: queryId,
      layout: showAllLayout,
    });
  });
  await waitFor(() =>
    expect(store.getState().charts[queryId].triggerQuery).toBe(true),
  );
  expect(capturedChartContainerProps.chartStatus).toBe('loading');

  act(() => {
    store.dispatch(
      chartUpdateSucceeded(
        [{ colnames: ['date', 'lt', 'sales', 'profit'], data: [] }] as never,
        queryId,
      ),
    );
  });
  expect(capturedChartContainerProps.chartStatus).toBe('success');
});

test('defers initial pivot query while pivotTemplateLibraryLoading is true', () => {
  const store = createStore(
    {
      ...defaultState,
      sliceEntities: {
        ...defaultState.sliceEntities,
        slices: {
          [queryId]: {
            ...defaultState.sliceEntities.slices[queryId],
            viz_type: VizType.PivotTable,
          },
        },
      },
      charts: {
        ...chartQueries,
        [queryId]: {
          ...chartQueries[queryId],
          triggerQuery: true,
          chartUpdateStartTime: 0,
          form_data: {
            ...chartQueries[queryId].form_data,
            viz_type: VizType.PivotTable,
            metrics: ['sales', 'profit'],
          },
        },
      },
      dashboardState: {
        ...defaultState.dashboardState,
        pivotTemplateLibraryLoading: true,
      },
    },
    reducerIndex,
  );
  render(<Chart {...props} isComponentVisible />, { store, useRouter: true });
  expect(capturedChartContainerProps.triggerQuery).toBe(false);

  act(() => {
    store.dispatch(setPivotTemplateLibrary(null, false, false));
  });
  expect(capturedChartContainerProps.triggerQuery).toBe(true);
});

test('supports antv_s2_pivot custom column layout, loading gate, and dataset-scoped template isolation', () => {
  const ds244Layout = {
    version: 1,
    ordered_metric_ids: ['profit', 'sales'],
    hidden_metric_ids: ['sales'],
  };
  const store = createStore(
    {
      ...defaultState,
      sliceEntities: {
        ...defaultState.sliceEntities,
        slices: {
          [queryId]: {
            ...defaultState.sliceEntities.slices[queryId],
            viz_type: 'antv_s2_pivot',
            form_data: {
              ...defaultState.sliceEntities.slices[queryId].form_data,
              viz_type: 'antv_s2_pivot',
              datasource: '244__table',
              metrics: ['sales', 'profit'],
            },
          },
        },
      },
      charts: {
        ...chartQueries,
        [queryId]: {
          ...chartQueries[queryId],
          triggerQuery: true,
          chartUpdateStartTime: 0,
          form_data: {
            ...chartQueries[queryId].form_data,
            viz_type: 'antv_s2_pivot',
            datasource: '244__table',
            metrics: ['sales', 'profit'],
          },
        },
      },
      dashboardState: {
        ...defaultState.dashboardState,
        pivotTemplateLibraryLoading: true,
        personalChartLayouts: {
          [queryId]: ds244Layout,
        },
        pivotTemplateLibrary: {
          version: 3,
          templates: [
            {
              slot: 1,
              name: '数据集184模板',
              is_default: false,
              layout: {
                version: 1,
                ordered_metric_ids: ['sales', 'profit'],
                hidden_metric_ids: [],
              },
            },
          ],
          templates_by_datasource: {
            '184': [
              {
                slot: 1,
                name: '数据集184模板',
                is_default: false,
                layout: {
                  version: 1,
                  ordered_metric_ids: ['sales', 'profit'],
                  hidden_metric_ids: [],
                },
              },
            ],
            '244': [
              {
                slot: 1,
                name: '数据集244模板',
                is_default: false,
                layout: ds244Layout,
              },
            ],
          },
          defaults: { [queryId]: ds244Layout },
          selections: { [queryId]: 1 },
          legacy_layout: null,
        },
      },
    },
    reducerIndex,
  );
  render(<Chart {...props} isComponentVisible />, { store, useRouter: true });
  expect(capturedChartContainerProps.triggerQuery).toBe(false);
  expect(capturedChartContainerProps.ownState).toEqual(
    expect.objectContaining({
      pivot_table_metric_layout: ds244Layout,
      pivot_table_metric_layout_scope: 'dashboard',
    }),
  );
  expect(
    capturedChartContainerProps.ownState.pivot_table_totals,
  ).toBeUndefined();
});
