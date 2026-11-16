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
import {
  render,
  screen,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import { cachedSupersetGet } from 'src/utils/cachedSupersetGet';
import GroupByFilterCard from './GroupByFilterCard';

const mockDispatch = jest.fn();
const mockState = { dataMask: {}, nativeFilters: { filters: {} } };
jest.mock('src/utils/cachedSupersetGet', () => ({
  cachedSupersetGet: jest.fn(),
}));
jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: (select: (state: unknown) => unknown) =>
    select(mockState),
}));

test('offers configured fields and preserves an existing selected field', async () => {
  (cachedSupersetGet as jest.Mock).mockResolvedValue({
    json: {
      result: {
        table_name: 'sales',
        columns: [
          { column_name: 'biz_day', verbose_name: '日期' },
          { column_name: 'lt', verbose_name: 'LT' },
          { column_name: 'sales', verbose_name: '销售额' },
          { column_name: 'quantity', verbose_name: '数量' },
        ],
      },
    },
  });
  render(
    <GroupByFilterCard
      customizationItem={
        {
          id: 'group',
          name: '分组',
          filterType: 'chart_customization_dynamic_groupby',
          targets: [{ datasetId: 184 }],
          controlValues: { allowedColumns: ['biz_day', 'lt'] },
        } as any
      }
      dataMaskSelected={{ group: { filterState: { value: ['sales'] } } } as any}
    />,
  );
  await waitFor(() => expect(cachedSupersetGet).toHaveBeenCalled());
  await userEvent.click(screen.getByRole('combobox'));
  expect(await screen.findByText('日期')).toBeInTheDocument();
  expect(screen.getByText('LT')).toBeInTheDocument();
  expect(screen.getAllByText('销售额').length).toBeGreaterThan(0);
  expect(screen.queryByText('数量')).not.toBeInTheDocument();
});
