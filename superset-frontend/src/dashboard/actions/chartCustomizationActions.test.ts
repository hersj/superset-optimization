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
  ChartCustomization,
  ChartCustomizationType,
  SupersetClient,
} from '@superset-ui/core';
import { applyLocalChartCustomizations } from './chartCustomizationActions';
import { SET_CHART_CUSTOMIZATIONS_CONFIG_COMPLETE } from './nativeFilters';
import { DASHBOARD_INFO_UPDATED } from './dashboardInfo';

describe('applyLocalChartCustomizations', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('merges modified customization into local Redux state without calling PUT /chart_customizations', () => {
    const putSpy = jest.spyOn(SupersetClient, 'put');
    const requestSpy = jest.spyOn(SupersetClient, 'request');

    const existingItem = {
      id: 'CHART_CUSTOMIZATION-1',
      type: ChartCustomizationType.ChartCustomization,
      name: '对比维度',
      filterType: 'chart_customization_dynamic_groupby',
      targets: [{ datasetId: 184, column: { name: 'lt' } }],
      scope: { rootPath: ['TAB-1'], excluded: [] },
      chartsInScope: [809],
      tabsInScope: ['TAB-1'],
      controlValues: { allowedColumns: ['lt', 'shop_name'] },
    } as unknown as ChartCustomization;

    const updatedItem = {
      ...existingItem,
      targets: [{ datasetId: 184, column: { name: 'shop_name' } }],
      chartsInScope: undefined,
      tabsInScope: undefined,
      scope: undefined,
    } as unknown as ChartCustomization;

    const dispatched: any[] = [];
    const dispatch = (action: any) => {
      dispatched.push(action);
      return action;
    };
    const getState = () =>
      ({
        dashboardInfo: {
          id: 86,
          metadata: {
            chart_customization_config: [existingItem],
            native_filter_configuration: [],
          },
        },
      }) as any;

    applyLocalChartCustomizations([updatedItem])(dispatch as any, getState, null);

    expect(putSpy).not.toHaveBeenCalled();
    expect(requestSpy).not.toHaveBeenCalled();

    expect(dispatched).toHaveLength(2);
    expect(dispatched[0].type).toBe(SET_CHART_CUSTOMIZATIONS_CONFIG_COMPLETE);
    expect(dispatched[0].customizations).toHaveLength(1);
    expect(dispatched[0].customizations[0].targets[0].column.name).toBe(
      'shop_name',
    );
    expect(dispatched[0].customizations[0].chartsInScope).toEqual([809]);
    expect(dispatched[0].customizations[0].tabsInScope).toEqual(['TAB-1']);
    expect(dispatched[0].customizations[0].scope).toEqual({
      rootPath: ['TAB-1'],
      excluded: [],
    });

    expect(dispatched[1].type).toBe(DASHBOARD_INFO_UPDATED);
    expect(
      dispatched[1].newInfo.metadata.chart_customization_config[0].targets[0]
        .column.name,
    ).toBe('shop_name');
  });
});
