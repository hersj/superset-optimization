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
  AnyFilterAction,
  SET_NATIVE_FILTERS_CONFIG_COMPLETE,
  SET_CHART_CUSTOMIZATIONS_CONFIG_COMPLETE,
  SET_IN_SCOPE_STATUS_OF_FILTERS,
  SET_FOCUSED_NATIVE_FILTER,
  UNSET_FOCUSED_NATIVE_FILTER,
  SET_HOVERED_NATIVE_FILTER,
  UNSET_HOVERED_NATIVE_FILTER,
  SET_HOVERED_CHART_CUSTOMIZATION,
  UNSET_HOVERED_CHART_CUSTOMIZATION,
  UPDATE_CASCADE_PARENT_IDS,
} from 'src/dashboard/actions/nativeFilters';
import {
  Divider,
  Filter,
  NativeFiltersState,
  ChartCustomization,
  ChartCustomizationDivider,
  isChartCustomization,
  isChartCustomizationDivider,
} from '@superset-ui/core';
import { isChartCustomizationId } from 'src/dashboard/components/nativeFilters/FiltersConfigModal/utils';
import { HYDRATE_DASHBOARD } from '../actions/hydrate';

interface ExtendedNativeFiltersState extends NativeFiltersState {
  hoveredChartCustomizationId?: string;
}

export function getInitialState({
  filterConfig,
  state: prevState,
}: {
  filterConfig?: Array<
    Filter | Divider | ChartCustomization | ChartCustomizationDivider
  >;
  state?: ExtendedNativeFiltersState;
}): ExtendedNativeFiltersState {
  const state: Partial<ExtendedNativeFiltersState> = {};

  if (filterConfig) {
    const filters = { ...prevState?.filters } as Record<
      string,
      Filter | Divider | ChartCustomization | ChartCustomizationDivider
    >;
    filterConfig.forEach(filter => {
      const { id } = filter;
      filters[id] = filter;
    });
    state.filters = filters;
  } else {
    state.filters = prevState?.filters ?? {};
  }

  state.focusedFilterId = undefined;
  state.hoveredChartCustomizationId = undefined;
  return state as ExtendedNativeFiltersState;
}

function handleFilterChangesComplete(
  state: ExtendedNativeFiltersState,
  filters: Array<
    Filter | Divider | ChartCustomization | ChartCustomizationDivider
  >,
) {
  // Create new filters object from backend response (deleted filters won't be included)
  const newFilters: Record<
    string,
    Filter | Divider | ChartCustomization | ChartCustomizationDivider
  > = {};

  filters.forEach(filter => {
    const existingFilter = state.filters[filter.id];
    if (filter.chartsInScope != null && filter.tabsInScope != null) {
      newFilters[filter.id] = filter;
    } else {
      newFilters[filter.id] = {
        ...filter,
        chartsInScope: filter.chartsInScope ?? existingFilter?.chartsInScope,
        tabsInScope: filter.tabsInScope ?? existingFilter?.tabsInScope,
      };
    }
  });

  const focusedFilterId =
    state.focusedFilterId && newFilters[state.focusedFilterId]
      ? state.focusedFilterId
      : undefined;
  const hoveredFilterId =
    state.hoveredFilterId && newFilters[state.hoveredFilterId]
      ? state.hoveredFilterId
      : undefined;

  return {
    ...state,
    filters: newFilters,
    focusedFilterId,
    hoveredFilterId,
  } as ExtendedNativeFiltersState;
}

function isCustomizationFilterEntry(
  id: string,
  item: Filter | Divider | ChartCustomization | ChartCustomizationDivider,
): boolean {
  return (
    isChartCustomization(item) ||
    isChartCustomizationDivider(item) ||
    isChartCustomizationId(id)
  );
}

