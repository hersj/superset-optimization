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
import { getVirtualRows } from '../../src/react-pivottable/virtualRows';
import { flatKey } from '../../src/react-pivottable/utilities';

const keys = Array.from({ length: 1000 }, (_, i) => ['D', String(i)]);
const spans = keys.map((_, i) => [i ? -1 : 1000, 1]);

test('clips merged labels at both viewport edges without changing the full spans', () => {
  const range = getVirtualRows(keys, spans, new Map(), 12000, 600);
  expect(range.start).toBeGreaterThan(0);
  expect(range.end - range.start).toBeLessThan(40);
  expect(range.spans[range.start][0]).toBe(range.end - range.start);
  expect(range.spans[range.start + 1][0]).toBe(-1);
  expect(range.before + (range.end - range.start) * 32 + range.after).toBe(
    32000,
  );
  expect(spans[0][0]).toBe(1000);
  expect(spans[range.start][0]).toBe(-1);
});

test('uses measured heights and clamps a scroll position after groups collapse', () => {
  const heights = new Map(keys.slice(0, 100).map(key => [flatKey(key), 64]));
  const before = getVirtualRows(keys, spans, heights, 12000, 600);
  expect(before.start).toBeLessThan(
    getVirtualRows(keys, spans, new Map(), 12000, 600).start,
  );
  const collapsed = getVirtualRows([['D']], [[1]], heights, 12000, 600);
  expect(collapsed).toEqual({
    start: 0,
    end: 1,
    before: 0,
    after: 0,
    spans: [[1]],
  });
  const end = getVirtualRows(keys, spans, heights, 100000, 600);
  expect(end.end).toBe(keys.length);
  expect(end.after).toBe(0);
});
