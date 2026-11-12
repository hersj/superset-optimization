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
import { SupersetClient } from '@superset-ui/core';

import {
  getCascadeFilterOptions,
  getCascadeFilterColumns,
  clearSellerfoxCascadeFilterOptionsCache,
  isCascadeFilter,
  getSellerfoxCascadeFilterOptions,
  getSellerfoxCascadeColumns,
  isSellerfoxCascadeFilter,
  SELLERFOX_CASCADE_COLUMNS,
} from './cascadeFilterOptions';

afterEach(() => jest.restoreAllMocks());

test('preloads searchable column metadata and keeps selected parent conditions', async () => {
  const post = jest
    .spyOn(SupersetClient, 'post')
    .mockResolvedValue({ json: { result: {} } } as any);
  const filters = {
    country: {
      id: 'country',
      filterType: 'filter_select',
      targets: [{ datasetId: 98, column: { name: 'country' } }],
    },
    shop: {
      id: 'shop',
      filterType: 'filter_select',
      targets: [{ datasetId: 98, column: { name: 'shop_name' } }],
      controlValues: { searchAllOptions: true },
    },
  };
  await getCascadeFilterOptions(
    44,
    98,
    filters,
    {
      shop: {
        id: 'shop',
        extraFormData: {
          filters: [{ col: 'shop_name', op: 'IN', val: ['A'] }],
        },
      },
    } as any,
    undefined,
    { childFilterId: 'country' },
  );
  expect(post).toHaveBeenLastCalledWith(
    expect.objectContaining({
      jsonPayload: expect.objectContaining({
        columns: ['country', 'shop_name'],
        applied_filters: { shop_name: ['A'] },
      }),
    }),
  );
  await getCascadeFilterOptions(44, 98, filters, {}, undefined, {
    childFilterId: 'shop',
  });
  expect(post).toHaveBeenLastCalledWith(
    expect.objectContaining({
      jsonPayload: expect.objectContaining({
        columns: ['country', 'shop_name'],
      }),
    }),
  );
});

test('an abortable search does not share a controller with another consumer', async () => {
  const post = jest
    .spyOn(SupersetClient, 'post')
    .mockImplementation(() => new Promise(() => {}));
  const filters = {
    shop: {
      filterType: 'filter_select',
      targets: [{ datasetId: 98, column: { name: 'shop' } }],
    },
  };
  const first = new AbortController();
  const second = new AbortController();
  const firstRequest = getCascadeFilterOptions(44, 98, filters, {}, undefined, {
    search: { column: 'shop', value: 'a' },
    signal: first.signal,
  });
  const secondRequest = getCascadeFilterOptions(
    44,
    98,
    filters,
    {},
    undefined,
    {
      search: { column: 'shop', value: 'a' },
      signal: second.signal,
    },
  );
  expect([firstRequest, secondRequest]).toHaveLength(2);
  expect(post).toHaveBeenCalledTimes(2);
  first.abort();
  expect(second.signal.aborted).toBe(false);
  expect(post).toHaveBeenLastCalledWith(
    expect.objectContaining({ signal: second.signal }),
  );
});

