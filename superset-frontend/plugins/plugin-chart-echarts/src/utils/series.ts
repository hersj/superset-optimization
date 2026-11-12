/* eslint-disable no-underscore-dangle */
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
  AxisType,
  ChartDataResponseResult,
  DataRecord,
  DataRecordValue,
  DTTM_ALIAS,
  ensureIsArray,
  LegendState,
  normalizeTimestamp,
  NumberFormats,
  NumberFormatter,
  TimeFormatter,
  ValueFormatter,
} from '@superset-ui/core';
import { SupersetTheme } from '@apache-superset/core/theme';
import { GenericDataType } from '@apache-superset/core/common';
import { LegendPaddingType, SortSeriesType } from '@superset-ui/chart-controls';
import { format } from 'echarts/core';
import type { LegendComponentOption } from 'echarts/components';
import type { SeriesOption } from 'echarts';
import { isEmpty, maxBy, meanBy, minBy, orderBy, sumBy } from 'lodash';
import {
  NULL_STRING,
  StackControlsValue,
  TIMESERIES_CONSTANTS,
} from '../constants';
import {
  EchartsTimeseriesSeriesType,
  LegendOrientation,
  LegendType,
  StackType,
} from '../types';
import { defaultLegendPadding } from '../defaults';

function isDefined<T>(value: T | undefined | null): boolean {
  return value !== undefined && value !== null;
}

const DEFAULT_LEGEND_ITEM_GAP = 10;
const DEFAULT_LEGEND_ICON_WIDTH = 25;
const LEGEND_ICON_LABEL_GAP = 5;
const LEGEND_HORIZONTAL_SIDE_GUTTER = 16;
const LEGEND_HORIZONTAL_ROW_HEIGHT = 24;
const LEGEND_HORIZONTAL_MAX_ROWS = 2;
const LEGEND_HORIZONTAL_MAX_HEIGHT_RATIO = 0.25;
const LEGEND_VERTICAL_SIDE_GUTTER = 16;
const LEGEND_VERTICAL_ROW_HEIGHT = 24;
const LEGEND_VERTICAL_MAX_WIDTH_RATIO = 0.4;
const LEGEND_SELECTOR_GAP = 10;
const LEGEND_MARGIN_GUTTER = 45;
// ECharts does not expose pre-render measurements for plain legends, so these
// values intentionally overestimate selector space to avoid clipping.
const ESTIMATED_LEGEND_SELECTOR_WIDTH = 112;
const LEGEND_TEXT_WIDTH_CACHE = new Map<string, number>();

type LegendDataItem =
  | string
  | number
  | null
  | undefined
  | { name?: string | number | null };

export type LegendLayoutResult = {
  effectiveMargin?: number;
  effectiveType: LegendType;
};

const SCROLL_LEGEND_LAYOUT: LegendLayoutResult = {
  effectiveType: LegendType.Scroll,
};

function getLegendLabel(item: LegendDataItem): string {
  if (typeof item === 'string' || typeof item === 'number') {
    return String(item);
  }

  if (item?.name === undefined || item.name === null) {
    return '';
  }

  return String(item.name);
}

function measureLegendTextWidth(text: string, theme: SupersetTheme): number {
  const cacheKey = `${theme.fontFamily}:${theme.fontSizeSM}:${text}`;
  const cachedWidth = LEGEND_TEXT_WIDTH_CACHE.get(cacheKey);
  if (cachedWidth !== undefined) {
    return cachedWidth;
  }

  let width = text.length * theme.fontSizeSM * 0.62;

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (context) {
      context.font = `${theme.fontSizeSM}px ${theme.fontFamily}`;
      ({ width } = context.measureText(text));
    }
  }

  LEGEND_TEXT_WIDTH_CACHE.set(cacheKey, width);
  return width;
}

function hasLegendLabel(item: LegendDataItem): boolean {
  if (item === null || item === undefined) {
    return false;
  }

  if (typeof item === 'object') {
    return item.name !== null && item.name !== undefined;
  }

  return true;
}

function getLegendLabels(items: LegendDataItem[]): string[] {
  return items.filter(hasLegendLabel).map(getLegendLabel);
}

function getLegendItemWidths(labels: string[], theme: SupersetTheme): number[] {
  return labels.map(
    label =>
      DEFAULT_LEGEND_ICON_WIDTH +
      LEGEND_ICON_LABEL_GAP +
      measureLegendTextWidth(label, theme),
  );
}

function estimateHorizontalLegendRows(
  labels: string[],
  chartWidth: number,
  showSelectors: boolean,
  theme: SupersetTheme,
): number {
  const availableWidth = Math.max(
    chartWidth - LEGEND_HORIZONTAL_SIDE_GUTTER,
    0,
  );
  if (availableWidth === 0) {
    return Infinity;
  }

  const legendItemWidths = getLegendItemWidths(labels, theme);

  if (legendItemWidths.length === 0) {
    if (showSelectors && ESTIMATED_LEGEND_SELECTOR_WIDTH > availableWidth) {
      return Infinity;
    }
    return 1;
  }

  let rows = 1;
  let rowWidth = 0;

  for (const itemWidth of legendItemWidths) {
    if (itemWidth > availableWidth) {
      return Infinity;
    }

    const nextWidth =
      rowWidth === 0
        ? itemWidth
        : rowWidth + DEFAULT_LEGEND_ITEM_GAP + itemWidth;
    if (rowWidth > 0 && nextWidth > availableWidth) {
      rows += 1;
      rowWidth = itemWidth;
    } else {
      rowWidth = nextWidth;
    }
  }

  if (showSelectors) {
    if (ESTIMATED_LEGEND_SELECTOR_WIDTH > availableWidth) {
      return Infinity;
    }
    const selectorWidth =
      rowWidth === 0
        ? ESTIMATED_LEGEND_SELECTOR_WIDTH
        : rowWidth + LEGEND_SELECTOR_GAP + ESTIMATED_LEGEND_SELECTOR_WIDTH;
    if (selectorWidth > availableWidth) {
      rows += 1;
    }
  }

  return rows;
}

