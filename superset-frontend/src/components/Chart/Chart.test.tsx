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
import { render, screen } from 'spec/helpers/testing-library';
import '@testing-library/jest-dom';
import { isFeatureEnabled } from '@superset-ui/core';
import { PLACEHOLDER_DATASOURCE } from 'src/dashboard/constants';
import { ResourceStatus } from 'src/hooks/apiResources/apiResources';
import Chart from './Chart';
import type { Actions } from './Chart';

jest.mock('@superset-ui/core', () => ({
  ...jest.requireActual('@superset-ui/core'),
  isFeatureEnabled: jest.fn(),
}));

jest.mock('src/utils/isBot', () => ({
  isCurrentUserBot: jest.fn(() => false),
}));

const mockActions: Actions = {
  logEvent: jest.fn() as unknown as Actions['logEvent'],
  chartRenderingFailed: jest.fn() as unknown as Actions['chartRenderingFailed'],
  chartRenderingSucceeded:
    jest.fn() as unknown as Actions['chartRenderingSucceeded'],
  postChartFormData: jest.fn() as unknown as Actions['postChartFormData'],
};

const baseProps = {
  chartId: 1,
  width: 800,
  height: 600,
  actions: mockActions,
  formData: { datasource: '1__table', viz_type: 'table' },
  vizType: 'table',
  setControlValue: jest.fn(),
};

const mockedIsFeatureEnabled = isFeatureEnabled as jest.Mock;
const mockedPostChartFormData = mockActions.postChartFormData as jest.Mock;

beforeEach(() => {
  mockedIsFeatureEnabled.mockReturnValue(true);
  mockedPostChartFormData.mockClear();
});

test('defers an offscreen dashboard chart when defer-data is enabled', () => {
  const chart = new Chart({
    ...baseProps,
    queriesResponse: [],
    triggerQuery: true,
    isInView: false,
  });

  chart.runQuery();

  expect(mockedPostChartFormData).not.toHaveBeenCalled();
});

test('keeps querying a visible dashboard chart when defer-data is enabled', () => {
  const chart = new Chart({
    ...baseProps,
    queriesResponse: [],
    triggerQuery: true,
    isInView: true,
  });

  chart.runQuery();

  expect(mockedPostChartFormData).toHaveBeenCalledTimes(1);
});

test('shows backend error instead of loading spinner when datasource is still a placeholder', () => {
  render(
    <Chart
      {...baseProps}
      chartStatus="failed"
      chartAlert="Your default credentials were not found."
      datasource={PLACEHOLDER_DATASOURCE}
      datasetsStatus={ResourceStatus.Loading}
      queriesResponse={[
        {
          errors: [
            {
              error_type: 'GENERIC_BACKEND_ERROR',
              message: 'Your default credentials were not found.',
              extra: {
                issue_codes: [{ code: 1011, message: 'Issue 1011' }],
              },
              level: 'error',
            },
          ],
        },
      ]}
    />,
  );

  expect(
    screen.getByText(/Your default credentials were not found/),
  ).toBeInTheDocument();
});

test('shows loading spinner for client-side errors without errors array when datasource is still a placeholder', () => {
  render(
    <Chart
      {...baseProps}
      chartStatus="failed"
      chartAlert="Some client-side error"
      datasource={PLACEHOLDER_DATASOURCE}
      datasetsStatus={ResourceStatus.Loading}
      queriesResponse={[{}]}
    />,
  );

  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(screen.queryByText(/Some client-side error/)).not.toBeInTheDocument();
});

test('renders a single error banner for a client-side render error on a multi-query chart', () => {
  render(
    <Chart
      {...baseProps}
      chartStatus="failed"
      chartAlert="渲染可视化时发生错误: Error: 自定义期间对比结果超过当前行数限制（500 行）"
      datasource={{ id: 1, type: 'table' } as unknown as typeof PLACEHOLDER_DATASOURCE}
      queriesResponse={[{ data: [] }, { data: [] }]}
    />,
  );

  expect(
    screen.getAllByText(/自定义期间对比结果超过当前行数限制/),
  ).toHaveLength(1);
});

test('deduplicates identical backend query errors and preserves distinct ones', () => {
  const errA = {
    error_type: 'GENERIC_BACKEND_ERROR',
    message: 'Same error on both queries',
    extra: { issue_codes: [{ code: 1011, message: 'Issue 1011' }] },
    level: 'error',
  };
  const errB = {
    error_type: 'GENERIC_BACKEND_ERROR',
    message: 'Different error on query B',
    extra: { issue_codes: [{ code: 1012, message: 'Issue 1012' }] },
    level: 'error',
  };
  const { rerender } = render(
    <Chart
      {...baseProps}
      chartStatus="failed"
      datasource={
        { id: 1, type: 'table' } as unknown as typeof PLACEHOLDER_DATASOURCE
      }
      queriesResponse={[
        { message: errA.message, errors: [errA] },
        { message: errA.message, errors: [errA] },
      ]}
    />,
  );

  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getAllByText(/Same error on both queries/)).toHaveLength(1);

  rerender(
    <Chart
      {...baseProps}
      chartStatus="failed"
      datasource={
        { id: 1, type: 'table' } as unknown as typeof PLACEHOLDER_DATASOURCE
      }
      queriesResponse={[
        { message: errA.message, errors: [errA] },
        { message: errB.message, errors: [errB] },
      ]}
    />,
  );

  expect(screen.getAllByRole('alert')).toHaveLength(2);
  expect(screen.getByText(/Same error on both queries/)).toBeInTheDocument();
  expect(screen.getByText(/Different error on query B/)).toBeInTheDocument();
});
