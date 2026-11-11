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

import { useCallback, useMemo, useRef } from 'react';
import { isEqual } from 'lodash';
import {
  DataMask,
  DataMaskStateWithId,
  Divider,
  Filter,
  isFilterDivider,
} from '@superset-ui/core';
import { FilterBarOrientation } from 'src/dashboard/types';
import FilterControl from './FilterControls/FilterControl';
import { useFilters } from './state';
import FilterDivider from './FilterControls/FilterDivider';

export const useFilterControlFactory = (
  dataMaskSelected: DataMaskStateWithId,
  onFilterSelectionChange: (filter: Filter, dataMask: DataMask) => void,
  clearAllTriggers?: Record<string, boolean>,
  onClearAllComplete?: (filterId: string) => void,
  initializedFilters?: ReadonlySet<string>,
) => {
  const filters = useFilters();
  const filterValues = useMemo(
    () => Object.values(filters) as (Filter | Divider)[],
    [filters],
  );
  const previousFilters = useRef<
    {
      source: Filter | Divider;
      mask: DataMaskStateWithId[string];
      value: Filter | Divider;
    }[]
  >([]);
  const filtersWithValues: (Filter | Divider)[] = useMemo(() => {
    const next = filterValues.map((filter, index) => {
      const mask = dataMaskSelected[filter.id];
      const cached = previousFilters.current[index];
      const value =
        cached?.source === filter && cached.mask === mask
          ? cached.value
          : { ...filter, dataMask: mask };
      return { source: filter, mask, value };
    });
    previousFilters.current = next;
    return next.map(entry => entry.value);
  }, [filterValues, dataMaskSelected]);
  const previousDependencies = useRef<DataMaskStateWithId>({});
  const dependencyMasks = useMemo(() => {
    // Other controls consume query/filter state, not an input's transient search state.
    const next: DataMaskStateWithId = {};
    Object.entries(dataMaskSelected).forEach(([id, mask]) => {
      next[id] = {
        id: mask.id,
        extraFormData: mask.extraFormData,
        filterState: mask.filterState,
      };
    });
    if (!isEqual(previousDependencies.current, next))
      previousDependencies.current = next;
    return previousDependencies.current;
  }, [dataMaskSelected]);
  const clearHandlers = useMemo(
    () =>
      Object.fromEntries(
        filterValues.map(filter => [
          filter.id,
          onClearAllComplete ? () => onClearAllComplete(filter.id) : undefined,
        ]),
      ),
    [filterValues, onClearAllComplete],
  );

  const filterControlFactory = useCallback(
    (
      index: number,
      filterBarOrientation: FilterBarOrientation,
      overflow: boolean,
    ) => {
      const filter = filtersWithValues[index];
      if (isFilterDivider(filter)) {
        return (
          <FilterDivider
            title={filter.title}
            description={filter.description}
            orientation={filterBarOrientation}
            overflow={overflow}
          />
        );
      }
      return (
        <FilterControl
          dataMaskSelected={dependencyMasks}
          filter={filter}
          onFilterSelectionChange={onFilterSelectionChange}
          inView={false}
          orientation={filterBarOrientation}
          overflow={overflow}
          clearAllTrigger={clearAllTriggers?.[filter.id]}
          onClearAllComplete={clearHandlers[filter.id]}
          initializedFilters={initializedFilters}
        />
      );
    },
    [
      filtersWithValues,
      dependencyMasks,
      onFilterSelectionChange,
      clearAllTriggers,
      clearHandlers,
      initializedFilters,
    ],
  );

  return { filterControlFactory, filtersWithValues };
};