export function getHorizontalLegendAvailableWidth({
  chartWidth,
  orientation,
  padding,
  zoomable = false,
}: {
  chartWidth: number;
  orientation: LegendOrientation.Top | LegendOrientation.Bottom;
  padding?: LegendPaddingType;
  zoomable?: boolean;
}): number {
  let availableWidth = chartWidth - (padding?.left ?? 0);

  if (orientation === LegendOrientation.Top && zoomable) {
    availableWidth -= TIMESERIES_CONSTANTS.legendTopRightOffset;
  }

  return Math.max(availableWidth, 0);
}

function getLongestLegendLabelWidth(
  labels: string[],
  theme: SupersetTheme,
): number {
  return labels.reduce(
    (maxWidth, label) =>
      Math.max(maxWidth, measureLegendTextWidth(label, theme)),
    0,
  );
}

function isHorizontalLegendOrientation(
  orientation: LegendOrientation,
): orientation is LegendOrientation.Top | LegendOrientation.Bottom {
  return (
    orientation === LegendOrientation.Top ||
    orientation === LegendOrientation.Bottom
  );
}

function getHorizontalPlainLegendLayout({
  availableHeight,
  availableWidth,
  currentMargin,
  legendLabels,
  orientation,
  showSelectors,
  theme,
}: {
  availableHeight: number;
  availableWidth: number;
  currentMargin: number;
  legendLabels: string[];
  orientation: LegendOrientation.Top | LegendOrientation.Bottom;
  showSelectors: boolean;
  theme: SupersetTheme;
}): LegendLayoutResult {
  const rowCount = estimateHorizontalLegendRows(
    legendLabels,
    availableWidth,
    showSelectors,
    theme,
  );
  const requiredMargin =
    defaultLegendPadding[orientation] +
    Math.max(0, rowCount - 1) * LEGEND_HORIZONTAL_ROW_HEIGHT;
  const maxLegendHeight =
    availableHeight > 0
      ? availableHeight * LEGEND_HORIZONTAL_MAX_HEIGHT_RATIO
      : Infinity;

  if (
    !Number.isFinite(rowCount) ||
    rowCount > LEGEND_HORIZONTAL_MAX_ROWS ||
    requiredMargin > maxLegendHeight
  ) {
    return SCROLL_LEGEND_LAYOUT;
  }

  return {
    effectiveMargin: Math.max(currentMargin, requiredMargin),
    effectiveType: LegendType.Plain,
  };
}

function getVerticalPlainLegendLayout({
  availableHeight,
  availableWidth,
  currentMargin,
  legendLabels,
  showSelectors,
  theme,
}: {
  availableHeight: number;
  availableWidth: number;
  currentMargin: number;
  legendLabels: string[];
  showSelectors: boolean;
  theme: SupersetTheme;
}): LegendLayoutResult {
  if (legendLabels.length === 0) {
    return {
      effectiveMargin: currentMargin,
      effectiveType: LegendType.Plain,
    };
  }

  const selectorHeight = showSelectors
    ? LEGEND_VERTICAL_ROW_HEIGHT + LEGEND_SELECTOR_GAP
    : 0;
  const effectiveAvailableHeight = Math.max(
    availableHeight - LEGEND_VERTICAL_SIDE_GUTTER - selectorHeight,
    0,
  );
  const rowsPerColumn = Math.floor(
    (effectiveAvailableHeight + DEFAULT_LEGEND_ITEM_GAP) /
      (LEGEND_VERTICAL_ROW_HEIGHT + DEFAULT_LEGEND_ITEM_GAP),
  );
  const requiredSelectorMargin = showSelectors
    ? ESTIMATED_LEGEND_SELECTOR_WIDTH + LEGEND_VERTICAL_SIDE_GUTTER
    : 0;
  const requiredMargin = Math.ceil(
    Math.max(
      getLongestLegendLabelWidth(legendLabels, theme) + LEGEND_MARGIN_GUTTER,
      requiredSelectorMargin,
    ),
  );
  const maxLegendWidth =
    availableWidth > 0
      ? availableWidth * LEGEND_VERTICAL_MAX_WIDTH_RATIO
      : Infinity;

  if (
    rowsPerColumn <= 0 ||
    legendLabels.length > rowsPerColumn ||
    requiredMargin > maxLegendWidth
  ) {
    return SCROLL_LEGEND_LAYOUT;
  }

  return {
    effectiveMargin: Math.max(currentMargin, requiredMargin),
    effectiveType: LegendType.Plain,
  };
}

export function getLegendLayoutResult({
  availableHeight,
  availableWidth,
  chartHeight,
  chartWidth,
  legendItems = [],
  legendMargin,
  orientation,
  show,
  showSelectors = true,
  theme,
  type,
}: {
  // Raw chart dimensions. Use availableWidth/availableHeight when other chart
  // UI elements reserve legend space before ECharts lays out the legend.
  availableHeight?: number;
  availableWidth?: number;
  chartHeight: number;
  chartWidth: number;
  legendItems?: LegendDataItem[];
  legendMargin?: string | number | null;
  orientation: LegendOrientation;
  show: boolean;
  showSelectors?: boolean;
  theme: SupersetTheme;
  type: LegendType;
}): LegendLayoutResult {
  if (!show || type !== LegendType.Plain) {
    return { effectiveType: type };
  }

  const resolvedLegendMargin =
    typeof legendMargin === 'number'
      ? legendMargin
      : defaultLegendPadding[orientation];
  const legendLabels = getLegendLabels(legendItems);
  const resolvedAvailableWidth = availableWidth ?? chartWidth;
  const resolvedAvailableHeight = availableHeight ?? chartHeight;

  if (isHorizontalLegendOrientation(orientation)) {
    return getHorizontalPlainLegendLayout({
      availableHeight: resolvedAvailableHeight,
      availableWidth: resolvedAvailableWidth,
      currentMargin: resolvedLegendMargin,
      legendLabels,
      orientation,
      showSelectors,
      theme,
    });
  }

  return getVerticalPlainLegendLayout({
    availableHeight: resolvedAvailableHeight,
    availableWidth: resolvedAvailableWidth,
    currentMargin: resolvedLegendMargin,
    legendLabels,
    showSelectors,
    theme,
  });
}