describe('sellerfox cascade filter options', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    clearSellerfoxCascadeFilterOptionsCache();
  });

  test('posts the full point union and separates cache entries with the same envelope', async () => {
    const post = jest
      .spyOn(SupersetClient, 'post')
      .mockResolvedValue({ json: { result: {} } } as any);
    const nativeFilters = {
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 98, column: { name: 'shop' } }],
      },
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        targets: [{ datasetId: 98, column: { name: 'event_date' } }],
      },
    } as any;
    const ranges = ['2026-01-01 : 2026-02-01', '2026-03-01 : 2026-04-01'];
    for (const selection of [ranges, ['2026-01-01 : 2026-04-01']]) {
      await getCascadeFilterOptions(
        44,
        98,
        nativeFilters,
        {
          time: {
            id: 'time',
            extraFormData: {
              time_range: '2026-01-01 : 2026-04-01',
              filters: [
                { col: 'event_date', op: 'TEMPORAL_RANGE', val: selection },
              ],
            },
          },
        } as any,
        undefined,
        { childFilterId: 'shop', initializedFilters: new Set(['time']) },
      );
    }
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0][0]).toMatchObject({
      jsonPayload: {
        time_range: '2026-01-01 : 2026-04-01',
        time_ranges: ranges,
        time_column: 'event_date',
        applied_filters: {},
      },
    });
  });

  test('builds a generic dashboard batch payload from filter metadata', async () => {
    const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
      json: {
        result: {},
      },
    } as any);
    const nativeFilters = {
      month: {
        id: 'month',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: '年月' } }],
        cascadeParentIds: [],
      },
      department: {
        id: 'department',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: '事业部' } }],
        cascadeParentIds: ['month'],
      },
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: '店铺名称' } }],
        cascadeParentIds: ['month', 'department'],
      },
      customTime: {
        id: 'customTime',
        filterType: 'filter_custom_time',
        targets: [{ datasetId: 95, column: { name: '日期' } }],
        defaultDataMask: {
          extraFormData: { time_range: '2026-06-01 : 2026-06-30' },
        },
      },
    } as any;

    await getCascadeFilterOptions(43, 95, nativeFilters, {
      month: {
        id: 'month',
        extraFormData: {
          filters: [{ col: '年月', op: 'IN', val: ['2026-06'] }],
        },
      },
    } as any);

    expect(post).toHaveBeenCalledWith({
      endpoint: '/api/v1/dashboard/43/cascade_filter_options',
      jsonPayload: {
        dataset_id: 95,
        columns: ['年月', '事业部', '店铺名称'],
        applied_filters: {
          年月: ['2026-06'],
        },
        time_range: '2026-06-01 : 2026-06-30',
      },
    });
    expect(getCascadeFilterColumns(43, 95, nativeFilters)).toEqual([
      '年月',
      '事业部',
      '店铺名称',
    ]);
  });

  test('enables generic batch loading only for select filters with dataset columns', () => {
    const nativeFilters = {
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        targets: [],
      },
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: '店铺名称' } }],
      },
    } as any;

    expect(
      isCascadeFilter(43, 95, 'filter_select', '店铺名称', nativeFilters),
    ).toBe(true);
    expect(
      isCascadeFilter(43, 95, 'filter_custom_time', undefined, nativeFilters),
    ).toBe(false);
    expect(
      isCascadeFilter(
        43,
        undefined,
        'filter_select',
        '店铺名称',
        nativeFilters,
      ),
    ).toBe(false);
  });

  test('uses a single batch request for matching dashboard filter option loads', async () => {
    const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
      json: {
        result: {
          country: {
            colnames: ['country'],
            coltypes: [1],
            data: [{ country: 'US' }],
            rowcount: 1,
          },
          shop_name: {
            colnames: ['shop_name'],
            coltypes: [1],
            data: [{ shop_name: 'Shop A' }],
            rowcount: 1,
          },
        },
      },
    } as any);

    const dataMaskSelected = {
      org: {
        id: 'org',
        extraFormData: {
          filters: [
            {
              col: 'department_label',
              op: 'IN',
              val: ['D1'],
            },
          ],
        },
      },
      time: {
        id: 'time',
        extraFormData: {
          time_range: '2026-01-01 : 2026-12-31',
        },
      },
    } as any;

    const [country, shop] = await Promise.all([
      getSellerfoxCascadeFilterOptions(44, 98, dataMaskSelected),
      getSellerfoxCascadeFilterOptions(44, 98, dataMaskSelected),
    ]);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith({
      endpoint: '/api/v1/dashboard/44/cascade_filter_options',
      jsonPayload: {
        dataset_id: 98,
        columns: SELLERFOX_CASCADE_COLUMNS,
        applied_filters: {
          department_label: ['D1'],
        },
        time_range: '2026-01-01 : 2026-12-31',
      },
    });
    expect(country.country.data).toEqual([{ country: 'US' }]);
    expect(shop.shop_name.data).toEqual([{ shop_name: 'Shop A' }]);
  });

  test('uses the dashboard-specific cascade columns in the batch payload', async () => {
    const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
      json: {
        result: {},
      },
    } as any);

    await getSellerfoxCascadeFilterOptions(51, 98, undefined);

    expect(post).toHaveBeenCalledWith({
      endpoint: '/api/v1/dashboard/51/cascade_filter_options',
      jsonPayload: {
        dataset_id: 98,
        columns: getSellerfoxCascadeColumns(51, 98),
        applied_filters: {},
      },
    });
    expect(getSellerfoxCascadeColumns(51, 98)).not.toContain('kk_sku');
  });

  test('only enables the batch loader for the Sellerfox dashboard chain', () => {
    expect(isSellerfoxCascadeFilter(44, 98, 'filter_select', 'country')).toBe(
      true,
    );
    expect(isSellerfoxCascadeFilter(44, 98, 'filter_select', 'kk_sku')).toBe(
      true,
    );
    expect(getSellerfoxCascadeColumns(44, 98)).toContain('kk_sku');
    expect(getSellerfoxCascadeColumns(51, 98)).not.toContain('kk_sku');
    expect(isSellerfoxCascadeFilter(51, 98, 'filter_select', 'kk_sku')).toBe(
      false,
    );
    expect(isSellerfoxCascadeFilter(43, 98, 'filter_select', 'country')).toBe(
      false,
    );
    expect(isSellerfoxCascadeFilter(44, 95, 'filter_select', 'country')).toBe(
      false,
    );
    expect(isSellerfoxCascadeFilter(44, 98, 'filter_time', 'country')).toBe(
      false,
    );
    expect(isSellerfoxCascadeFilter(44, 98, 'filter_select', 'currency')).toBe(
      false,
    );
  });
});

