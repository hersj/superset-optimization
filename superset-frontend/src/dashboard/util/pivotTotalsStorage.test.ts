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
  pivotTotalsStorageKey,
  readPivotTotals,
  writePivotTotals,
} from './pivotTotalsStorage';

const totals = {
  rowSubTotals: false,
  colTotals: true,
  rowTotals: false,
  colSubTotals: false,
};
afterEach(() => {
  localStorage.clear();
  jest.restoreAllMocks();
});

test('remembers false and isolates each user, dashboard and chart', () => {
  const key = pivotTotalsStorageKey(1, 86, 807);
  writePivotTotals(key, totals);
  expect(readPivotTotals(key)).toEqual(totals);
  for (const other of [
    pivotTotalsStorageKey(2, 86, 807),
    pivotTotalsStorageKey(1, 54, 807),
    pivotTotalsStorageKey(1, 86, 808),
    pivotTotalsStorageKey(undefined, 86, 807),
  ])
    expect(readPivotTotals(other)).toBeUndefined();
});

test.each([
  'null',
  '[]',
  '{',
  '{"rowSubTotals": "false", "colTotals": true}',
  '{"rowSubTotals": true}',
])('ignores invalid saved preferences %s', value => {
  localStorage.setItem('invalid', value);
  expect(readPivotTotals('invalid')).toBeUndefined();
});

test('removed controls cannot be restored from storage', () => {
  localStorage.setItem(
    'old',
    JSON.stringify({ ...totals, rowTotals: true, colSubTotals: true }),
  );
  expect(readPivotTotals('old')).toEqual(totals);
});

test('storage restrictions leave the buttons usable', () => {
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  expect(readPivotTotals('key')).toBeUndefined();
  expect(() => writePivotTotals('key', totals)).not.toThrow();
});