export type LegendGroupKind = 'current' | 'comparison';

export interface LegendGroupMetadata {
  groups: Record<string, string[]>;
  labels: Record<string, string>;
  kinds: Record<string, LegendGroupKind>;
  parents: Record<string, string>;
  stateKeys: Record<string, string>;
  offsets?: Record<string, string>;
}

export interface LegendGroupInput {
  name: string;
  currentLabel: string;
  timeOffset?: string;
}

/**
 * 功能审计（可重写规格）：时序图真实系列图例元数据
 * - 功能目的与触发方式：标准时序图和混合时序图在转换查询结果后调用，把真实 ECharts 系列合并为当前指标组和时间偏移组。
 * - 输入契约：每项提供唯一的真实系列 name、去除维度后的当前指标显示名，以及可选的 timeOffset；空偏移表示当前期。
 * - 输出契约：groups 使用真实系列名，parents 关联当前指标；自定义期间按指标拆分对比组，offsets 保留期间以兼容旧 comparison:<offset> 状态。
 * - 处理流程：先按当前指标或偏移建立桶并保留首次真实系列为代表值，再将当前组排在对比组之前，最后建立对比到当前的归属关系和稳定状态键。
 * - 业务规则：同一指标的多个维度合并；普通时间偏移仍共用对比图例，自定义期间按指标独立显示和选择；代表值始终是真实系列名。
 * - 状态与副作用：纯函数，只生成内存元数据，不修改查询结果、图表配置、看板数据库或浏览器存储。
 * - 外部依赖：仅依赖调用方提供的已转换真实系列名；调用方负责使用 resolveLegendState 和 ECharts action 应用状态。
 * - 异常与边界：空输入返回五个空对象；缺失父当前组的对比系列仍保留在偏移组，只不建立 parents 映射。
 * - 不变量与约束：每个真实系列最多属于一个组；组内成员顺序稳定；调用结果可重复且无副作用。
 * - 验证方式：series.test.ts 覆盖维度合并、真实代表值、偏移合并和父组映射。
 */
export function buildLegendGroupMetadata(
  inputs: LegendGroupInput[],
  comparisonByMetric = false,
): LegendGroupMetadata {
  type Group = {
    kind: LegendGroupKind;
    label: string;
    members: string[];
    offset?: string;
    stateKey: string;
  };

  const groups = new Map<string, Group>();
  const currentRepresentativeByLabel = new Map<string, string>();
  const currentLabelByMember = new Map<string, string>();

  inputs.forEach(({ name, currentLabel, timeOffset }) => {
    const member = String(name);
    const label = String(currentLabel ?? '');
    const kind: LegendGroupKind = timeOffset ? 'comparison' : 'current';
    const groupLabel = timeOffset && !comparisonByMetric ? timeOffset : label;
    const stateKey =
      timeOffset && comparisonByMetric
        ? `comparison:${timeOffset}:${label}`
        : `${kind}:${groupLabel}`;
    const group = groups.get(stateKey) ?? {
      kind,
      label: groupLabel,
      members: [],
      offset: timeOffset,
      stateKey,
    };

    if (!group.members.includes(member)) group.members.push(member);
    groups.set(stateKey, group);
    currentLabelByMember.set(member, label);
    if (kind === 'current' && !currentRepresentativeByLabel.has(label)) {
      currentRepresentativeByLabel.set(label, member);
    }
  });

  const orderedGroups = [...groups.values()].sort(
    (left, right) =>
      Number(left.kind === 'comparison') - Number(right.kind === 'comparison'),
  );
  const metadata: LegendGroupMetadata = {
    groups: {},
    labels: {},
    kinds: {},
    parents: {},
    stateKeys: {},
  };

  orderedGroups.forEach(group => {
    const [representative] = group.members;
    if (!representative) return;
    metadata.groups[representative] = group.members;
    metadata.stateKeys[representative] = group.stateKey;
    metadata.labels[representative] = group.label;
    metadata.kinds[representative] = group.kind;
    if (group.kind === 'comparison') {
      if (comparisonByMetric && group.offset) {
        metadata.offsets ??= {};
        metadata.offsets[representative] = group.offset;
      }
      group.members.forEach(member => {
        const parent = currentRepresentativeByLabel.get(
          currentLabelByMember.get(member) ?? '',
        );
        if (parent) metadata.parents[member] = parent;
      });
    }
  });

  return metadata;
}

/**
 * 功能审计（可重写规格）：时序图逻辑图例状态解析
 * - 功能目的与触发方式：标准时序图和混合时序图在生成选项、处理图例事件或刷新查询后调用，统一解析当前指标与时间对比图例的可见状态。
 * - 输入契约：selected 为稳定逻辑键、ECharts 真实代表系列、显示标签或旧维度成员到布尔值的映射，可为空；metadata 提供这些键的优先级所需的代表系列、成员系列、图例标签、分组类型和对比成员所属的当前指标。
 * - 输出契约：返回保留未知图例状态的完整映射，并为每个真实系列写入最终可见状态；当前组默认打开，对比组默认关闭，稳定逻辑键保留其独立开关。
 * - 处理流程：按稳定逻辑键、真实代表系列、显示标签、旧成员状态、默认值的顺序恢复逻辑状态，再按当前组状态约束对比成员，最后展开到所有真实系列成员。
 * - 业务规则：稳定逻辑键优先于代表系列、显示标签和旧维度成员；对比成员只有在自身 offset 组和所属当前指标均打开时可见；没有父当前组的对比成员只受 offset 组控制。
 * - 状态与副作用：纯函数，不修改输入对象，不写入数据库、缓存或浏览器存储。
 * - 异常与边界：缺失组类型按当前组处理；缺失父组的对比成员只受自身组状态控制。
 * - 不变量与约束：逻辑组代表值必须是真实系列名；同一成员只允许由一个逻辑组决定状态；调用必须是幂等的。
 * - 验证方式：series.test.ts 覆盖父组关闭、默认值、旧成员状态和真实成员展开。
 */