describe('cascade filter time range contract', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    clearSellerfoxCascadeFilterOptionsCache();
  });

  test('does not request when an applicable time filter is not ready', async () => {
    const post = jest.spyOn(SupersetClient, 'post');
    const nativeFilters = {
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        targets: [{ datasetId: 95, column: { name: 'event_date' } }],
        defaultDataMask: {},
      },
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: 'shop_name' } }],
      },
    } as any;

    await expect(
      getCascadeFilterOptions(43, 95, nativeFilters, {}),
    ).rejects.toThrow(/time (filter|range)/i);
    expect(post).not.toHaveBeenCalled();
  });

  test('uses the applicable filter id instead of the last data mask time range', async () => {
    const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
      json: { result: {} },
    } as any);
    const nativeFilters = {
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        targets: [{ datasetId: 95, column: { name: 'event_date' } }],
        defaultDataMask: {},
      },
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: 'shop_name' } }],
      },
    } as any;

    await getCascadeFilterOptions(44, 95, nativeFilters, {
      time: {
        id: 'time',
        extraFormData: { time_range: '2026-01-01 : 2026-01-31' },
      },
      unrelated: {
        id: 'unrelated',
        extraFormData: { time_range: '2020-01-01 : 2020-01-31' },
      },
    } as any);

    expect(post).toHaveBeenCalledWith({
      endpoint: '/api/v1/dashboard/44/cascade_filter_options',
      jsonPayload: expect.objectContaining({
        time_range: '2026-01-01 : 2026-01-31',
      }),
    });
    expect(post.mock.calls[0][0].jsonPayload.applied_filters).toEqual({});
  });

  test('rejects conflicting applicable time filter ranges without requesting', async () => {
    const post = jest.spyOn(SupersetClient, 'post');
    const nativeFilters = {
      timeA: {
        id: 'timeA',
        filterType: 'filter_custom_time',
        targets: [{ datasetId: 95, column: { name: 'event_date' } }],
      },
      timeB: {
        id: 'timeB',
        filterType: 'filter_custom_time',
        targets: [{ datasetId: 95, column: { name: 'event_date' } }],
      },
    } as any;

    await expect(
      getCascadeFilterOptions(44, 95, nativeFilters, {
        timeA: {
          id: 'timeA',
          extraFormData: { time_range: '2026-01-01 : 2026-01-31' },
        },
        timeB: {
          id: 'timeB',
          extraFormData: { time_range: '2026-02-01 : 2026-02-28' },
        },
      } as any),
    ).rejects.toThrow(/time range/i);
    expect(post).not.toHaveBeenCalled();
  });

  test('does not apply a time range from an unrelated dashboard filter', async () => {
    const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
      json: { result: {} },
    } as any);
    const nativeFilters = {
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: 'shop_name' } }],
      },
    } as any;

    await getCascadeFilterOptions(44, 95, nativeFilters, {
      unrelated: {
        id: 'unrelated',
        extraFormData: { time_range: '2020-01-01 : 2020-01-31' },
      },
    } as any);

    expect(post).toHaveBeenCalledWith({
      endpoint: '/api/v1/dashboard/44/cascade_filter_options',
      jsonPayload: expect.not.objectContaining({
        time_range: expect.anything(),
      }),
    });
  });

  test('does not request when an applicable time scope is unresolved', async () => {
    const post = jest.spyOn(SupersetClient, 'post');
    const nativeFilters = {
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        chartsInScope: [],
      },
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: 'shop_name' } }],
      },
    } as any;

    await expect(
      getCascadeFilterOptions(
        44,
        95,
        nativeFilters,
        {
          time: {
            id: 'time',
            extraFormData: { time_range: '2026-01-01 : 2026-01-31' },
          },
        } as any,
        undefined,
        { childFilterId: 'shop' },
      ),
    ).rejects.toThrow(/scope/i);
    expect(post).not.toHaveBeenCalled();
  });

  test('does not request when a hydrated applicable time filter is cleared', async () => {
    const post = jest.spyOn(SupersetClient, 'post');
    const nativeFilters = {
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        targets: [{ datasetId: 95, column: { name: 'event_date' } }],
        defaultDataMask: {
          extraFormData: { time_range: '2026-01-01 : 2026-01-31' },
        },
      },
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: 'shop_name' } }],
      },
    } as any;

    await expect(
      getCascadeFilterOptions(
        44,
        95,
        nativeFilters,
        {
          time: {
            id: 'time',
            extraFormData: { filters: [] },
            filterState: { value: null },
          },
        } as any,
        undefined,
        {
          childFilterId: 'shop',
          initializedFilters: new Set(['time']),
        },
      ),
    ).rejects.toThrow(/time range/i);
    expect(post).not.toHaveBeenCalled();
  });

  test('uses the selected range for a time filter scoped through the chart dataset', async () => {
    const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
      json: { result: {} },
    } as any);
    const nativeFilters = {
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        chartsInScope: [101],
      },
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 95, column: { name: 'shop_name' } }],
      },
    } as any;

    await getCascadeFilterOptions(
      44,
      95,
      nativeFilters,
      {
        time: {
          id: 'time',
          extraFormData: { time_range: '2026-03-01 : 2026-03-31' },
        },
      } as any,
      { 101: 95 },
    );

    expect(post).toHaveBeenCalledWith({
      endpoint: '/api/v1/dashboard/44/cascade_filter_options',
      jsonPayload: expect.objectContaining({
        time_range: '2026-03-01 : 2026-03-31',
      }),
    });
  });

  test('uses a range when the scope includes this and another dataset', async () => {
    const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
      json: { result: {} },
    } as any);
    const nativeFilters = {
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        chartsInScope: [101, 102],
      },
    } as any;

    await getCascadeFilterOptions(
      44,
      95,
      nativeFilters,
      {
        time: {
          id: 'time',
          extraFormData: { time_range: '2026-03-01 : 2026-03-31' },
        },
      } as any,
      { 101: 95, 102: 96 },
    );

    expect(post).toHaveBeenCalledWith({
      endpoint: '/api/v1/dashboard/44/cascade_filter_options',
      jsonPayload: expect.objectContaining({
        time_range: '2026-03-01 : 2026-03-31',
      }),
    });
  });

  test('rejects a scoped time filter until chart datasets are ready', async () => {
    const post = jest.spyOn(SupersetClient, 'post');
    const nativeFilters = {
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        chartsInScope: [101],
      },
    } as any;

    await expect(
      getCascadeFilterOptions(44, 95, nativeFilters, {
        time: {
          id: 'time',
          extraFormData: { time_range: '2026-03-01 : 2026-03-31' },
        },
      } as any),
    ).rejects.toThrow(/scope/i);
    expect(post).not.toHaveBeenCalled();
  });
});

