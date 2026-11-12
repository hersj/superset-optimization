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
  createRef,
  forwardRef,
  useImperativeHandle,
  useMemo,
  RefObject,
} from 'react';

import { styled, withTheme } from '@apache-superset/core/theme';
import { t } from '@apache-superset/core/translation';
import { Icons } from '@superset-ui/core/components/Icons';

import type {
  ListViewFilterValue as FilterValue,
  ListViewFilters as Filters,
  InternalFilter,
  SelectOption,
} from '../types';
import type { FilterHandler } from './types';
import SearchFilter from './Search';
import SelectFilter from './Select';
import DateRangeFilter from './DateRange';
import NumericalRangeFilter from './NumericalRange';

interface UIFiltersProps {
  filters: Filters;
  internalFilters: InternalFilter[];
  updateFilterValue: (id: number, value: FilterValue['value']) => void;
  compact?: boolean;
}

const AdvancedFilters = styled.details`
  position: relative;
  summary {
    display: flex;
    align-items: center;
    gap: 8px;
    list-style: none;
    padding: 8px 12px;
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 8px;
    background: ${({ theme }) => theme.colorBgContainer};
  }
  summary::-webkit-details-marker {
    display: none;
  }
  .advanced-controls {
    position: absolute;
    top: 44px;
    left: 0;
    z-index: 20;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
    width: min(500px, calc(100vw - 48px));
    padding: 20px;
    background: ${({ theme }) => theme.colorBgContainer};
    border: 1px solid ${({ theme }) => theme.colorBorderSecondary};
    border-radius: 12px;
    box-shadow: ${({ theme }) => theme.boxShadowSecondary};
    > div {
      width: 100%;
      min-width: 0;
    }
  }
  &:not([open]) > .advanced-controls {
    display: none;
  }
  @media (max-width: 600px) {
    .advanced-controls {
      left: auto;
      right: 0;
      grid-template-columns: 1fr;
    }
  }
`;

function UIFilters(
  {
    filters,
    internalFilters = [],
    updateFilterValue,
    compact = false,
  }: UIFiltersProps,
  ref: RefObject<{ clearFilters: () => void }>,
) {
  const filterRefs = useMemo(
    () =>
      Array.from({ length: filters.length }, () => createRef<FilterHandler>()),
    [filters.length],
  );

  useImperativeHandle(ref, () => ({
    clearFilters: () => {
      filterRefs.forEach((filter: any) => {
        filter.current?.clearFilter?.();
      });
    },
  }));

  const controls = filters.map(
    (
      {
        Header,
        fetchSelects,
        key,
        id,
        input,
        optionFilterProps,
        paginate,
        selects,
        toolTipDescription,
        onFilterUpdate,
        loading,
        dateFilterValueType,
        min,
        max,
        dropdownStyle,
        autoComplete,
        inputName,
      },
      index,
    ) => {
      const initialValue = internalFilters?.[index]?.value;
      if (input === 'select') {
        return (
          <SelectFilter
            ref={filterRefs[index]}
            Header={Header}
            fetchSelects={fetchSelects}
            initialValue={initialValue}
            key={key}
            name={id}
            onSelect={(option: SelectOption | undefined, isClear?: boolean) => {
              if (onFilterUpdate) {
                // Filter change triggers both onChange AND onClear, only want to track onChange
                if (!isClear) {
                  onFilterUpdate(option);
                }
              }

              updateFilterValue(index, option);
            }}
            optionFilterProps={optionFilterProps}
            paginate={paginate}
            selects={selects}
            loading={loading ?? false}
            dropdownStyle={dropdownStyle}
          />
        );
      }
      if (input === 'search' && typeof Header === 'string') {
        return (
          <SearchFilter
            compact={compact}
            ref={filterRefs[index]}
            Header={Header}
            initialValue={initialValue}
            key={key}
            name={inputName ?? id}
            toolTipDescription={toolTipDescription}
            onSubmit={(value: string) => {
              if (onFilterUpdate) {
                onFilterUpdate(value);
              }

              updateFilterValue(index, value);
            }}
            autoComplete={autoComplete}
          />
        );
      }
      if (input === 'datetime_range') {
        return (
          <DateRangeFilter
            ref={filterRefs[index]}
            Header={Header}
            initialValue={initialValue}
            key={key}
            name={id}
            onSubmit={value => updateFilterValue(index, value)}
            dateFilterValueType={dateFilterValueType || 'unix'}
          />
        );
      }
      if (input === 'numerical_range') {
        return (
          <NumericalRangeFilter
            ref={filterRefs[index]}
            Header={Header}
            initialValue={initialValue}
            min={min}
            max={max}
            key={key}
            name={id}
            onSubmit={value => updateFilterValue(index, value)}
          />
        );
      }
      return null;
    },
  );
  if (!compact) return <>{controls}</>;
  const active = internalFilters.filter(
    (filter, index) =>
      filters[index].input !== 'search' &&
      filter.value !== undefined &&
      filter.value !== null &&
      filter.value !== '',
  ).length;
  return (
    <>
      {controls.filter((_, index) => filters[index].input === 'search')}
      <AdvancedFilters
        onKeyDown={event => {
          if (event.key === 'Escape') event.currentTarget.open = false;
        }}
      >
        <summary>
          <Icons.FilterOutlined />
          {t('Filters')}
          {active > 0 && <span>{active}</span>}
        </summary>
        <div className="advanced-controls">
          {controls.filter((_, index) => filters[index].input !== 'search')}
        </div>
      </AdvancedFilters>
    </>
  );
}

export default withTheme(forwardRef(UIFilters));
