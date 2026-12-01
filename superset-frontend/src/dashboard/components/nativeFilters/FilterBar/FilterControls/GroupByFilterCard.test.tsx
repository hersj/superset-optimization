/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements. See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership. The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License. You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied. See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
import { useState } from 'react';
import {
  ChartCustomization,
  ChartCustomizationType,
  DataMaskStateWithId,
} from '@superset-ui/core';
import {
  render,
  screen,
  fireEvent,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import { cachedSupersetGet } from 'src/utils/cachedSupersetGet';
import GroupByFilterCard from './GroupByFilterCard';

const mockDispatch = jest.fn();
let mockState: Record<string, any> = {
  dataMask: {},
  nativeFilters: { filters: {} },
};
jest.mock('src/utils/cachedSupersetGet', () => ({
  cachedSupersetGet: jest.fn(),
}));
jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: (select: (state: unknown) => unknown) => select(mockState),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockState = {
    dataMask: {},
    nativeFilters: { filters: {} },
  };
});

test('displays selected labels and retains the dataset after clearing the grouping', async () => {
  (cachedSupersetGet as jest.Mock).mockResolvedValue({
    json: {
      result: { columns: [{ column_name: 'asin', verbose_name: 'ASIN' }] },
    },
  });
  const onSelection = jest.fn();
  const customization: ChartCustomization = {
    id: 'group',
    type: ChartCustomizationType.ChartCustomization,
    name: '分组',
    filterType: 'chart_customization_dynamic_groupby',
    targets: [{ datasetId: 184 }],
    scope: { rootPath: [], excluded: [] },
    controlValues: { canSelectMultiple: true },
    defaultDataMask: {},
  };
  function Control() {
    const [mask, setMask] = useState<DataMaskStateWithId>({});
    return (
      <GroupByFilterCard
        customizationItem={customization}
        dataMaskSelected={mask}
        onFilterSelectionChange={(item, dataMask) => {
          onSelection(item, dataMask);
          setMask({ group: { ...dataMask, id: 'group' } });
        }}
      />
    );
  }
  const { container } = render(<Control />);
  await waitFor(() => expect(cachedSupersetGet).toHaveBeenCalled());
  await userEvent.click(screen.getByRole('combobox'));
  await userEvent.click(await screen.findByText('ASIN'));
  expect(onSelection.mock.lastCall[1].filterState).toEqual({
    value: ['asin'],
    label: 'ASIN',
  });
  fireEvent.keyDown(screen.getByRole('combobox'), {
    key: 'Escape',
    code: 'Escape',
  });
  expect(
    container.querySelector('.ant-select-selection-item'),
  ).toHaveTextContent('ASIN');
  await userEvent.click(container.querySelector('.ant-select-clear')!);
  expect(onSelection.mock.lastCall[1].filterState.value).toBeNull();
  expect(mockDispatch.mock.calls.map(([action]) => action)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        pendingCustomization: expect.objectContaining({
          targets: [{ datasetId: 184 }],
        }),
      }),
    ]),
  );
});