function handleChartCustomizationChangesComplete(
  state: ExtendedNativeFiltersState,
  customizations: Array<ChartCustomization | ChartCustomizationDivider>,
) {
  // Strictly preserve all native filter entries so display-control updates
  // never wipe filter metadata or break time/cascade option dependencies.
  const newFilters: Record<
    string,
    Filter | Divider | ChartCustomization | ChartCustomizationDivider
  > = {};

  Object.entries(state.filters).forEach(([id, existingItem]) => {
    if (!isCustomizationFilterEntry(id, existingItem)) {
      newFilters[id] = existingItem;
    }
  });

  customizations.forEach(item => {
    const existingItem = state.filters[item.id];
    if (item.chartsInScope != null && item.tabsInScope != null) {
      newFilters[item.id] = item;
    } else {
      newFilters[item.id] = {
        ...item,
        chartsInScope: item.chartsInScope ?? existingItem?.chartsInScope,
        tabsInScope: item.tabsInScope ?? existingItem?.tabsInScope,
      };
    }
  });

  const hoveredChartCustomizationId =
    state.hoveredChartCustomizationId &&
    newFilters[state.hoveredChartCustomizationId]
      ? state.hoveredChartCustomizationId
      : undefined;

  return {
    ...state,
    filters: newFilters,
    hoveredChartCustomizationId,
  } as ExtendedNativeFiltersState;
}

export default function nativeFilterReducer(
  state: ExtendedNativeFiltersState = {
    filters: {},
  },
  action: AnyFilterAction,
) {
  switch (action.type) {
    case HYDRATE_DASHBOARD: {
      const incomingFilters = action.data.nativeFilters.filters;
      const existingFilters = state.filters;

      type FilterType =
        | Filter
        | Divider
        | ChartCustomization
        | ChartCustomizationDivider;
      const mergedFilters: Record<string, FilterType> = {};

      Object.entries(incomingFilters).forEach(([id, incomingFilter]) => {
        const filter = incomingFilter as FilterType;
        const existingFilter = existingFilters[id];
        if (
          filter.chartsInScope == null &&
          existingFilter?.chartsInScope != null
        ) {
          mergedFilters[id] = {
            ...filter,
            chartsInScope: existingFilter.chartsInScope,
            tabsInScope: existingFilter.tabsInScope,
          };
        } else {
          mergedFilters[id] = filter;
        }
      });

      return {
        filters: mergedFilters,
      };
    }

    case SET_IN_SCOPE_STATUS_OF_FILTERS:
      return getInitialState({ filterConfig: action.filterConfig, state });

    case SET_NATIVE_FILTERS_CONFIG_COMPLETE:
      return handleFilterChangesComplete(state, action.filterChanges);

    case SET_CHART_CUSTOMIZATIONS_CONFIG_COMPLETE:
      return handleChartCustomizationChangesComplete(
        state,
        action.customizations,
      );

    case SET_FOCUSED_NATIVE_FILTER:
      return {
        ...state,
        focusedFilterId: action.id,
      };

    case UNSET_FOCUSED_NATIVE_FILTER:
      return {
        ...state,
        focusedFilterId: undefined,
      };

    case SET_HOVERED_NATIVE_FILTER:
      return {
        ...state,
        hoveredFilterId: action.id,
      };

    case UNSET_HOVERED_NATIVE_FILTER:
      return {
        ...state,
        hoveredFilterId: undefined,
      };

    case SET_HOVERED_CHART_CUSTOMIZATION:
      return {
        ...state,
        hoveredChartCustomizationId: action.id,
      };

    case UNSET_HOVERED_CHART_CUSTOMIZATION:
      return {
        ...state,
        hoveredChartCustomizationId: undefined,
      };

    case UPDATE_CASCADE_PARENT_IDS:
      return {
        ...state,
        filters: {
          ...state.filters,
          [action.id]: {
            ...state.filters[action.id],
            cascadeParentIds: action.parentIds,
          },
        },
      };

    // TODO handle SET_FILTER_CONFIG_FAIL action
    default:
      return state;
  }
}