test.each(['ILIKE', 'NOT ILIKE', 'NOT IN'])(
  'a %s parent preserves the country and original operator in the batch request',
  async op => {
    clearSellerfoxCascadeFilterOptionsCache();
    const post = jest
      .spyOn(SupersetClient, 'post')
      .mockResolvedValue({ json: { result: {} } } as Awaited<
        ReturnType<typeof SupersetClient.post>
      >);
    const nativeFilters = {
      parent: {
        filterType: 'filter_select',
        targets: [{ datasetId: 156, column: { name: 'competitor' } }],
      },
      country: {
        filterType: 'filter_select',
        targets: [{ datasetId: 156, column: { name: 'site' } }],
      },
    };
    await getCascadeFilterOptions(73, 156, nativeFilters, {
      parent: {
        id: 'parent',
        extraFormData: { filters: [{ col: 'competitor', op, val: '%深圳%' }] },
      },
      country: {
        id: 'country',
        extraFormData: { filters: [{ col: 'site', op: 'IN', val: ['US'] }] },
      },
    });
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        jsonPayload: expect.objectContaining({
          applied_filters: { competitor: ['%深圳%'], site: ['US'] },
          filter_operators: { competitor: op },
        }),
      }),
    );
    post.mockRestore();
  },
);

test('preview requests only its own column with a five-name cap and retains parent filters', async () => {
  clearSellerfoxCascadeFilterOptionsCache();
  const post = jest
    .spyOn(SupersetClient, 'post')
    .mockResolvedValue({ json: { result: {} } } as any);
  const filters = {
    country: {
      id: 'country',
      filterType: 'filter_select',
      targets: [{ datasetId: 156, column: { name: 'site' } }],
    },
    company: {
      id: 'company',
      filterType: 'filter_select',
      targets: [{ datasetId: 156, column: { name: 'competitor' } }],
      cascadeParentIds: ['country'],
    },
  };
  await getCascadeFilterOptions(
    73,
    156,
    filters,
    {
      country: {
        id: 'country',
        extraFormData: { filters: [{ col: 'site', op: 'IN', val: ['US'] }] },
      },
    },
    {},
    {
      childFilterId: 'company',
      search: { column: 'competitor', value: '深圳' },
    },
  );
  expect(post).toHaveBeenCalledWith(
    expect.objectContaining({
      jsonPayload: expect.objectContaining({
        columns: ['competitor'],
        limit: 1000,
        search: { column: 'competitor', value: '深圳' },
        applied_filters: { site: ['US'] },
      }),
    }),
  );
  post.mockRestore();
});