export function resolveLegendState(
  selected: LegendState | undefined,
  metadata: LegendGroupMetadata,
  defaultComparisonOffset?: string,
): LegendState {
  const input = selected ?? {};
  const state: LegendState = { ...input };
  const groupSelected: Record<string, boolean> = {};

  Object.entries(metadata.groups).forEach(([representative, members]) => {
    const kind = metadata.kinds[representative] ?? 'current';
    const label = metadata.labels[representative];
    const stateKey =
      metadata.stateKeys[representative] ?? `${kind}:${label ?? ''}`;
    const selectedByStateKey = input[stateKey];
    const offset = metadata.offsets?.[representative];
    const selectedByOffset = offset ? input[`comparison:${offset}`] : undefined;
    const selectedByRepresentative = input[representative];
    const selectedByLabel =
      !offset && label !== undefined ? input[label] : undefined;
    const memberValues = members
      .map(member => input[member])
      .filter((value): value is boolean => value !== undefined);
    const legacyMemberState =
      memberValues.length === 0
        ? undefined
        : kind === 'current'
          ? memberValues.every(Boolean)
          : memberValues.some(Boolean);
    const isSelected =
      selectedByStateKey ??
      selectedByRepresentative ??
      selectedByOffset ??
      selectedByLabel ??
      legacyMemberState ??
      (kind !== 'comparison' ||
        (defaultComparisonOffset !== undefined &&
          (offset ?? label) === defaultComparisonOffset));

    groupSelected[representative] = isSelected;
    state[stateKey] = isSelected;
    state[representative] = isSelected;
  });

  Object.entries(metadata.groups).forEach(([representative, members]) => {
    const kind = metadata.kinds[representative] ?? 'current';
    members.forEach(member => {
      const parent = metadata.parents[member];
      state[member] =
        groupSelected[representative] &&
        (kind !== 'comparison' || !parent || groupSelected[parent] !== false);
    });
  });

  return state;
}

/**
 * 功能审计（可重写规格）：时序图逻辑图例事件与双击聚焦状态
 * - 功能目的与触发方式：标准/混合时序图在用户单击、全选、反选或双击图例时调用；把 ECharts 的真实系列选择转换成 ChartRenderer 可合并的逻辑图例状态。
 * - 输入契约：selected 是 ECharts 本次事件的真实系列选择映射；metadata 描述逻辑组、真实成员、稳定状态键和当前/对比归属；changedName 是用户操作的图例名；mode 为 focus 时表示双击聚焦。
 * - 输出契约：普通单击仅返回被操作组的增量；全选/反选返回所有组；focus 返回所有当前可见逻辑组的完整状态，使目标组打开、其余组关闭；聚焦对比组时同时打开其所属当前指标。
 * - 处理流程：先把 changedName 定位为真实代表系列；focus 建立目标组及其对比父组的可见集合，再以所有代表系列构造映射并复用普通全量解析；其他事件按单击或全量范围解析并展开为真实成员。
 * - 业务规则：单击继续允许任意多选；双击只临时聚焦一个逻辑组，恢复动作由组件保存的快照处理；无时间对比的混合图没有逻辑分组，focus 直接按真实系列名保留目标并关闭其他系列；未知图例名保持已有单项值；对比指标无法脱离父当前指标单独显示，因此聚焦对比组必须保留所有关联父组。
 * - 状态与副作用：纯函数，不写入 ECharts、React、数据库、接口或浏览器存储。
 * - 外部依赖：依赖 buildLegendGroupMetadata/resolveLegendState 的真实代表值、稳定键和父子关系。
 * - 异常与边界：空分组的普通事件返回输入副本，focus 仅在目标真实系列存在时生成互斥选择，否则返回空增量；有分组时 focus 找不到目标组同样返回空增量；全选/反选保留未知旧键。
 * - 不变量与约束：不能用显示标签或虚拟 offset 替代真实系列代表值；普通单击不能覆盖未点击组；focus 结果必须可直接与 ChartRenderer 旧状态合并。
 * - 验证方式：series.test.ts 覆盖逻辑三图例及无对比混合图原始三图例聚焦；标准和混合组件测试覆盖双击聚焦、恢复和单击多选。
 */