test.each(['vertical', 'horizontal'] as const)(
  '%s grouping offers only configured fields and disables a legacy selection',
  async orientation => {
    const onSelection = jest.fn();
    (cachedSupersetGet as jest.Mock).mockResolvedValue({
      json: {
        result: {
          columns: [
            { column_name: 'asin', verbose_name: 'ASIN' },
            { column_name: 'lt', verbose_name: 'LT' },
            { column_name: 'sales', verbose_name: '销售额' },
            { column_name: 'quantity', verbose_name: '数量' },
          ],
        },
      },
    });
    render(
      <GroupByFilterCard
        customizationItem={{
          id: 'group',
          type: ChartCustomizationType.ChartCustomization,
          name: '分组',
          filterType: 'chart_customization_dynamic_groupby',
          targets: [{ datasetId: 184 }],
          scope: { rootPath: [], excluded: [] },
          controlValues: { allowedColumns: ['asin', 'lt'] },
          defaultDataMask: {},
        }}
        orientation={orientation}
        onFilterSelectionChange={onSelection}
        dataMaskSelected={{
          group: { id: 'group', filterState: { value: ['sales'] } },
        }}
      />,
    );
    await userEvent.click(screen.getByRole('combobox'));
    expect(
      await screen.findByRole('option', { name: 'ASIN' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'LT' })).toBeInTheDocument();
    expect(
      screen.queryByRole('option', { name: '数量' }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      document.querySelector('.ant-select-item-option[title="销售额"]')!,
    );
    expect(onSelection).not.toHaveBeenCalled();
  },
);

test('single-select grouping replaces the previous selection and accepts a legacy array', async () => {
  (cachedSupersetGet as jest.Mock).mockResolvedValue({
    json: {
      result: {
        columns: [
          { column_name: 'asin', verbose_name: 'ASIN' },
          { column_name: 'lt', verbose_name: 'LT' },
        ],
      },
    },
  });
  const onSelection = jest.fn();
  const item: ChartCustomization = {
    id: 'group',
    type: ChartCustomizationType.ChartCustomization,
    name: '分组',
    filterType: 'chart_customization_dynamic_groupby',
    targets: [{ datasetId: 184 }],
    scope: { rootPath: [], excluded: [] },
    controlValues: { canSelectMultiple: false, allowedColumns: ['asin', 'lt'] },
    defaultDataMask: {},
  };
  const { container } = render(
    <GroupByFilterCard
      customizationItem={item}
      onFilterSelectionChange={onSelection}
      dataMaskSelected={{
        group: { id: 'group', filterState: { value: ['asin', 'lt'] } },
      }}
    />,
  );
  await waitFor(() =>
    expect(
      container.querySelector('.ant-select-selection-item'),
    ).toHaveTextContent('ASIN'),
  );
  expect(container.querySelectorAll('.ant-select-selection-item')).toHaveLength(
    1,
  );
  await userEvent.click(screen.getByRole('combobox'));
  await screen.findByRole('option', { name: 'LT' });
  await userEvent.click(
    document.querySelector('.ant-select-item-option[title="LT"]')!,
  );
  expect(onSelection.mock.lastCall[1]).toEqual(
    expect.objectContaining({
      filterState: { value: 'lt', label: 'LT' },
      extraFormData: { custom_form_data: { groupby: ['lt'] } },
    }),
  );
});

test('uses Redux dashboard datasources without calling /api/v1/dataset for Dashboard RBAC viewers', async () => {
  mockState = {
    dataMask: {},
    nativeFilters: { filters: {} },
    dashboardState: { datasetsStatus: 'complete' },
    datasources: {
      '184__table': {
        id: 184,
        uid: '184__table',
        name: 'profit_dws_daily_v3_usd',
        columns: [
          { column_name: 'department_label', verbose_name: null, filterable: true },
          { column_name: 'grade', verbose_name: '分级', filterable: true },
        ],
        verbose_map: {
          department_label: 'department_label',
          grade: '分级',
        },
      },
    },
  };
  const onSelection = jest.fn();
  render(
    <GroupByFilterCard
      customizationItem={{
        id: 'CHART_CUSTOMIZATION-sf-dim-85',
        type: ChartCustomizationType.ChartCustomization,
        name: '分析维度',
        filterType: 'chart_customization_dynamic_groupby',
        targets: [{ datasetId: 184 }],
        scope: { rootPath: ['ROOT_ID'], excluded: [] },
        controlValues: {
          canSelectMultiple: false,
          allowedColumns: ['department_label', 'grade', 'lt'],
        },
        defaultDataMask: {},
      }}
      onFilterSelectionChange={onSelection}
    />,
  );
  await userEvent.click(screen.getByRole('combobox'));
  expect(
    await screen.findByRole('option', { name: '分级' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('option', { name: '项目部' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'LT' })).toBeInTheDocument();
  expect(cachedSupersetGet).not.toHaveBeenCalled();
  expect(mockDispatch).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: 'ADD_TOAST' }),
  );
});