test.each(['legacy', 'scoped'])(
  '%s failed cascade requests are evicted so the same selection can recover',
  async mode => {
    clearSellerfoxCascadeFilterOptionsCache();
    const post = jest
      .spyOn(SupersetClient, 'post')
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValue({
        json: { result: { shop_name: { data: [] } } },
      } as any);
    const filters = {
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 98, column: { name: 'shop_name' } }],
      },
    };
    const request = () =>
      mode === 'legacy'
        ? getSellerfoxCascadeFilterOptions(44, 98, {})
        : getCascadeFilterOptions(44, 98, filters, {});
    await expect(request()).rejects.toThrow('temporary failure');
    await expect(request()).resolves.toEqual({ shop_name: { data: [] } });
    expect(post).toHaveBeenCalledTimes(2);
    post.mockRestore();
  },
);

test('text conditions outside the child chart scope do not overwrite relevant selections', async () => {
  clearSellerfoxCascadeFilterOptionsCache();
  const post = jest
    .spyOn(SupersetClient, 'post')
    .mockResolvedValue({ json: { result: {} } } as any);
  const select = (id: string, column: string, chartsInScope: number[]) => ({
    id,
    filterType: 'filter_select',
    targets: [{ datasetId: 98, column: { name: column } }],
    chartsInScope,
  });
  const filters = {
    child: select('child', 'shop_name', [1]),
    inside: select('inside', 'country', [1]),
    outside: select('outside', 'country', [2]),
  };
  await getCascadeFilterOptions(
    44,
    98,
    filters,
    {
      inside: {
        id: 'inside',
        extraFormData: { filters: [{ col: 'country', op: 'IN', val: ['US'] }] },
      },
      outside: {
        id: 'outside',
        extraFormData: { filters: [{ col: 'country', op: 'IN', val: ['UK'] }] },
      },
    } as any,
    { 1: 98, 2: 98 },
    { childFilterId: 'child' },
  );
  expect(post).toHaveBeenCalledWith(
    expect.objectContaining({
      jsonPayload: expect.objectContaining({
        applied_filters: { country: ['US'] },
      }),
    }),
  );
  post.mockRestore();
});

