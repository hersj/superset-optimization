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
/* eslint-disable no-param-reassign */
import { useSelector } from 'react-redux';
import {
  DataMaskState,
  DataMaskStateWithId,
  DataMaskWithId,
  Filter,
  Filters,
} from '@superset-ui/core';
import { useEffect, useMemo, useState } from 'react';
import { ChartsState, RootState } from 'src/dashboard/types';
import {
  NATIVE_FILTER_PREFIX,
  CHART_CUSTOMIZATION_PREFIX,
  LEGACY_GROUPBY_PREFIX,
  isNativeFilter,
} from '../FiltersConfigModal/utils';
import { useFilterConfiguration } from '../state';

export const useFilters = () => {
  const preselectedNativeFilters = useSelector<any, Filters>(
    state => state.dashboardState?.preselectNativeFilters,
  );
  const filterConfiguration = useFilterConfiguration();

  return useMemo(
    () =>
      filterConfiguration.reduce(
        (acc, filter: Filter) => ({
          ...acc,
          [filter.id]: {
            ...filter,
            preselect: preselectedNativeFilters?.[filter.id],
          },
        }),
        {} as Filters,
      ),
    [filterConfiguration, preselectedNativeFilters],
  );
};

export const useNativeFiltersDataMask = () => {
  const dataMask = useSelector<RootState, DataMaskStateWithId>(
    state => state.dataMask,
  );

  const filteredMask = useMemo(
    () =>
      Object.values(dataMask)
        .filter((item: DataMaskWithId) => isNativeFilter(String(item.id)))
        .reduce(
          (prev, next: DataMaskWithId) => ({ ...prev, [next.id]: next }),
          {},
        ) as DataMaskStateWithId,
    [dataMask],
  );

  return filteredMask;
};

export const useAllAppliedDataMask = () => {
  const dataMask = useSelector<RootState, DataMaskStateWithId>(
    state => state.dataMask,
  );

  const allAppliedMask = useMemo(
    () =>
      Object.values(dataMask)
        .filter((item: DataMaskWithId) => {
          const id = String(item.id);
          return (
            id.startsWith(NATIVE_FILTER_PREFIX) ||
            id.startsWith(CHART_CUSTOMIZATION_PREFIX) ||
            id.startsWith(LEGACY_GROUPBY_PREFIX)
          );
        })
        .reduce(
          (prev, next: DataMaskWithId) => ({ ...prev, [next.id]: next }),
          {},
        ) as DataMaskStateWithId,
    [dataMask],
  );

  return allAppliedMask;
};

export const useFilterUpdates = (
  dataMaskSelected: DataMaskState,
  setDataMaskSelected: (arg0: (arg0: DataMaskState) => void) => void,
) => {
  const filters = useFilters();
  const dataMaskApplied = useNativeFiltersDataMask();
  useEffect(() => {
    Object.keys(dataMaskSelected).forEach(selectedId => {
      const isChartCustomizationItem =
        String(selectedId).startsWith(CHART_CUSTOMIZATION_PREFIX) ||
        String(selectedId).startsWith(LEGACY_GROUPBY_PREFIX);
      if (!isChartCustomizationItem && !filters[selectedId]) {
        setDataMaskSelected(draft => {
          delete draft[selectedId];
        });
      }
    });
  }, [dataMaskApplied, dataMaskSelected, filters, setDataMaskSelected]);
};

// Ordinary filters follow chart loading. A chart may itself need a date filter to start.
export const useInitialization = (loadBeforeCharts: boolean) => {
  const [isInitialized, setIsInitialized] = useState(false);
  const charts = useSelector<RootState, ChartsState>(state => state.charts);
  const ready = loadBeforeCharts || isInitialized;
  const visibleCharts = ready
    ? []
    : Array.from(
        document.querySelectorAll<HTMLElement>(
          '.chart-slice[data-test-chart-id]',
        ),
      ).filter(holder => {
        const box = holder.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          box.top < window.innerHeight &&
          box.bottom > 0 &&
          box.left < window.innerWidth &&
          box.right > 0
        );
      });
  const visibleReady =
    visibleCharts.length > 0 &&
    visibleCharts.every(holder => {
      const chart = charts[Number(holder.dataset.testChartId)];
      return chart && chart.chartStatus !== 'loading';
    });

  useEffect(() => {
    if (!isInitialized && (loadBeforeCharts || visibleReady))
      setIsInitialized(true);
  }, [isInitialized, loadBeforeCharts, visibleReady]);

  useEffect(() => {
    if (ready) return undefined;
    // Offscreen and inactive charts can remain lazy for the entire visit.
    const timer = setTimeout(() => setIsInitialized(true), 1000);
    return () => clearTimeout(timer);
  }, [ready]);

  return ready;
};