test('falls back cleanly to allowedColumns without danger toast when /api/v1/dataset returns 404', async () => {
  (cachedSupersetGet as jest.Mock).mockRejectedValue({ status: 404 });
  render(
    <GroupByFilterCard
      customizationItem={{
        id: 'CHART_CUSTOMIZATION-sf-dim-85',
        type: ChartCustomizationType.ChartCustomization,
        name: '分析维度',
        filterType: 'chart_customization_dynamic_groupby',
        targets: [{ datasetId: 184 }],
        scope: { rootPath: ['ROOT_ID'], excluded: [] },
        controlValues: {
          canSelectMultiple: false,
          allowedColumns: ['department_label', 'lt'],
        },
        defaultDataMask: {},
      }}
    />,
  );
  await waitFor(() => expect(cachedSupersetGet).toHaveBeenCalled());
  await userEvent.click(screen.getByRole('combobox'));
  expect(
    await screen.findByRole('option', { name: '项目部' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'LT' })).toBeInTheDocument();
  expect(mockDispatch).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: 'ADD_TOAST' }),
  );
});

test('renders Chinese fallback label 项目部 for department_label even without verbose_name', async () => {
  (cachedSupersetGet as jest.Mock).mockResolvedValue({
    json: {
      result: {
        columns: [
          { column_name: 'department_label', verbose_name: null },
          { column_name: 'shop_name', verbose_name: '自定义店铺名' },
        ],
      },
    },
  });
  const onSelection = jest.fn();
  const { container } = render(
    <GroupByFilterCard
      customizationItem={{
        id: 'CHART_CUSTOMIZATION-group',
        type: ChartCustomizationType.ChartCustomization,
        name: '对比维度',
        filterType: 'chart_customization_dynamic_groupby',
        targets: [{ datasetId: 184 }],
        scope: { rootPath: [], excluded: [] },
        controlValues: { canSelectMultiple: false },
        defaultDataMask: {},
      }}
      onFilterSelectionChange={onSelection}
      dataMaskSelected={{
        'CHART_CUSTOMIZATION-group': {
          id: 'CHART_CUSTOMIZATION-group',
          filterState: { value: 'department_label' },
        },
      }}
    />,
  );

  // Immediately displays 项目部 before/after dataset response
  expect(
    container.querySelector('.ant-select-selection-item'),
  ).toHaveTextContent('项目部');

  await userEvent.click(screen.getByRole('combobox'));
  expect(
    await screen.findByRole('option', { name: '项目部' }),
  ).toBeInTheDocument();
  // Dataset verbose_name overrides fallback dictionary
  expect(
    screen.getByRole('option', { name: '自定义店铺名' }),
  ).toBeInTheDocument();
});

test('prioritizes controlValues.columnLabels over dataset verbose_name and default Chinese labels', async () => {
  (cachedSupersetGet as jest.Mock).mockResolvedValue({
    json: {
      result: {
        columns: [
          { column_name: 'department_label', verbose_name: '默认部门' },
          { column_name: 'shop_name', verbose_name: '默认店铺' },
        ],
      },
    },
  });
  const onSelection = jest.fn();
  const { container } = render(
    <GroupByFilterCard
      customizationItem={{
        id: 'CHART_CUSTOMIZATION-group',
        type: ChartCustomizationType.ChartCustomization,
        name: '分析维度',
        filterType: 'chart_customization_dynamic_groupby',
        targets: [{ datasetId: 184 }],
        scope: { rootPath: [], excluded: [] },
        controlValues: {
          canSelectMultiple: false,
          allowedColumns: ['department_label', 'shop_name'],
          columnLabels: {
            department_label: '事业部',
            shop_name: '销售门店',
          },
        },
        defaultDataMask: {},
      }}
      onFilterSelectionChange={onSelection}
      dataMaskSelected={{
        'CHART_CUSTOMIZATION-group': {
          id: 'CHART_CUSTOMIZATION-group',
          filterState: { value: 'department_label' },
        },
      }}
    />,
  );

  expect(
    container.querySelector('.ant-select-selection-item'),
  ).toHaveTextContent('事业部');

  await userEvent.click(screen.getByRole('combobox'));
  expect(
    await screen.findByRole('option', { name: '事业部' }),
  ).toBeInTheDocument();
  const shopOption = await screen.findByRole('option', { name: '销售门店' });
  await userEvent.click(shopOption);
  expect(onSelection).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'CHART_CUSTOMIZATION-group' }),
    expect.objectContaining({
      filterState: expect.objectContaining({
        value: 'shop_name',
        label: '销售门店',
      }),
    }),
  );
});
