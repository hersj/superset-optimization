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
  deleteDashboardPivotLayout,
  editPivotTemplateLibrary,
  getPivotTemplateLibrary,
  getDashboardPivotLayout,
  getDashboardChartTemplates,
  isNotFoundError,
  mergeDashboardPivotLayout,
  putDashboardChartTemplate,
  putDashboardPivotLayout,
  setDashboardChartTemplateDefault,
} from './personalChartLayout';

test("editing a dashboard layout preserves another pivot chart's hidden metrics", () => {
  expect(
    mergeDashboardPivotLayout(
      {
        version: 1,
        ordered_metric_ids: ['sales', 'profit'],
        hidden_metric_ids: ['profit'],
      },
      {
        version: 1,
        ordered_metric_ids: ['sales', 'cost'],
        hidden_metric_ids: ['cost'],
        frozen_column_count: 2,
      },
    ),
  ).toEqual({
    version: 1,
    ordered_metric_ids: ['sales', 'profit', 'cost'],
    hidden_metric_ids: ['cost', 'profit'],
    frozen_column_count: 2,
  });
});

test('dashboard pivot layout uses one user-scoped dashboard endpoint', async () => {
  const layout = {
    ordered_metric_ids: ['sales'],
    hidden_metric_ids: [],
    frozen_column_count: 2,
    version: 1,
  };
  const get = jest
    .spyOn(SupersetClient, 'get')
    .mockResolvedValue({ json: { result: layout } } as never);
  const put = jest
    .spyOn(SupersetClient, 'put')
    .mockResolvedValue({ json: { result: layout } } as never);
  const remove = jest
    .spyOn(SupersetClient, 'delete')
    .mockResolvedValue({ json: { result: null } } as never);

  await expect(getDashboardPivotLayout(88)).resolves.toEqual(layout);
  await putDashboardPivotLayout(88, layout);
  await deleteDashboardPivotLayout(88);
  const endpoint = '/api/v1/dashboard/88/pivot_layout';
  expect(get).toHaveBeenCalledWith({ endpoint });
  expect(put).toHaveBeenCalledWith({ endpoint, jsonPayload: layout });
  expect(remove).toHaveBeenCalledWith({ endpoint });
});

test('recognizes SupersetClient not-found errors', () => {
  expect(isNotFoundError({ status: 404 })).toBe(true);
  expect(isNotFoundError({ response: { status: 404 } })).toBe(true);
  expect(isNotFoundError({ status: 500 })).toBe(false);
});

test('uses the scoped template endpoints for get, save, and default', async () => {
  const layout = {
    ordered_metric_ids: ['sales'],
    hidden_metric_ids: [],
    version: 1,
  };
  const template = {
    slot: 2,
    name: 'Finance',
    is_default: false,
    layout,
  };
  const getSpy = jest
    .spyOn(SupersetClient, 'get')
    .mockResolvedValue({ json: { result: { '611': [template] } } } as never);
  const putSpy = jest
    .spyOn(SupersetClient, 'put')
    .mockResolvedValue({ json: { result: template } } as never);
  const postSpy = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
    json: { result: { ...template, is_default: true } },
  } as never);

  await expect(getDashboardChartTemplates(88)).resolves.toEqual({
    '611': [template],
  });
  await expect(
    putDashboardChartTemplate(88, 611, 2, 'Finance', layout),
  ).resolves.toEqual(template);
  await expect(setDashboardChartTemplateDefault(88, 611, 2)).resolves.toEqual({
    ...template,
    is_default: true,
  });

  expect(getSpy).toHaveBeenCalledWith({
    endpoint: '/api/v1/dashboard/88/chart_templates',
  });
  expect(putSpy).toHaveBeenCalledWith({
    endpoint: '/api/v1/dashboard/88/chart_templates/611/2',
    jsonPayload: { name: 'Finance', layout },
  });
  expect(postSpy).toHaveBeenCalledWith({
    endpoint: '/api/v1/dashboard/88/chart_templates/611/2/default',
  });
});

test('remembered chart layout is sent to and reloaded from the personal library', async () => {
  const layout = {
    version: 1,
    ordered_metric_ids: ['profit', 'sales'],
    hidden_metric_ids: ['sales'],
    frozen_column_key: 'profit',
    column_widths: { '["dimension","date"]': 146, '["metric","profit"]': 88 },
  };
  const library = {
    version: 2,
    templates: [],
    defaults: { '611': layout },
    legacy_layout: null,
  };
  const put = jest
    .spyOn(SupersetClient, 'put')
    .mockResolvedValue({ json: { result: library } } as never);
  const get = jest
    .spyOn(SupersetClient, 'get')
    .mockResolvedValue({ json: { result: library } } as never);
  const payload = {
    action: 'apply' as const,
    chart_id: 611,
    layout,
    selection: 2 as const,
  };
  await expect(editPivotTemplateLibrary(88, payload)).resolves.toEqual(library);
  expect(put).toHaveBeenCalledWith({
    endpoint: '/api/v1/dashboard/88/pivot_templates',
    jsonPayload: payload,
  });
  await expect(getPivotTemplateLibrary(88)).resolves.toEqual(library);
  expect(get).toHaveBeenCalledWith({
    endpoint: '/api/v1/dashboard/88/pivot_templates',
  });
});

test('editing the visible projection retains positions of unavailable columns', () => {
  const current = {
    version: 1,
    ordered_metric_ids: ['other', 'sales', 'profit'],
    hidden_metric_ids: ['other'],
  };
  expect(
    mergeDashboardPivotLayout(current, {
      version: 1,
      ordered_metric_ids: ['sales', 'profit'],
      hidden_metric_ids: [],
    }),
  ).toEqual(current);
  expect(
    mergeDashboardPivotLayout(current, {
      version: 1,
      ordered_metric_ids: ['profit', 'sales'],
      hidden_metric_ids: [],
    }).ordered_metric_ids,
  ).toEqual(['other', 'profit', 'sales']);
});
