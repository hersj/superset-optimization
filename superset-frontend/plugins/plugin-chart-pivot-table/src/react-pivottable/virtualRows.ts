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
import { flatKey } from './utilities';

export function getVirtualRows(
  keys: string[][],
  spans: number[][],
  heights: ReadonlyMap<string, number>,
  scrollTop: number,
  viewportHeight: number,
) {
  const offsets = [0];
  keys.forEach(key =>
    offsets.push(
      offsets[offsets.length - 1] + (heights.get(flatKey(key)) ?? 32),
    ),
  );
  const top = Math.min(
    scrollTop,
    Math.max(0, offsets[keys.length] - viewportHeight),
  );
  let start = 0;
  while (start < keys.length - 1 && offsets[start + 1] < top - 160) start += 1;
  let end = start;
  while (end < keys.length && offsets[end] < top + viewportHeight + 160)
    end += 1;

  // Repeat the parent label when a merged group crosses the viewport boundary.
  const clippedSpans = spans.slice();
  for (let index = start; index < end; index += 1) {
    clippedSpans[index] = spans[index].map((span, depth) => {
      if (index !== start || span > 0)
        return span > 0 ? Math.min(span, end - index) : span;
      let owner = start - 1;
      while (owner >= 0 && spans[owner][depth] < 0) owner -= 1;
      return owner >= 0
        ? Math.min(spans[owner][depth] - (start - owner), end - start)
        : span;
    });
  }
  return {
    start,
    end,
    before: offsets[start],
    after: offsets[keys.length] - offsets[end],
    spans: clippedSpans,
  };
}
