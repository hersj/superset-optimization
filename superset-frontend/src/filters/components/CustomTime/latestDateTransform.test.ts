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
import { ChartProps } from '@superset-ui/core';
import transformProps from './transformProps';

test.each([
  ['2026-10-20', '2026-10-20'],
  [Date.UTC(2026, 9, 19, 16), '2026-10-20'],
  [null, null],
  ['invalid-date', null],
])('normalizes a latest date %s at the query boundary', (value, expected) => {
  const result = transformProps(
    new ChartProps({
      width: 320,
      height: 32,
      formData: { datasource: '184__table', groupby: ['biz_day'] },
      queriesData: [{ data: [{ latest_date: value }] }],
    }),
  );
  expect(result).toHaveProperty('latestDataDate', expected);
});

test('unbound legacy filters keep their existing clock-based behavior', () => {
  const result = transformProps(
    new ChartProps({ width: 320, height: 32, formData: {}, queriesData: [] }),
  );
  expect(result).toHaveProperty('latestDataDate', undefined);
});
