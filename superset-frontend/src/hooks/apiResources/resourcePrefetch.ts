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

import { makeApi } from '@superset-ui/core';

const prefetched = new Map<
  string,
  { expires: number; promise: Promise<unknown> }
>();

export function prefetchResource<T>(endpoint: string): Promise<T> {
  const cached = prefetched.get(endpoint);
  if (cached && cached.expires > Date.now()) {
    return cached.promise as Promise<T>;
  }
  const promise = makeApi<{}, T>({ method: 'GET', endpoint })({});
  prefetched.set(endpoint, { expires: Date.now() + 60_000, promise });
  // Keep at most three dashboards' definitions; never retain chart result rows.
  while (prefetched.size > 6) {
    prefetched.delete(prefetched.keys().next().value!);
  }
  promise.catch(() => {
    if (prefetched.get(endpoint)?.promise === promise)
      prefetched.delete(endpoint);
  });
  return promise;
}

export function takePrefetchedResource<T>(
  endpoint: string,
): Promise<T> | undefined {
  const cached = prefetched.get(endpoint);
  prefetched.delete(endpoint);
  return cached && cached.expires > Date.now()
    ? (cached.promise as Promise<T>)
    : undefined;
}
