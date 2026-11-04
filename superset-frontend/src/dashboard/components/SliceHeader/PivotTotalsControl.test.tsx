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
import { render, screen, userEvent } from 'spec/helpers/testing-library';
import type { PivotTotals } from '../../../../plugins/plugin-chart-pivot-table/src/types';
import PivotTotalsControl from './PivotTotalsControl';

const initial: PivotTotals = {
  rowSubTotals: true,
  colSubTotals: false,
  rowTotals: false,
  colTotals: false,
};

function Control() {
  const [value, onChange] = useState(initial);
  return <PivotTotalsControl value={value} onChange={onChange} />;
}

test('only row subtotal and bottom column total buttons toggle independently', async () => {
  render(<Control />);
  const row = screen.getByRole('button', { name: '行小计' });
  const column = screen.getByRole('button', { name: '列总计' });
  expect(screen.getAllByRole('button')).toHaveLength(2);
  expect(row).toHaveAttribute('aria-pressed', 'true');
  expect(column).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(column);
  expect(row).toHaveAttribute('aria-pressed', 'true');
  expect(column).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(row);
  expect(row).toHaveAttribute('aria-pressed', 'false');
  expect(column).toHaveAttribute('aria-pressed', 'true');
  expect(row).toHaveTextContent('已关');
  expect(column).toHaveTextContent('已开');
});

test('buttons can be toggled with the keyboard', async () => {
  render(<Control />);
  await userEvent.tab();
  const row = screen.getByRole('button', { name: '行小计' });
  expect(row).toHaveFocus();
  await userEvent.type(row, '{enter}', { skipClick: true });
  expect(row).toHaveAttribute('aria-pressed', 'false');
});