export function getLegendStateChange(
  selected: LegendState | undefined,
  metadata: LegendGroupMetadata,
  changedName?: string,
  mode?: 'focus',
): LegendState {
  const input = selected ?? {};
  if (Object.keys(metadata.groups).length === 0) {
    if (mode === 'focus') {
      if (!changedName || input[changedName] === undefined) return {};
      return Object.fromEntries(
        Object.keys(input).map(name => [name, name === changedName]),
      );
    }
    return { ...input };
  }

  const changedRepresentative = changedName
    ? Object.entries(metadata.groups).find(
        ([representative, members]) =>
          representative === changedName ||
          members.includes(changedName) ||
          metadata.labels[representative] === changedName ||
          metadata.stateKeys[representative] === changedName,
      )?.[0]
    : undefined;

  if (mode === 'focus') {
    if (!changedRepresentative) return {};
    const focusedRepresentatives = new Set([changedRepresentative]);
    if (metadata.kinds[changedRepresentative] === 'comparison') {
      metadata.groups[changedRepresentative].forEach(member => {
        const parent = metadata.parents[member];
        if (parent) focusedRepresentatives.add(parent);
      });
    }
    const focusedSelection = Object.fromEntries(
      Object.keys(metadata.groups).map(representative => [
        representative,
        focusedRepresentatives.has(representative),
      ]),
    );
    return getLegendStateChange(focusedSelection, metadata);
  }

  const representatives = changedRepresentative
    ? [changedRepresentative]
    : changedName
      ? []
      : Object.keys(metadata.groups);
  const selectedForResolution = { ...input };
  if (changedRepresentative) {
    const stateKey = metadata.stateKeys[changedRepresentative];
    if (stateKey) delete selectedForResolution[stateKey];
  } else if (!changedName) {
    Object.values(metadata.stateKeys).forEach(stateKey => {
      delete selectedForResolution[stateKey];
    });
  }
  const resolved = resolveLegendState(selectedForResolution, metadata);
  const result: LegendState = {};

  representatives.forEach(representative => {
    const stateKey = metadata.stateKeys[representative];
    const groupSelected = stateKey
      ? (resolved[stateKey] ?? resolved[representative] ?? false)
      : (resolved[representative] ?? false);
    if (stateKey) result[stateKey] = groupSelected;
    result[representative] = resolved[representative] ?? groupSelected;
    metadata.groups[representative].forEach(member => {
      result[member] = resolved[member] ?? groupSelected;
    });
  });

  if (changedName && !changedRepresentative) {
    const value = input[changedName];
    if (value !== undefined) result[changedName] = value;
    return result;
  }

  if (!changedName) {
    const knownKeys = new Set(
      Object.entries(metadata.groups).flatMap(([representative, members]) => [
        representative,
        metadata.labels[representative],
        metadata.stateKeys[representative],
        ...members,
      ]),
    );
    Object.entries(input).forEach(([key, value]) => {
      if (!knownKeys.has(key)) result[key] = value;
    });
  }

  return result;
}

/**
 * Returns the stackId used in stacked series.
 * It will return the defaultId if the chart is not using time comparison.
 * If time comparison is used, it will return the time comparison value as the stackId
 * if the name includes the time comparison value.
 *
 * @param {string} defaultId The default stackId.
 * @param {string[]} timeCompare The time comparison values.
 * @param {string | number} name The name of the serie.
 *
 * @returns {string} The stackId.
 */
export function getTimeCompareStackId(
  defaultId: string,
  timeCompare: string[],
  name?: string | number,
): string {
  if (isEmpty(timeCompare)) {
    return defaultId;
  }
  // Each timeCompare is its own stack so it doesn't stack on top of original ones
  return (
    timeCompare.find(value => {
      if (typeof name === 'string') {
        // offset is represented as <offset>, group by list
        return (
          name === value ||
          name.endsWith(`, ${value}`) ||
          name.includes(`${value},`) ||
          // offset is represented as <metric>__<offset>
          name.includes(`__${value}`)
        );
      }
      return name?.toString().includes(value);
    }) || defaultId
  );
}

export function extractDataTotalValues(
  data: DataRecord[],
  opts: {
    stack: StackType;
    percentageThreshold: number;
    xAxisCol: string;
    legendState?: LegendState;
    timeCompare?: string[];
  },
): {
  totalStackedValues: number[];
  thresholdValues: number[];
} {
  const totalStackedValues: number[] = [];
  const thresholdValues: number[] = [];
  const {
    stack,
    percentageThreshold,
    xAxisCol,
    legendState,
    timeCompare = [],
  } = opts;
  if (stack) {
    data.forEach(datum => {
      const values = Object.keys(datum).reduce((prev, curr) => {
        if (
          curr === xAxisCol ||
          getTimeCompareStackId('obs', timeCompare, curr) !== 'obs'
        ) {
          return prev;
        }
        if (legendState?.[curr] === false) {
          return prev;
        }
        const value = datum[curr] || 0;
        return prev + (value as number);
      }, 0);
      totalStackedValues.push(values);
      thresholdValues.push(((percentageThreshold || 0) / 100) * values);
    });
  }
  return {
    totalStackedValues,
    thresholdValues,
  };
}

export function extractShowValueIndexes(
  series: SeriesOption[],
  opts: {
    stack: StackType;
    onlyTotal?: boolean;
    isHorizontal?: boolean;
    legendState?: LegendState;
  },
): number[] {
  const showValueIndexes: number[] = [];
  const { legendState, stack, isHorizontal, onlyTotal } = opts;
  if (stack) {
    series.forEach((entry, seriesIndex) => {
      const { data = [] } = entry;
      (data as [any, number][]).forEach((datum, dataIndex) => {
        if (entry.id && legendState?.[entry.id] === false) {
          return;
        }
        if (!onlyTotal && datum[isHorizontal ? 0 : 1] !== null) {
          showValueIndexes[dataIndex] = seriesIndex;
        }
        if (onlyTotal) {
          if (datum[isHorizontal ? 0 : 1] > 0) {
            showValueIndexes[dataIndex] = seriesIndex;
          }
          if (
            !showValueIndexes[dataIndex] &&
            datum[isHorizontal ? 0 : 1] !== null
          ) {
            showValueIndexes[dataIndex] = seriesIndex;
          }
        }
      });
    });
  }
  return showValueIndexes;
}

/** Labels and thresholds belong to one period stack, never the A/B union. */
export function extractPeriodStackValues(
  series: SeriesOption[],
  opts: Parameters<typeof extractShowValueIndexes>[1] & {
    timeCompare: string[];
    percentageThreshold: number;
    stackId?: (entry: SeriesOption) => string;
  },
): Record<
  string,
  {
    totalStackedValues: number[];
    thresholdValues: number[];
    showValueIndexes: number[];
  }
