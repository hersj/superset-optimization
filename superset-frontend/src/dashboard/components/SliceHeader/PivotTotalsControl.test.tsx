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
import { useState } from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import type { PivotTotals } from '../../../../plugins/plugin-chart-pivot-table/src/types';
import PivotTotalsControl from './PivotTotalsControl';

const initial: PivotTotals = {
  rowSubTotals: true,
  colSubTotals: false,
  rowTotals: false,
  colTotals: true,
};

function Control() {
  const [value, onChange] = useState(initial);
  return <PivotTotalsControl value={value} onChange={onChange} />;
}

test('independent totals and bulk actions keep the panel open', async () => {
  render(<Control />);
  const trigger = screen.getByRole('button', { name: '小计/总计' });
  expect(trigger).toHaveTextContent('2/4');
  await userEvent.click(trigger);
  const row = screen.getByRole('checkbox', { name: '行小计' });
  const column = screen.getByRole('checkbox', { name: '列小计' });
  expect(row).toBeChecked();
  expect(column).not.toBeChecked();
  await userEvent.click(column);
  expect(row).toBeChecked();
  expect(column).toBeChecked();
  expect(trigger).toHaveTextContent('3/4');
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await userEvent.click(screen.getByRole('button', { name: '全部关闭' }));
  screen.getAllByRole('checkbox').forEach(box => expect(box).not.toBeChecked());
  expect(trigger).toHaveTextContent('0/4');
  await userEvent.click(screen.getByRole('button', { name: '全部开启' }));
  screen.getAllByRole('checkbox').forEach(box => expect(box).toBeChecked());
  expect(trigger).toHaveTextContent('4/4');
});

test('keyboard users receive focus and can close with Escape', async () => {
  render(<Control />);
  const trigger = screen.getByRole('button', { name: '小计/总计' });
  await userEvent.click(trigger);
  const row = screen.getByRole('checkbox', { name: '行小计' });
  await waitFor(() => expect(row).toHaveFocus());
  fireEvent.keyDown(row, { key: 'Escape' });
  await waitFor(() =>
    expect(trigger).toHaveAttribute('aria-expanded', 'false'),
  );
  expect(trigger).toHaveFocus();
});