test('different same-column conditions in overlapping scopes fail explicitly instead of last-value-wins', async () => {
  clearSellerfoxCascadeFilterOptionsCache();
  const post = jest
    .spyOn(SupersetClient, 'post')
    .mockResolvedValue({ json: { result: {} } } as any);
  const select = (id: string, column: string) => ({
    id,
    filterType: 'filter_select',
    targets: [{ datasetId: 98, column: { name: column } }],
    chartsInScope: [1],
  });
  await expect(
    getCascadeFilterOptions(
      44,
      98,
      {
        child: select('child', 'shop_name'),
        a: select('a', 'country'),
        b: select('b', 'country'),
      },
      {
        a: {
          id: 'a',
          extraFormData: {
            filters: [{ col: 'country', op: 'IN', val: ['US'] }],
          },
        },
        b: {
          id: 'b',
          extraFormData: {
            filters: [{ col: 'country', op: 'ILIKE', val: '%UK%' }],
          },
        },
      } as any,
      { 1: 98 },
      { childFilterId: 'child' },
    ),
  ).rejects.toThrow(/conflict/i);
  expect(post).not.toHaveBeenCalled();
  post.mockRestore();
});

test.each(['custom', 'relative', 'off'])(
  'candidate options carry %s comparison on the bound time column',
  async mode => {
    clearSellerfoxCascadeFilterOptionsCache();
    const post = jest
      .spyOn(SupersetClient, 'post')
      .mockResolvedValue({ json: { result: {} } } as any);
    const current = '2026-10-01 : 2026-11-01';
    const comparison = '2025-10-01 : 2025-11-01';
    const filters = {
      time: {
        id: 'time',
        filterType: 'filter_custom_time',
        targets: [{ datasetId: 98, column: { name: 'biz_day' } }],
        chartsInScope: [1],
      },
      shop: {
        id: 'shop',
        filterType: 'filter_select',
        targets: [{ datasetId: 98, column: { name: 'shop_name' } }],
        chartsInScope: [1],
      },
    };
    await getCascadeFilterOptions(
      44,
      98,
      filters,
      {
        time: {
          id: 'time',
          extraFormData: {
            time_range: current,
            filters: [{ col: 'biz_day', op: 'TEMPORAL_RANGE', val: current }],
            time_compare: ['1 month ago'],
            ...(mode === 'relative'
              ? {}
              : {
                  custom_form_data: {
                    custom_period_comparison: {
                      currentTimeRange: current,
                      comparisonTimeRange: comparison,
                      timeColumn: 'biz_day',
                    },
                  },
                }),
          },
        },
      } as any,
      { 1: 98 },
      {
        childFilterId: 'shop',
        initializedFilters: new Set(['time']),
        comparisonEnabled: mode !== 'off',
      } as any,
    );
    const payload = (post.mock.calls[0][0] as any).jsonPayload;
    expect(payload.time_range).toBe(current);
    if (mode === 'off') {
      expect(payload.comparison_time_ranges).toBeUndefined();
      expect(payload.time_offsets).toBeUndefined();
    } else {
      expect(payload.time_column).toBe('biz_day');
      expect(
        mode === 'custom'
          ? payload.comparison_time_ranges
          : payload.time_offsets,
      ).toEqual(mode === 'custom' ? [comparison] : ['1 month ago']);
    }
    post.mockRestore();
  },
);

test('a settled cascade response is not reused by a later refresh', async () => {
  clearSellerfoxCascadeFilterOptionsCache();
  const post = jest
    .spyOn(SupersetClient, 'post')
    .mockResolvedValueOnce({
      json: { result: { shop_name: { data: [{ shop_name: 'old' }] } } },
    } as any)
    .mockResolvedValueOnce({
      json: { result: { shop_name: { data: [{ shop_name: 'new' }] } } },
    } as any);
  const filters = {
    shop: {
      id: 'shop',
      filterType: 'filter_select',
      targets: [{ datasetId: 98, column: { name: 'shop_name' } }],
    },
  };
  await getCascadeFilterOptions(44, 98, filters, {});
  await expect(getCascadeFilterOptions(44, 98, filters, {})).resolves.toEqual({
    shop_name: { data: [{ shop_name: 'new' }] },
  });
  expect(post).toHaveBeenCalledTimes(2);
  post.mockRestore();
});
