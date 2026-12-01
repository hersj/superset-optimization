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
import { Form } from '@superset-ui/core/components';
import { ChartCustomizationType } from '@superset-ui/core';
import { render, screen } from 'spec/helpers/testing-library';
import { cachedSupersetGet } from 'src/utils/cachedSupersetGet';
import FiltersConfigForm from './FiltersConfigForm';

jest.mock('src/utils/cachedSupersetGet', () => ({
  cachedSupersetGet: jest.fn(),
}));

const Harness = () => {
  const [form] = Form.useForm();
  return (
    <Form form={form}>
      <FiltersConfigForm
        filterId="CHART_CUSTOMIZATION-test"
        itemType="chartCustomization"
        form={form}
        removedFilters={{}}
        restoreFilter={jest.fn()}
        customizationToEdit={{
          id: 'CHART_CUSTOMIZATION-test',
          type: ChartCustomizationType.ChartCustomization,
          name: '对比维度',
          filterType: 'chart_customization_dynamic_groupby',
          targets: [{ datasetId: 184 }],
          scope: { rootPath: ['ROOT_ID'], excluded: [] },
          controlValues: {
            allowedColumns: ['department_label', 'shop_name'],
            columnLabels: { department_label: '事业部' },
            crossDatasetByColumnName: true,
          },
          defaultDataMask: {},
        }}
        expanded
        getAvailableFilters={() => []}
        handleActiveFilterPanelChange={jest.fn()}
        activeFilterPanelKeys={[]}
        isActive
        setErroredFilters={jest.fn()}
        validateDependencies={jest.fn()}
        getDependencySuggestion={() => ''}
        onModifyFilter={jest.fn()}
      />
    </Form>
  );
};

test('renders dynamic groupby display control config form without Checkbox ReferenceError and exposes custom column labels', async () => {
  (cachedSupersetGet as jest.Mock).mockResolvedValue({
    json: {
      result: {
        id: 184,
        table_name: 'profit_dws_daily_v3_usd',
        schema: 'public',
        database: { database_name: 'sellfox_prod' },
        columns: [
          { column_name: 'department_label', verbose_name: null },
          { column_name: 'shop_name', verbose_name: '店铺' },
        ],
        metrics: [],
      },
    },
  });

  render(<Harness />, {
    useRedux: true,
    initialState: {
      dashboardInfo: { id: 1, metadata: {} },
      charts: {},
      datasources: {
        '184__table': {
          id: 184,
          table_name: 'profit_dws_daily_v3_usd',
          schema: 'public',
          database: { database_name: 'sellfox_prod' },
          columns: [
            { column_name: 'department_label', verbose_name: null },
            { column_name: 'shop_name', verbose_name: '店铺' },
          ],
          metrics: [],
        },
      },
      dashboardLayout: { present: {} },
    },
  });

  expect(
    await screen.findByText(
      '跨数据集按同名字段联动（对作用范围内不同数据集的图表生效）',
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('textbox', { name: 'department_label 显示名称' }),
  ).toHaveValue('事业部');
  expect(
    screen.getByRole('textbox', { name: 'shop_name 显示名称' }),
  ).toHaveAttribute('placeholder', '店铺');
});
