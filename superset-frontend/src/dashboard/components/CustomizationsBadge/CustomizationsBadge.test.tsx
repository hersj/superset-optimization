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
import { render, screen } from 'spec/helpers/testing-library';
import CustomizationsBadge from './index';

const mockFormData = {
  datasource: '184__table',
  viz_type: 'pivot_table_v2',
  pivot_renderer: 's2',
};
const mockControlValues = { canSelectMultiple: true, replaceS2Rows: true };
const mockState = {
  charts: { 809: { latestQueryFormData: mockFormData } },
  dataMask: {
    group: { filterState: { value: ['asin', 'country'], label: 'ASIN, 国家' } },
  },
};
jest.mock('react-redux', () => ({
  useSelector: (select: (state: unknown) => unknown) => select(mockState),
}));
jest.mock('../nativeFilters/state', () => ({
  useChartCustomizationFromRedux: () => [
    {
      id: 'group',
      name: '分组',
      filterType: 'chart_customization_dynamic_groupby',
      targets: [{ datasetId: 184 }],
      chartsInScope: [809],
      controlValues: mockControlValues,
    },
  ],
}));

test.each(['pivot_table_v2', 'antv_s2_pivot'])(
  '%s displays the applied grouping beside the chart',
  vizType => {
    mockFormData.viz_type = vizType;
    render(<CustomizationsBadge chartId={809} />);
    expect(screen.getByText('分组：ASIN, 国家')).toBeInTheDocument();
    expect(screen.getByRole('button')).toHaveAccessibleName(/ASIN, 国家/);
  },
);

test('single-select grouping displays only the effective saved dimension', () => {
  mockControlValues.canSelectMultiple = false;
  render(<CustomizationsBadge chartId={809} />);
  expect(screen.getByText('分组：ASIN')).toBeInTheDocument();
  expect(screen.queryByText('分组：ASIN, 国家')).not.toBeInTheDocument();
});

test('auto dimensionTarget and crossDatasetByColumnName show active grouping on non-pivot charts', () => {
  mockFormData.viz_type = 'echarts_timeseries_bar';
  mockFormData.datasource = '185__table';
  (mockControlValues as any).dimensionTarget = 'auto';
  (mockControlValues as any).crossDatasetByColumnName = true;
  render(<CustomizationsBadge chartId={809} />);
  expect(screen.getByText('分组：ASIN')).toBeInTheDocument();
});

test('custom columnLabels override the displayed grouping label', () => {
  mockControlValues.canSelectMultiple = false;
  (mockControlValues as any).columnLabels = { asin: '核心ASIN' };
  render(<CustomizationsBadge chartId={809} />);
  expect(screen.getByText('分组：核心ASIN')).toBeInTheDocument();
  delete (mockControlValues as any).columnLabels;
});
