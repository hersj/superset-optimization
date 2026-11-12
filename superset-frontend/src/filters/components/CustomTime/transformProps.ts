import { ChartProps } from '@superset-ui/core';
import { noOp } from 'src/utils/common';

export default function transformProps(chartProps: ChartProps) {
  const {
    formData,
    height,
    hooks,
    queriesData,
    width,
    behaviors,
    filterState,
    ownState,
    inputRef,
    displaySettings,
  } = chartProps;

  const {
    setDataMask = noOp,
    setHoveredFilter = noOp,
    unsetHoveredFilter = noOp,
    setFocusedFilter = noOp,
    unsetFocusedFilter = noOp,
    setFilterActive = noOp,
  } = hooks;

  const data = queriesData?.[0]?.data || [];
  let latestDataDate: string | null | undefined;
  if (formData.datasource && formData.groupby?.length) {
    const value = data[0]?.[formData.groupby[0]];
    const parsed =
      typeof value === 'string' || typeof value === 'number'
        ? new Date(value)
        : null;
    latestDataDate =
      parsed && !Number.isNaN(parsed.getTime())
        ? new Intl.DateTimeFormat('sv-SE', {
            timeZone: 'Asia/Shanghai',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(parsed)
        : null;
  }

  return {
    data,
    latestDataDate,
    ownState,
    filterState,
    formData,
    height,
    behaviors,
    setDataMask,
    setHoveredFilter,
    unsetHoveredFilter,
    setFocusedFilter,
    unsetFocusedFilter,
    setFilterActive,
    width,
    inputRef,
    filterBarOrientation: displaySettings?.filterBarOrientation,
    isOverflowingFilterBar: displaySettings?.isOverflowingFilterBar,
  };
}