> {
  if (!opts.stack || (!opts.timeCompare.length && !opts.stackId)) return {};
  const periodOf = (entry: SeriesOption) =>
    opts.stackId?.(entry) ??
    getTimeCompareStackId('obs', opts.timeCompare, entry.name);
  return Object.fromEntries(
    [...new Set(series.map(periodOf))].map(period => {
      const members = series.map(entry =>
        periodOf(entry) === period ? entry : { ...entry, data: [] },
      );
      const totals: number[] = [];
      members.forEach(entry => {
        if (entry.id && opts.legendState?.[entry.id] === false) return;
        (entry.data as [unknown, unknown][]).forEach((datum, index) => {
          const value = datum[opts.isHorizontal ? 0 : 1];
          totals[index] =
            (totals[index] ?? 0) +
            (typeof value === 'number' && Number.isFinite(value) ? value : 0);
        });
      });
      return [
        period,
        {
          totalStackedValues: totals,
          thresholdValues: totals.map(
            total => (total * (opts.percentageThreshold || 0)) / 100,
          ),
          showValueIndexes: extractShowValueIndexes(members, opts),
        },
      ];
    }),
  );
}

export function sortAndFilterSeries(
  rows: DataRecord[],
  xAxis: string,
  extraMetricLabels: any[],
  sortSeriesType?: SortSeriesType,
  sortSeriesAscending?: boolean,
): string[] {
  const seriesNames = Object.keys(rows[0])
    .filter(key => key !== xAxis)
    .filter(key => !extraMetricLabels.includes(key));

  let aggregator: (name: string) => { name: string; value: any };

  switch (sortSeriesType) {
    case SortSeriesType.Sum:
      aggregator = name => ({ name, value: sumBy(rows, name) });
      break;
    case SortSeriesType.Min:
      aggregator = name => ({ name, value: minBy(rows, name)?.[name] });
      break;
    case SortSeriesType.Max:
      aggregator = name => ({ name, value: maxBy(rows, name)?.[name] });
      break;
    case SortSeriesType.Avg:
      aggregator = name => ({ name, value: meanBy(rows, name) });
      break;
    default: {
      const collator = new Intl.Collator(undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      return seriesNames.sort((a, b) =>
        sortSeriesAscending ? collator.compare(a, b) : collator.compare(b, a),
      );
    }
  }

  const sortedValues = seriesNames.map(aggregator);

  return orderBy(
    sortedValues,
    ['value', 'name'],
    [sortSeriesAscending ? 'asc' : 'desc', 'asc'],
  ).map(({ name }) => name);
}

export function sortRows(
  rows: DataRecord[],
  totalStackedValues: number[],
  xAxis: string,
  xAxisSortSeries: SortSeriesType,
  xAxisSortSeriesAscending: boolean,
) {
  const sortedRows = rows.map((row, idx) => {
    let sortKey: DataRecordValue = '';
    let aggregate: number | undefined;
    let entries = 0;
    Object.entries(row).forEach(([key, value]) => {
      const isValueDefined = isDefined(value);
      if (key === xAxis) {
        sortKey = value;
      }
      if (
        xAxisSortSeries === SortSeriesType.Name ||
        typeof value !== 'number'
      ) {
        return;
      }

      if (!(xAxisSortSeries === SortSeriesType.Avg && !isValueDefined)) {
        entries += 1;
      }

      switch (xAxisSortSeries) {
        case SortSeriesType.Avg:
        case SortSeriesType.Sum:
          if (aggregate === undefined) {
            aggregate = value;
          } else {
            aggregate += value;
          }
          break;
        case SortSeriesType.Min:
          aggregate =
            aggregate === undefined || (isValueDefined && value < aggregate)
              ? value
              : aggregate;
          break;
        case SortSeriesType.Max:
          aggregate =
            aggregate === undefined || (isValueDefined && value > aggregate)
              ? value
              : aggregate;
          break;
        default:
          break;
      }
    });
    if (
      xAxisSortSeries === SortSeriesType.Avg &&
      entries > 0 &&
      aggregate !== undefined
    ) {
      aggregate /= entries;
    }

    const value =
      xAxisSortSeries === SortSeriesType.Name
        ? typeof sortKey === 'string'
          ? sortKey.toLowerCase()
          : sortKey
        : aggregate;

    return {
      key: sortKey,
      value,
      row,
      totalStackedValue: totalStackedValues[idx],
    };
  });

  return orderBy(
    sortedRows,
    ['value'],
    [xAxisSortSeriesAscending ? 'asc' : 'desc'],
  ).map(({ row, totalStackedValue }) => ({ row, totalStackedValue }));
}

export function extractSeries(
  data: DataRecord[],
  opts: {
    fillNeighborValue?: number;
    xAxis?: string;
    extraMetricLabels?: string[];
    removeNulls?: boolean;
    stack?: StackType;
    totalStackedValues?: number[];
    isHorizontal?: boolean;
    sortSeriesType?: SortSeriesType;
    sortSeriesAscending?: boolean;
    xAxisSortSeries?: SortSeriesType;
    xAxisSortSeriesAscending?: boolean;
    personalSeriesOrder?: (name: string) => number | undefined;
    xAxisType?: AxisType;
    timeCompare?: string[];
    legendState?: LegendState;
  } = {},
): [SeriesOption[], number[], number | undefined] {
  const {
    fillNeighborValue,
    xAxis = DTTM_ALIAS,
    extraMetricLabels = [],
    removeNulls = false,
    stack = false,
    totalStackedValues = [],
    isHorizontal = false,
    sortSeriesType,
    sortSeriesAscending,
    xAxisSortSeries,
    xAxisSortSeriesAscending,
    personalSeriesOrder,
    xAxisType,
    timeCompare = [],
    legendState,
  } = opts;
  if (data.length === 0) return [[], [], undefined];
  const rows: DataRecord[] = data.map(datum => ({
    ...datum,
    [xAxis]:
      datum[xAxis] === null && xAxisType === AxisType.Category
        ? NULL_STRING
        : datum[xAxis],
  }));
  const sortedSeries = sortAndFilterSeries(
    rows,
    xAxis,
    extraMetricLabels,
    sortSeriesType,
    sortSeriesAscending,
  );
  if (personalSeriesOrder)
    sortedSeries.sort(
      (left, right) =>
        (personalSeriesOrder(left) ?? Infinity) -
        (personalSeriesOrder(right) ?? Infinity),
    );
  const sortedRows =
    isDefined(xAxisSortSeries) && isDefined(xAxisSortSeriesAscending)
      ? sortRows(
          rows,
          totalStackedValues,
          xAxis,
          xAxisSortSeries!,
          xAxisSortSeriesAscending!,
        )
      : rows.map((row, idx) => ({
          row,
          totalStackedValue: totalStackedValues[idx],
        }));

  const periodTotals =
    stack === StackControlsValue.Expand && timeCompare.length
      ? sortedRows.map(({ row }) => {
          const totals: Record<string, number> = {};
          sortedSeries.forEach(name => {
            if (legendState?.[name] === false) return;
            const period = getTimeCompareStackId('obs', timeCompare, name);
            const value = row[name];
            totals[period] =
              (totals[period] ?? 0) +
              (typeof value === 'number' && Number.isFinite(value) ? value : 0);
          });
          return totals;
        })
      : undefined;
  let minPositiveValue: number | undefined;
  const finalSeries = sortedSeries.map(name => ({
    id: name,
    name,
    data: sortedRows
      .map(({ row, totalStackedValue }, idx) => {
        const currentValue = row[name];
        if (
          typeof currentValue === 'number' &&
          currentValue > 0 &&
          (minPositiveValue === undefined || minPositiveValue > currentValue)
        ) {
          minPositiveValue = currentValue;
        }
        const isNextToDefinedValue =
          isDefined(rows[idx - 1]?.[name]) || isDefined(rows[idx + 1]?.[name]);
        const isFillNeighborValue =
          !isDefined(currentValue) &&
          isNextToDefinedValue &&
          fillNeighborValue !== undefined;
        let value: DataRecordValue | undefined = currentValue;
        if (isFillNeighborValue) {
          value = fillNeighborValue;
        } else if (
          stack === StackControlsValue.Expand &&
          totalStackedValue !== undefined &&
          (isDefined(value) || fillNeighborValue !== undefined)
        ) {
          const denominator =
            periodTotals?.[idx]?.[
              getTimeCompareStackId('obs', timeCompare, name)
            ] ?? totalStackedValue;
          value =
            denominator === 0 || !Number.isFinite(denominator)
              ? null
              : ((value || 0) as number) / denominator;
        }
        return [row[xAxis], value];
      })
      .filter(obs => !removeNulls || (obs[0] !== null && obs[1] !== null))
      .map(obs => (isHorizontal ? [obs[1], obs[0]] : obs)),
  }));
  return [
    finalSeries,
    sortedRows.map(({ totalStackedValue }) => totalStackedValue),
    minPositiveValue,
  ];
}

export function formatSeriesName(
  name: DataRecordValue | undefined,
  {
    numberFormatter,
    timeFormatter,
    coltype,
  }: {
    numberFormatter?: ValueFormatter;
    timeFormatter?: TimeFormatter;
    coltype?: GenericDataType;
  } = {},
): string {
  if (name === undefined || name === null) {
    return NULL_STRING;
  }
  if (typeof name === 'boolean' || typeof name === 'bigint') {
    return name.toString();
  }
  if (name instanceof Date || coltype === GenericDataType.Temporal) {
    const normalizedName =
      typeof name === 'string' ? normalizeTimestamp(name) : name;
    const d =
      normalizedName instanceof Date
        ? normalizedName
        : new Date(normalizedName);

    return timeFormatter ? timeFormatter(d) : d.toISOString();
  }
  if (typeof name === 'number') {
    return numberFormatter ? numberFormatter(name) : name.toString();
  }
  return name;
}

export const getColtypesMapping = ({
  coltypes = [],
  colnames = [],
}: Pick<ChartDataResponseResult, 'coltypes' | 'colnames'>): Record<
  string,
  GenericDataType
> =>
  colnames.reduce(
    (accumulator, item, index) => ({ ...accumulator, [item]: coltypes[index] }),
    {},
  );

export function extractGroupbyLabel({
  datum = {},
  groupby,
  numberFormatter,
  timeFormatter,
  coltypeMapping = {},
}: {
  datum?: DataRecord;
  groupby?: string[] | null;
  numberFormatter?: NumberFormatter;
  timeFormatter?: TimeFormatter;
  coltypeMapping?: Record<string, GenericDataType>;
}): string {
  return ensureIsArray(groupby)
    .map(val =>
      formatSeriesName(datum[val], {
        numberFormatter,
        timeFormatter,
        ...(coltypeMapping[val] && { coltype: coltypeMapping[val] }),
      }),
    )
    .join(', ');
}

export function getLegendProps(
  type: LegendType,
  orientation: LegendOrientation,
  show: boolean,
  theme: SupersetTheme,
  zoomable = false,
  legendState?: LegendState,
  padding?: LegendPaddingType,
): LegendComponentOption {
  const legend: LegendComponentOption = {
    orient: [LegendOrientation.Top, LegendOrientation.Bottom].includes(
      orientation,
    )
      ? 'horizontal'
      : 'vertical',
    show,
    type,
    selected: legendState ?? {},
    selector: ['all', 'inverse'],
    selectorLabel: {
      fontFamily: theme.fontFamily,
      fontSize: theme.fontSizeSM,
      color: theme.colorText,
      borderColor: theme.colorBorder,
    },
  };
  const MIN_LEGEND_WIDTH = 0;
  const MARGIN_GUTTER = 45;
  const getLegendWidth = (paddingWidth: number) =>
    Math.max(paddingWidth - MARGIN_GUTTER, MIN_LEGEND_WIDTH);

  switch (orientation) {
    case LegendOrientation.Left:
      legend.left = 0;
      if (padding?.left) {
        legend.textStyle = {
          overflow: 'truncate',
          width: getLegendWidth(padding.left),
        };
      }
      break;
    case LegendOrientation.Right:
      legend.right = 0;
      legend.top = zoomable ? TIMESERIES_CONSTANTS.legendRightTopOffset : 0;
      if (padding?.right) {
        legend.textStyle = {
          overflow: 'truncate',
          width: getLegendWidth(padding.right),
        };
      }
      break;
    case LegendOrientation.Bottom:
      legend.bottom = 0;
      if (padding?.left) {
        legend.left = padding.left;
      }
      if (type === LegendType.Plain) {
        legend.right = 0;
      }
      break;
    case LegendOrientation.Top:
      legend.top = 0;
      legend.right = zoomable ? TIMESERIES_CONSTANTS.legendTopRightOffset : 0;
      if (type === LegendType.Plain && padding?.left) {
        legend.left = padding.left;
      }
      break;
    default:
      legend.top = 0;
      legend.right = zoomable ? TIMESERIES_CONSTANTS.legendTopRightOffset : 0;
      break;
  }
  return legend;
}

export function getChartPadding(
  show: boolean,
  orientation: LegendOrientation,
  margin?: string | number | null,
  padding?: LegendPaddingType,
  isHorizontal?: boolean,
): {
  bottom: number;
  left: number;
  right: number;
  top: number;
} {
  let legendMargin;
  if (!show) {
    legendMargin = 0;
  } else if (
    margin === null ||
    margin === undefined ||
    typeof margin === 'string'
  ) {
    legendMargin = defaultLegendPadding[orientation];
  } else {
    legendMargin = margin;
  }

  const { bottom = 0, left = 0, right = 0, top = 0 } = padding || {};

  if (isHorizontal) {
    return {
      left:
        left + (orientation === LegendOrientation.Bottom ? legendMargin : 0),
      right:
        right + (orientation === LegendOrientation.Right ? legendMargin : 0),
      top: top + (orientation === LegendOrientation.Top ? legendMargin : 0),
      bottom:
        bottom + (orientation === LegendOrientation.Left ? legendMargin : 0),
    };
  }

  return {
    left: left + (orientation === LegendOrientation.Left ? legendMargin : 0),
    right: right + (orientation === LegendOrientation.Right ? legendMargin : 0),
    top: top + (orientation === LegendOrientation.Top ? legendMargin : 0),
    bottom:
      bottom + (orientation === LegendOrientation.Bottom ? legendMargin : 0),
  };
}

export function dedupSeries(series: SeriesOption[]): SeriesOption[] {
  const counter = new Map<string, number>();
  return series.map(row => {
    let { id } = row;
    if (id === undefined) return row;
    id = String(id);
    const count = counter.get(id) || 0;
    const suffix = count > 0 ? ` (${count})` : '';
    counter.set(id, count + 1);
    return {
      ...row,
      id: `${id}${suffix}`,
    };
  });
}

export function sanitizeHtml(text: string): string {
  return format.encodeHTML(text);
}

export function getAxisType(
  stack: StackType,
  forceCategorical?: boolean,
  dataType?: GenericDataType,
  seriesType?: EchartsTimeseriesSeriesType,
): AxisType {
  if (forceCategorical) {
    return AxisType.Category;
  }
  if (dataType === GenericDataType.Temporal) {
    return AxisType.Time;
  }
  if (
    dataType === GenericDataType.Numeric &&
    !stack &&
    seriesType !== EchartsTimeseriesSeriesType.Bar
  ) {
    return AxisType.Value;
  }
  return AxisType.Category;
}

export function getOverMaxHiddenFormatter(
  config: {
    max?: number;
    formatter?: ValueFormatter;
  } = {},
) {
  const { max, formatter } = config;
  // Only apply this logic if there's a MAX set in the controls
  const shouldHideIfOverMax = !!max || max === 0;

  return new NumberFormatter({
    formatFunc: value =>
      `${
        shouldHideIfOverMax && value > max
          ? ''
          : formatter?.format(value) || value
      }`,
    id: NumberFormats.OVER_MAX_HIDDEN,
  });
}

export function calculateLowerLogTick(minPositiveValue: number) {
  const logBase10 = Math.floor(Math.log10(minPositiveValue));
  return Math.pow(10, logBase10);
}

type BoundsType = {
  min?: number | 'dataMin';
  max?: number | 'dataMax';
  scale?: true;
};

export function getMinAndMaxFromBounds(
  axisType: AxisType,
  truncateAxis: boolean,
  min?: number,
  max?: number,
  seriesType?: EchartsTimeseriesSeriesType,
): BoundsType | {} {
  if (axisType === AxisType.Value && truncateAxis) {
    const ret: BoundsType = {};
    if (seriesType === EchartsTimeseriesSeriesType.Bar) {
      ret.scale = true;
    }
    if (min !== undefined) {
      ret.min = min;
    } else if (seriesType !== EchartsTimeseriesSeriesType.Bar) {
      ret.min = 'dataMin';
    }
    if (max !== undefined) {
      ret.max = max;
    } else if (seriesType !== EchartsTimeseriesSeriesType.Bar) {
      ret.max = 'dataMax';
    }
    return ret;
  }
  return {};
}

const TOOLTIP_SERIES_KEY = 'seriesId';
export function extractTooltipKeys(
  forecastValue: any[],
  yIndex: number,
  richTooltip?: boolean,
  tooltipSortByMetric?: boolean,
): string[] {
  if (richTooltip && tooltipSortByMetric) {
    return forecastValue
      .slice()
      .sort((a, b) => b.data[yIndex] - a.data[yIndex])
      .map(value => value[TOOLTIP_SERIES_KEY]);
  }
  if (richTooltip) {
    return forecastValue.map(s => s[TOOLTIP_SERIES_KEY]);
  }
  return [forecastValue[0][TOOLTIP_SERIES_KEY]];
}

export function groupData(data: DataRecord[], by?: string | null) {
  const seriesMap: Map<DataRecordValue | undefined, DataRecord[]> = new Map();
  if (by) {
    data.forEach(datum => {
      const value = seriesMap.get(datum[by]);
      if (value) {
        value.push(datum);
      } else {
        seriesMap.set(datum[by], [datum]);
      }
    });
  } else {
    seriesMap.set(undefined, data);
  }
  return seriesMap;
}
