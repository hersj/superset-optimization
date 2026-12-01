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
  type CSSProperties,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ensureIsArray,
  getColumnLabel,
  type QueryFormColumn,
  type QueryFormMetric,
} from '@superset-ui/core';
import { t } from '@apache-superset/core/translation';
import { css, styled } from '@apache-superset/core/theme';
import {
  readPivotFreezeColumns,
  type PivotFreezeColumn,
} from '../../../../plugins/plugin-chart-pivot-table/src/react-pivottable/freezePivotColumns';
import {
  Button,
  Checkbox,
  Icons,
  Input,
  Modal,
} from '@superset-ui/core/components';
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  MAX_PERSONAL_TEMPLATE_SLOTS,
  PERSONAL_TEMPLATE_SLOTS,
  type PersonalChartLayout,
  type PersonalChartTemplate,
  type PersonalChartTemplateSlot,
} from 'src/dashboard/actions/personalChartLayout';
import { cachedSupersetGet } from 'src/utils/cachedSupersetGet';
import { resolveDimensionChineseLabel } from 'src/dashboard/util/charts/dimensionChineseLabels';
import {
  buildMetricDescriptors,
  PIVOT_METRIC_LAYOUT_VERSION,
  reconcileMetricLayout,
} from '../../../../plugins/plugin-chart-pivot-table/src/metricLayout';
import {
  buildGroupedMetricSections,
  flattenGroupedMetricSections,
  reorderMetricGroups,
  reorderMetricWithinGroup,
  resolveMetricGroups,
  type MetricGroupingDataset,
  type MetricGroupSection,
} from '../../../../plugins/plugin-chart-pivot-table/src/metricGrouping';

const GROUP_DRAG_PREFIX = 'group::';
const METRIC_DRAG_PREFIX = 'metric::';

const toGroupDragId = (groupKey: string) => `${GROUP_DRAG_PREFIX}${groupKey}`;
const toMetricDragId = (metricId: string) => `${METRIC_DRAG_PREFIX}${metricId}`;

const GripDots = () => (
  <svg
    width="10"
    height="14"
    viewBox="0 0 10 14"
    fill="currentColor"
    aria-hidden="true"
  >
    <circle cx="2.5" cy="2.5" r="1.2" />
    <circle cx="7.5" cy="2.5" r="1.2" />
    <circle cx="2.5" cy="7" r="1.2" />
    <circle cx="7.5" cy="7" r="1.2" />
    <circle cx="2.5" cy="11.5" r="1.2" />
    <circle cx="7.5" cy="11.5" r="1.2" />
  </svg>
);

const StyledModal = styled(Modal)`
  .ant-modal-body {
    padding: 0;
  }

  .ant-modal-footer {
    margin-top: 0;
    padding: ${({ theme }) => `${theme.sizeUnit * 3}px ${theme.sizeUnit * 5}px`};
    border-top: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  }
`;

const SplitContainer = styled.div`
  ${({ theme }) => css`
    display: flex;
    height: min(70vh, 580px);
    min-height: 420px;
    background: ${theme.colorBgContainer};
  `}
`;

const LeftPane = styled.div`
  ${({ theme }) => css`
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    border-right: 1px solid ${theme.colorBorderSecondary};
  `}
`;

const RightPane = styled.div`
  ${({ theme }) => css`
    width: 280px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: ${theme.colorBgContainer};
  `}
`;

const LeftToolbar = styled.div`
  ${({ theme }) => css`
    display: flex;
    align-items: center;
    gap: ${theme.sizeUnit * 2.5}px;
    padding: ${theme.sizeUnit * 3}px ${theme.sizeUnit * 5}px;
    border-bottom: 1px solid ${theme.colorBorderSecondary};
    flex-shrink: 0;
    flex-wrap: wrap;
  `}
`;

const ToolbarDivider = styled.span`
  ${({ theme }) => css`
    width: 1px;
    height: 16px;
    background: ${theme.colorBorderSecondary};
    flex-shrink: 0;
  `}
`;

const TemplateDropdownWrapper = styled.div`
  position: relative;
  flex-shrink: 0;
`;

const TemplateTriggerButton = styled.button`
  ${({ theme }) => css`
    display: inline-flex;
    align-items: center;
    gap: ${theme.sizeUnit * 1.5}px;
    border: 0;
    background: transparent;
    padding: ${theme.sizeUnit}px ${theme.sizeUnit * 1.5}px;
    border-radius: ${theme.borderRadius}px;
    font-size: ${theme.fontSize}px;
    font-weight: ${theme.fontWeightStrong};
    color: ${theme.colorText};
    cursor: pointer;
    max-width: 180px;

    &:hover {
      background: ${theme.colorFillTertiary};
    }

    span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `}
`;

const TemplateMenuPanel = styled.div`
  ${({ theme }) => css`
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 20;
    min-width: 300px;
    max-width: 360px;
    max-height: 340px;
    overflow-y: auto;
    background: ${theme.colorBgElevated};
    border: 1px solid ${theme.colorBorderSecondary};
    border-radius: ${theme.borderRadiusLG}px;
    box-shadow: ${theme.boxShadowSecondary};
    padding: ${theme.sizeUnit * 1.5}px 0;
  `}
`;

const TemplateMenuItem = styled.div<{ active?: boolean }>`
  ${({ theme, active }) => css`
    display: flex;
    align-items: center;
    gap: ${theme.sizeUnit * 2}px;
    padding: ${theme.sizeUnit * 2}px ${theme.sizeUnit * 3}px;
    background: ${active ? theme.colorPrimaryBg : 'transparent'};
    color: ${active ? theme.colorPrimary : theme.colorText};
    cursor: pointer;

    &:hover {
      background: ${active ? theme.colorPrimaryBg : theme.colorFillTertiary};
    }
  `}
`;

const TemplateMenuLabel = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 6px;
`;

const TemplateDefaultBadge = styled.span`
  ${({ theme }) => css`
    font-size: 11px;
    line-height: 16px;
    padding: 0 5px;
    border-radius: 3px;
    background: ${theme.colorPrimaryBg};
    color: ${theme.colorPrimary};
    border: 1px solid ${theme.colorPrimaryBorder};
    flex-shrink: 0;
  `}
`;

const TemplateActionLink = styled.button<{ danger?: boolean }>`
  ${({ theme, danger }) => css`
    border: 0;
    background: transparent;
    padding: 0 4px;
    font-size: 12px;
    color: ${danger ? theme.colorError : theme.colorTextSecondary};
    cursor: pointer;
    flex-shrink: 0;

    &:hover:not(:disabled) {
      color: ${danger ? theme.colorErrorHover : theme.colorPrimary};
    }

    &:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
  `}
`;

const TemplateMenuDivider = styled.div`
  ${({ theme }) => css`
    height: 1px;
    margin: ${theme.sizeUnit}px 0;
    background: ${theme.colorBorderSecondary};
  `}
`;

const TemplateMenuSectionTitle = styled.div`
  ${({ theme }) => css`
    padding: ${theme.sizeUnit}px ${theme.sizeUnit * 3}px;
    font-size: 12px;
    color: ${theme.colorTextTertiary};
  `}
`;

const SearchBox = styled.div`
  flex: 1 1 180px;
  max-width: 240px;
  min-width: 140px;
`;

const FreezeControl = styled.label`
  ${({ theme }) => css`
    display: inline-flex;
    align-items: center;
    gap: ${theme.sizeUnit * 1.5}px;
    margin-left: auto;
    margin-bottom: 0;
    font-size: ${theme.fontSizeSM}px;
    color: ${theme.colorTextSecondary};
    white-space: nowrap;

    select {
      height: 30px;
      max-width: 150px;
      padding: 0 ${theme.sizeUnit * 2}px;
      border: 1px solid ${theme.colorBorder};
      border-radius: ${theme.borderRadius}px;
      background: ${theme.colorBgContainer};
      color: ${theme.colorText};
      font-size: ${theme.fontSizeSM}px;
    }
  `}
`;

const LeftScrollArea = styled.div`
  ${({ theme }) => css`
    flex: 1 1 0;
    overflow-y: auto;
    padding: ${theme.sizeUnit * 3.5}px ${theme.sizeUnit * 5}px
      ${theme.sizeUnit * 5}px;
  `}
`;

const GlobalActionsRow = styled.div`
  ${({ theme }) => css`
    display: flex;
    align-items: center;
    gap: ${theme.sizeUnit * 3}px;
    margin-bottom: ${theme.sizeUnit * 3}px;
  `}
`;

const InlineActionLink = styled.button`
  ${({ theme }) => css`
    border: 0;
    background: transparent;
    padding: 0;
    font-size: ${theme.fontSizeSM}px;
    color: ${theme.colorPrimary};
    cursor: pointer;

    &:hover:not(:disabled) {
      color: ${theme.colorPrimaryHover};
    }

    &:disabled {
      color: ${theme.colorTextDisabled};
      cursor: not-allowed;
    }
  `}
`;

const NoticeBanner = styled.div`
  ${({ theme }) => css`
    margin-bottom: ${theme.sizeUnit * 3}px;
    padding: ${theme.sizeUnit * 2}px ${theme.sizeUnit * 3}px;
    border-radius: ${theme.borderRadius}px;
    background: ${theme.colorWarningBg};
    border: 1px solid ${theme.colorWarningBorder};
    color: ${theme.colorText};
    font-size: ${theme.fontSizeSM}px;
  `}
`;

const GroupSectionBlock = styled.div`
  ${({ theme }) => css`
    margin-bottom: ${theme.sizeUnit * 4.5}px;

    &:last-child {
      margin-bottom: 0;
    }
  `}
`;

const GroupSectionHeader = styled.div`
  ${({ theme }) => css`
    display: flex;
    align-items: center;
    gap: ${theme.sizeUnit * 2.5}px;
    margin-bottom: ${theme.sizeUnit * 2.5}px;
    font-size: ${theme.fontSize}px;
    font-weight: ${theme.fontWeightStrong};
    color: ${theme.colorText};
  `}
`;

const SubtleTag = styled.span`
  ${({ theme }) => css`
    font-size: 12px;
    font-weight: normal;
    color: ${theme.colorTextTertiary};
  `}
`;

const CheckboxGrid = styled.div`
  ${({ theme }) => css`
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: ${theme.sizeUnit * 2.5}px ${theme.sizeUnit * 3}px;

    @media (max-width: 900px) {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    @media (max-width: 680px) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  `}
`;

const GridCheckboxLabel = styled.label<{ disabled?: boolean }>`
  ${({ theme, disabled }) => css`
    display: flex;
    align-items: center;
    gap: ${theme.sizeUnit * 1.5}px;
    min-width: 0;
    margin: 0;
    cursor: ${disabled ? 'not-allowed' : 'pointer'};
    color: ${disabled ? theme.colorTextDisabled : theme.colorText};
    font-size: ${theme.fontSizeSM}px;
    user-select: none;

    > span:last-child {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `}
`;

const RightHeader = styled.div`
  ${({ theme }) => css`
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: ${theme.sizeUnit * 3.5}px ${theme.sizeUnit * 4}px;
    border-bottom: 1px solid ${theme.colorBorderSecondary};
    font-size: ${theme.fontSize}px;
    font-weight: ${theme.fontWeightStrong};
    color: ${theme.colorText};
    flex-shrink: 0;

    span.count {
      font-weight: normal;
      color: ${theme.colorTextSecondary};
      margin-left: ${theme.sizeUnit}px;
    }
  `}
`;

const RightScrollArea = styled.div`
  ${({ theme }) => css`
    flex: 1 1 0;
    overflow-y: auto;
    padding: ${theme.sizeUnit * 2.5}px ${theme.sizeUnit * 3}px;
  `}
`;

const SelectedGroupContainer = styled.div<{ isDragging?: boolean }>`
  ${({ theme, isDragging }) => css`
    margin-bottom: ${theme.sizeUnit * 1.5}px;
    border-radius: ${theme.borderRadius}px;
    background: ${isDragging ? theme.colorFillSecondary : 'transparent'};
    opacity: ${isDragging ? 0.45 : 1};
  `}
`;

const SelectedGroupHeaderRow = styled.div`
  ${({ theme }) => css`
    display: flex;
    align-items: center;
    gap: ${theme.sizeUnit * 1.5}px;
    padding: ${theme.sizeUnit * 1.5}px ${theme.sizeUnit * 1.5}px;
    border-radius: ${theme.borderRadius}px;
    font-size: ${theme.fontSizeSM}px;
    font-weight: ${theme.fontWeightStrong};
    color: ${theme.colorText};

    &:hover {
      background: ${theme.colorFillTertiary};
    }
  `}
`;

const SelectedGroupChildren = styled.div`
  padding-left: 18px;
`;

const SelectedItemRow = styled.div<{ isDragging?: boolean }>`
  ${({ theme, isDragging }) => css`
    display: flex;
    align-items: center;
    gap: ${theme.sizeUnit * 1.5}px;
    padding: ${theme.sizeUnit * 1.5}px ${theme.sizeUnit * 1.5}px;
    border-radius: ${theme.borderRadius}px;
    font-size: ${theme.fontSizeSM}px;
    color: ${theme.colorText};
    background: ${isDragging ? theme.colorFillSecondary : 'transparent'};
    opacity: ${isDragging ? 0.45 : 1};

    &:hover {
      background: ${theme.colorFillTertiary};

      .remove-btn {
        opacity: 1;
      }
    }
  `}
`;

const DragHandle = styled.button`
  ${({ theme }) => css`
    border: 0;
    background: transparent;
    color: ${theme.colorTextTertiary};
    cursor: grab;
    padding: 2px;
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;

    &:active {
      cursor: grabbing;
    }

    &:hover {
      color: ${theme.colorText};
    }
  `}
`;

const CollapseToggle = styled.button`
  ${({ theme }) => css`
    border: 0;
    background: transparent;
    color: ${theme.colorTextTertiary};
    cursor: pointer;
    padding: 0 2px;
    display: inline-flex;
    align-items: center;
    font-size: 11px;
    flex-shrink: 0;

    &:hover {
      color: ${theme.colorText};
    }
  `}
`;

const SelectedLabel = styled.span`
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const RemoveButton = styled.button`
  ${({ theme }) => css`
    border: 0;
    background: transparent;
    color: ${theme.colorTextTertiary};
    cursor: pointer;
    padding: 0 4px;
    line-height: 1;
    font-size: 14px;
    opacity: 0;
    transition: opacity 0.15s ease;
    flex-shrink: 0;

    &:hover:not(:disabled) {
      color: ${theme.colorError};
    }

    &:focus-visible {
      opacity: 1;
    }

    &:disabled {
      cursor: not-allowed;
      opacity: 0.25;
    }
  `}
`;

const DragOverlayCard = styled.div`
  ${({ theme }) => css`
    display: flex;
    align-items: center;
    gap: ${theme.sizeUnit * 2}px;
    padding: ${theme.sizeUnit * 1.5}px ${theme.sizeUnit * 3}px;
    background: ${theme.colorBgElevated};
    border: 1px solid ${theme.colorPrimaryBorder};
    border-radius: ${theme.borderRadius}px;
    box-shadow: ${theme.boxShadowSecondary};
    font-size: ${theme.fontSizeSM}px;
    color: ${theme.colorText};
    max-width: 256px;
  `}
`;

const FooterContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  flex-wrap: wrap;
`;

const FooterGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

const SaveTemplateBar = styled.div`
  ${({ theme }) => css`
    display: flex;
    align-items: center;
    gap: ${theme.sizeUnit * 2}px;
    padding: ${theme.sizeUnit * 2.5}px ${theme.sizeUnit * 5}px;
    background: ${theme.colorFillQuaternary};
    border-top: 1px solid ${theme.colorBorderSecondary};
  `}
`;

const EmptyHint = styled.div`
  ${({ theme }) => css`
    padding: ${theme.sizeUnit * 6}px 0;
    text-align: center;
    color: ${theme.colorTextTertiary};
    font-size: ${theme.fontSizeSM}px;
  `}
`;

type SortableSelectedMetricRowProps = {
  id: string;
  groupKey: string;
  label: string;
  disableRemove: boolean;
  onRemove: (metricId: string) => void;
};

const SortableSelectedMetricRow = ({
  id,
  groupKey,
  label,
  disableRemove,
  onRemove,
}: SortableSelectedMetricRowProps) => {
  const dragId = toMetricDragId(id);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: dragId,
    data: { type: 'metric', groupKey, metricId: id, label },
  });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <SelectedItemRow ref={setNodeRef} style={style} isDragging={isDragging}>
      <DragHandle
        type="button"
        aria-label={t('拖拽排序：%s', label)}
        {...attributes}
        {...listeners}
      >
        <GripDots />
      </DragHandle>
      <SelectedLabel title={label}>{label}</SelectedLabel>
      <RemoveButton
        type="button"
        className="remove-btn"
        aria-label={t('移除 %s', label)}
        disabled={disableRemove}
        onClick={() => onRemove(id)}
      >
        ×
      </RemoveButton>
    </SelectedItemRow>
  );
};

type SortableSelectedGroupProps = {
  groupKey: string;
  label: string;
  visibleMetrics: Array<{ id: string; label: string }>;
  collapsed: boolean;
  disableRemove: boolean;
  onToggleCollapse: (groupKey: string) => void;
  onRemoveMetric: (metricId: string) => void;
};

const SortableSelectedGroup = ({
  groupKey,
  label,
  visibleMetrics,
  collapsed,
  disableRemove,
  onToggleCollapse,
  onRemoveMetric,
}: SortableSelectedGroupProps) => {
  const dragId = toGroupDragId(groupKey);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: dragId,
    data: { type: 'group', groupKey, label, count: visibleMetrics.length },
  });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <SelectedGroupContainer
      ref={setNodeRef}
      style={style}
      isDragging={isDragging}
    >
      <SelectedGroupHeaderRow>
        <DragHandle
          type="button"
          aria-label={t('拖拽分组：%s', label)}
          {...attributes}
          {...listeners}
        >
          <GripDots />
        </DragHandle>
        <CollapseToggle
          type="button"
          aria-label={collapsed ? t('展开分组 %s', label) : t('收起分组 %s', label)}
          onClick={() => onToggleCollapse(groupKey)}
        >
          {collapsed ? '▸' : '▾'}
        </CollapseToggle>
        <SelectedLabel title={label}>{label}</SelectedLabel>
        <SubtleTag>({visibleMetrics.length})</SubtleTag>
      </SelectedGroupHeaderRow>
      {!collapsed && (
        <SelectedGroupChildren>
          <SortableContext
            items={visibleMetrics.map(item => toMetricDragId(item.id))}
            strategy={verticalListSortingStrategy}
          >
            {visibleMetrics.map(item => (
              <SortableSelectedMetricRow
                key={item.id}
                id={item.id}
                groupKey={groupKey}
                label={item.label}
                disableRemove={disableRemove}
                onRemove={onRemoveMetric}
              />
            ))}
          </SortableContext>
        </SelectedGroupChildren>
      )}
    </SelectedGroupContainer>
  );
};

function isSameDraftLayout(
  a: PersonalChartLayout,
  b: PersonalChartLayout | undefined,
): boolean {
  if (!b) return false;
  return (
    a.ordered_metric_ids.length === b.ordered_metric_ids.length &&
    a.ordered_metric_ids.every((id, idx) => id === b.ordered_metric_ids[idx]) &&
    a.hidden_metric_ids.length === b.hidden_metric_ids.length &&
    a.hidden_metric_ids.every((id, idx) => id === b.hidden_metric_ids[idx]) &&
    (a.frozen_column_key ?? null) === (b.frozen_column_key ?? null) &&
    (a.frozen_column_count || 0) === (b.frozen_column_count || 0)
  );
}

interface PivotMetricLayoutModalProps {
  show: boolean;
  chartId?: number;
  metrics: QueryFormMetric[];
  groupbyRows?: QueryFormColumn[];
  columnConfig?: Record<string, Record<string, unknown>>;
  datasourceId?: string;
  dataset?: MetricGroupingDataset;
  initialLayout?: PersonalChartLayout;
  dashboardSharedLayout?: PersonalChartLayout | null;
  templates: PersonalChartTemplate[];
  legacyTemplates?: PersonalChartTemplate[];
  activeSlot: PersonalChartTemplateSlot | null;
  isSaving?: boolean;
  onHide: () => void;
  onApply: (
    layout: PersonalChartLayout | null,
    slot: PersonalChartTemplateSlot | null,
  ) => Promise<void> | void;
  onSaveTemplate: (
    slot: PersonalChartTemplateSlot,
    name: string,
    layout: PersonalChartLayout,
  ) => Promise<void> | void;
  onSetDefault: (slot: PersonalChartTemplateSlot) => Promise<void> | void;
  onDeleteTemplate: (slot: PersonalChartTemplateSlot) => Promise<void> | void;
  onSaveDashboardLayout?: (layout: PersonalChartLayout) => Promise<void> | void;
  onDisableDashboardLayout?: () => Promise<void> | void;
}

export default function PivotMetricLayoutModal({
  show,
  chartId,
  metrics,
  groupbyRows,
  columnConfig,
  datasourceId,
  dataset,
  initialLayout,
  dashboardSharedLayout,
  templates,
  legacyTemplates = [],
  activeSlot,
  isSaving = false,
  onHide,
  onApply,
  onSaveTemplate,
  onSetDefault,
  onDeleteTemplate,
}: PivotMetricLayoutModalProps) {
  const metricDescriptors = useMemo(
    () => buildMetricDescriptors(metrics),
    [metrics],
  );
  const [fetchedDataset, setFetchedDataset] =
    useState<MetricGroupingDataset | undefined>(undefined);
  const effectiveDataset = useMemo<MetricGroupingDataset | undefined>(() => {
    if (!dataset && !fetchedDataset) return undefined;
    return {
      ...dataset,
      ...fetchedDataset,
      columns: fetchedDataset?.columns?.length
        ? fetchedDataset.columns
        : dataset?.columns,
      metrics: fetchedDataset?.metrics?.length
        ? fetchedDataset.metrics
        : dataset?.metrics,
      folders: fetchedDataset?.folders?.length
        ? fetchedDataset.folders
        : dataset?.folders,
      verbose_map: {
        ...dataset?.verbose_map,
        ...fetchedDataset?.verbose_map,
      },
    };
  }, [dataset, fetchedDataset]);

  const [orderedMetricIds, setOrderedMetricIds] = useState<string[]>([]);
  const [hiddenMetricIds, setHiddenMetricIds] = useState<string[]>([]);
  const [frozenColumnKey, setFrozenColumnKey] = useState<
    string | null | undefined
  >(null);
  const [freezeColumns, setFreezeColumns] = useState<PivotFreezeColumn[]>([]);
  const [search, setSearch] = useState('');
  const [selectedTemplateSlot, setSelectedTemplateSlot] = useState<
    PersonalChartTemplateSlot | 'system-default' | null
  >(null);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [saveAsNewOpen, setSaveAsNewOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [renamingSlot, setRenamingSlot] =
    useState<PersonalChartTemplateSlot | null>(null);
  const [renamingName, setRenamingName] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<
    Record<string, boolean>
  >({});
  const [hasReorderedDraft, setHasReorderedDraft] = useState(false);
  const [activeDragItem, setActiveDragItem] = useState<{
    type: 'group' | 'metric';
    label: string;
    count?: number;
  } | null>(null);

  const initializedEditor = useRef<{ chartId?: number } | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  // Pull full dataset metadata (description/extra/folders) when modal opens if not
  // already hydrated via dashboard datasources (avoids 404 for Dashboard RBAC viewers).
  useEffect(() => {
    if (!show || !datasourceId) return;
    if (dataset?.columns?.length && dataset?.metrics?.length) return;
    const numericId = Number(String(datasourceId).split('__')[0]);
    if (!Number.isFinite(numericId) || numericId <= 0) return;
    let cancelled = false;
    cachedSupersetGet({ endpoint: `/api/v1/dataset/${numericId}` })
      .then(({ json }) => {
        if (!cancelled && json?.result) {
          setFetchedDataset(json.result as MetricGroupingDataset);
        }
      })
      .catch(() => {
        // Silently fall back to Redux dataset + built-in category dictionary.
      });
    return () => {
      cancelled = true;
    };
  }, [show, datasourceId]);

  // Close template menu when clicking outside.
  useEffect(() => {
    if (!templateMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setTemplateMenuOpen(false);
        setRenamingSlot(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [templateMenuOpen]);

  const applyLayoutToDraft = (
    targetLayout: PersonalChartLayout | null | undefined,
    columns: PivotFreezeColumn[],
    slotSelection: PersonalChartTemplateSlot | 'system-default' | null,
  ) => {
    const reconciled = reconcileMetricLayout(metricDescriptors, targetLayout, {
      includeMissingMetrics: true,
    });
    setOrderedMetricIds(reconciled.orderedMetricIds);
    setHiddenMetricIds(reconciled.hiddenMetricIds);
    setHasReorderedDraft(false);
    setFrozenColumnKey(
      targetLayout?.frozen_column_key !== undefined
        ? targetLayout.frozen_column_key
        : columns.find(
            column => column.count === targetLayout?.frozen_column_count,
          )?.key || (targetLayout?.frozen_column_count ? undefined : null),
    );
    setSelectedTemplateSlot(slotSelection);
  };

  useEffect(() => {
    if (!show) {
      initializedEditor.current = null;
      setTemplateMenuOpen(false);
      setSaveAsNewOpen(false);
      setRenamingSlot(null);
      return;
    }
    if (
      initializedEditor.current &&
      initializedEditor.current.chartId === chartId
    ) {
      return;
    }
    initializedEditor.current = { chartId };
    const table = document.querySelector<HTMLElement>(
      `#chart-id-${chartId} .pvtTable, #chart-id-${chartId} [data-pivot-freeze-columns]`,
    );
    const columns = table ? readPivotFreezeColumns(table) : [];
    setFreezeColumns(columns);
    const initialSelection: PersonalChartTemplateSlot | 'system-default' | null =
      activeSlot && templates.some(item => item.slot === activeSlot)
        ? activeSlot
        : !initialLayout
          ? 'system-default'
          : null;
    applyLayoutToDraft(initialLayout, columns, initialSelection);
    setSearch('');
    setSaveAsNewOpen(false);
    setNewTemplateName('');
    setRenamingSlot(null);
    setCollapsedGroups({});
  }, [
    show,
    chartId,
    initialLayout,
    dashboardSharedLayout,
    metricDescriptors,
    templates,
    activeSlot,
  ]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 4 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const metricsById = useMemo(
    () => new Map(metricDescriptors.map(metric => [metric.id, metric])),
    [metricDescriptors],
  );

  const hiddenSet = useMemo(() => new Set(hiddenMetricIds), [hiddenMetricIds]);

  const resolvedGroups = useMemo(
    () =>
      resolveMetricGroups(metricDescriptors, orderedMetricIds, {
        dataset: effectiveDataset,
        columnConfig,
      }),
    [metricDescriptors, orderedMetricIds, effectiveDataset, columnConfig],
  );

  const groupSections: MetricGroupSection[] = resolvedGroups.sections;

  const lockedDimensionLabels = useMemo(() => {
    const rawCols = ensureIsArray(groupbyRows);
    const datasetColsByName = new Map(
      (effectiveDataset?.columns || []).map(col => [
        col.column_name || col.name || '',
        col.verbose_name,
      ]),
    );
    return rawCols
      .map(col => {
        const rawName = getColumnLabel(col);
        return resolveDimensionChineseLabel(rawName, {
          verboseName: datasetColsByName.get(rawName),
          verboseMap: effectiveDataset?.verbose_map,
          columnConfig,
        });
      })
      .filter(Boolean);
  }, [groupbyRows, effectiveDataset, columnConfig]);

  const searchLower = search.trim().toLowerCase();

  const matchingLockedDimensions = useMemo(() => {
    if (!searchLower) return lockedDimensionLabels;
    if ('基础信息'.includes(searchLower)) return lockedDimensionLabels;
    return lockedDimensionLabels.filter(label =>
      label.toLowerCase().includes(searchLower),
    );
  }, [lockedDimensionLabels, searchLower]);

  // Left pane sections preserve canonical group order while searching/selecting.
  const leftPaneSections = useMemo(() => {
    const byKey = new Map(groupSections.map(section => [section.key, section]));
    const orderedKeys = [
      ...resolvedGroups.defaultGroupOrder.filter(key => byKey.has(key)),
      ...groupSections
        .map(section => section.key)
        .filter(key => !resolvedGroups.defaultGroupOrder.includes(key)),
    ];
    return orderedKeys
      .map(key => {
        const section = byKey.get(key)!;
        const groupMatched =
          !searchLower || section.label.toLowerCase().includes(searchLower);
        const items = section.metricIds
          .map(id => metricsById.get(id))
          .filter((item): item is NonNullable<typeof item> => Boolean(item))
          .filter(
            item =>
              groupMatched || item.label.toLowerCase().includes(searchLower),
          );
        return { ...section, items };
      })
      .filter(section => section.items.length > 0);
  }, [groupSections, resolvedGroups.defaultGroupOrder, metricsById, searchLower]);

  // Right pane shows ONLY visible metrics in current drag order (unaffected by left search).
  const rightPaneSections = useMemo(
    () =>
      groupSections
        .map(section => ({
          ...section,
          visibleMetrics: section.metricIds
            .filter(id => !hiddenSet.has(id))
            .map(id => metricsById.get(id))
            .filter((item): item is NonNullable<typeof item> => Boolean(item)),
        }))
        .filter(section => section.visibleMetrics.length > 0),
    [groupSections, hiddenSet, metricsById],
  );

  const visibleMetricCount = orderedMetricIds.filter(
    metricId => !hiddenSet.has(metricId),
  ).length;

  const matchingMetricIds = useMemo(
    () =>
      leftPaneSections.flatMap(section => section.items.map(item => item.id)),
    [leftPaneSections],
  );

  const allMatchingSelected =
    matchingMetricIds.length > 0 &&
    matchingMetricIds.every(id => !hiddenSet.has(id));

  const availableFreezeColumns = freezeColumns.filter(
    column =>
      (!column.metricId || !hiddenSet.has(column.metricId)) &&
      freezeColumns.filter(other => other.key === column.key).length === 1,
  );

  const handleToggleMetric = (metricId: string) => {
    setHiddenMetricIds(current => {
      if (current.includes(metricId)) {
        return current.filter(id => id !== metricId);
      }
      if (orderedMetricIds.length - current.length <= 1) {
        return current;
      }
      return [...current, metricId];
    });
  };

  const setIdsVisibility = (ids: string[], visible: boolean) => {
    const idSet = new Set(ids);
    setHiddenMetricIds(current => {
      if (visible) {
        return current.filter(id => !idSet.has(id));
      }
      const next = Array.from(new Set([...current, ...ids]));
      // Preserve at least 1 visible metric across the chart.
      if (next.length >= orderedMetricIds.length) {
        const keepId =
          orderedMetricIds.find(id => !idSet.has(id)) || orderedMetricIds[0];
        return keepId ? next.filter(id => id !== keepId) : current;
      }
      return next;
    });
  };

  // Restrict collisions: groups only collide with groups; metrics only collide within their group.
  const collisionDetection: CollisionDetection = args => {
    const activeId = String(args.active.id);
    if (activeId.startsWith(GROUP_DRAG_PREFIX)) {
      const groupContainers = args.droppableContainers.filter(container =>
        String(container.id).startsWith(GROUP_DRAG_PREFIX),
      );
      return closestCenter({ ...args, droppableContainers: groupContainers });
    }
    if (activeId.startsWith(METRIC_DRAG_PREFIX)) {
      const activeGroupKey = args.active.data.current?.groupKey;
      const sameGroupContainers = args.droppableContainers.filter(
        container =>
          String(container.id).startsWith(METRIC_DRAG_PREFIX) &&
          container.data.current?.groupKey === activeGroupKey,
      );
      return closestCenter({
        ...args,
        droppableContainers: sameGroupContainers,
      });
    }
    return closestCenter(args);
  };

  const handleDragStart = ({ active }: DragStartEvent) => {
    const data = active.data.current as
      | { type?: 'group' | 'metric'; label?: string; count?: number }
      | undefined;
    if (data?.type && data?.label) {
      setActiveDragItem({
        type: data.type,
        label: data.label,
        count: data.count,
      });
    }
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveDragItem(null);
    if (!over || active.id === over.id) return;
    const activeId = String(active.id);
    const overId = String(over.id);

    if (
      activeId.startsWith(GROUP_DRAG_PREFIX) &&
      overId.startsWith(GROUP_DRAG_PREFIX)
    ) {
      const activeGroupKey = activeId.slice(GROUP_DRAG_PREFIX.length);
      const overGroupKey = overId.slice(GROUP_DRAG_PREFIX.length);
      const nextSections = reorderMetricGroups(
        groupSections,
        activeGroupKey,
        overGroupKey,
      );
      setHasReorderedDraft(true);
      setOrderedMetricIds(flattenGroupedMetricSections(nextSections));
      return;
    }

    if (
      activeId.startsWith(METRIC_DRAG_PREFIX) &&
      overId.startsWith(METRIC_DRAG_PREFIX)
    ) {
      const activeGroupKey = active.data.current?.groupKey as
        | string
        | undefined;
      const overGroupKey = over.data.current?.groupKey as string | undefined;
      if (!activeGroupKey || activeGroupKey !== overGroupKey) {
        return;
      }
      const activeMetricId = activeId.slice(METRIC_DRAG_PREFIX.length);
      const overMetricId = overId.slice(METRIC_DRAG_PREFIX.length);
      const nextSections = reorderMetricWithinGroup(
        groupSections,
        activeGroupKey,
        activeMetricId,
        overMetricId,
      );
      setHasReorderedDraft(true);
      setOrderedMetricIds(flattenGroupedMetricSections(nextSections));
    }
  };

  const buildDraftLayout = (): PersonalChartLayout => {
    // Preserve untouched legacy interleaved order until the user explicitly reorders.
    const nextOrdered = hasReorderedDraft
      ? flattenGroupedMetricSections(
          buildGroupedMetricSections(
            orderedMetricIds,
            resolvedGroups.groupByMetricId,
            resolvedGroups.defaultGroupOrder,
          ),
        )
      : orderedMetricIds;
    const hiddenOrder = nextOrdered.filter(id => hiddenSet.has(id));
    return {
      ordered_metric_ids: nextOrdered,
      hidden_metric_ids: hiddenOrder,
      frozen_column_count:
        frozenColumnKey === undefined
          ? initialLayout?.frozen_column_count || 0
          : 0,
      ...(frozenColumnKey !== undefined
        ? { frozen_column_key: frozenColumnKey }
        : {}),
      ...(initialLayout?.column_widths
        ? { column_widths: initialLayout.column_widths }
        : {}),
      version: PIVOT_METRIC_LAYOUT_VERSION,
    };
  };

  const canPersistTemplate = metricDescriptors.every(
    metric => metric.canPersist,
  );

  const selectedTemplate =
    typeof selectedTemplateSlot === 'number'
      ? templates.find(item => item.slot === selectedTemplateSlot)
      : undefined;

  const projectTemplateForCurrentChart = (
    templateLayout: PersonalChartLayout,
  ): PersonalChartLayout => {
    const reconciled = reconcileMetricLayout(metricDescriptors, templateLayout, {
      includeMissingMetrics: true,
    });
    const resolvedFreezeKey =
      templateLayout.frozen_column_key !== undefined
        ? templateLayout.frozen_column_key
        : freezeColumns.find(
            column => column.count === templateLayout.frozen_column_count,
          )?.key || (templateLayout.frozen_column_count ? undefined : null);
    return {
      ordered_metric_ids: reconciled.orderedMetricIds,
      hidden_metric_ids: reconciled.hiddenMetricIds,
      frozen_column_count:
        resolvedFreezeKey === undefined
          ? templateLayout.frozen_column_count || 0
          : 0,
      ...(resolvedFreezeKey !== undefined
        ? { frozen_column_key: resolvedFreezeKey }
        : {}),
      version: PIVOT_METRIC_LAYOUT_VERSION,
    };
  };

  const currentDraft = buildDraftLayout();
  const isDraftMatchingSelectedTemplate = Boolean(
    selectedTemplate &&
      isSameDraftLayout(
        currentDraft,
        projectTemplateForCurrentChart(selectedTemplate.layout),
      ),
  );
  const nextAvailableSlot =
    PERSONAL_TEMPLATE_SLOTS.find(slot =>
      templates.every(item => item.slot !== slot),
    ) || null;

  const isSystemDefaultDraft =
    selectedTemplateSlot === 'system-default' &&
    hiddenMetricIds.length === 0 &&
    frozenColumnKey === null &&
    orderedMetricIds.length === metricDescriptors.length &&
    orderedMetricIds.every((id, index) => id === metricDescriptors[index]?.id);

  const currentTemplateTriggerLabel =
    selectedTemplate?.name ||
    (selectedTemplateSlot === 'system-default' ? t('默认模板') : t('自定义布局'));

  const handleSelectSystemDefault = () => {
    applyLayoutToDraft(null, freezeColumns, 'system-default');
    setTemplateMenuOpen(false);
  };

  const handleSelectTemplate = (template: PersonalChartTemplate) => {
    applyLayoutToDraft(template.layout, freezeColumns, template.slot);
    setTemplateMenuOpen(false);
  };

  const handleResetDraft = () => {
    applyLayoutToDraft(null, freezeColumns, 'system-default');
  };

  const handleOpenSaveAsNew = () => {
    setSaveAsNewOpen(true);
    setNewTemplateName(
      nextAvailableSlot ? t('模板 %(slot)s', { slot: nextAvailableSlot }) : '',
    );
  };

  const handleConfirmSaveAsNew = async () => {
    if (!nextAvailableSlot || !canPersistTemplate) return;
    const name =
      newTemplateName.trim() ||
      t('模板 %(slot)s', { slot: nextAvailableSlot });
    const nextLayout = buildDraftLayout();
    try {
      await onSaveTemplate(nextAvailableSlot, name, nextLayout);
      setSelectedTemplateSlot(nextAvailableSlot);
      setSaveAsNewOpen(false);
      setNewTemplateName('');
    } catch {
      // Owning chart shows server error; preserve local draft.
    }
  };

  const handleUpdateSelectedTemplate = async () => {
    if (!selectedTemplate || !canPersistTemplate) return;
    const nextLayout = buildDraftLayout();
    try {
      await onSaveTemplate(
        selectedTemplate.slot,
        selectedTemplate.name,
        nextLayout,
      );
    } catch {
      // Owning chart shows server error; preserve local draft.
    }
  };

  const handleConfirmRename = async (template: PersonalChartTemplate) => {
    const trimmed = renamingName.trim();
    if (!trimmed || !canPersistTemplate) return;
    try {
      await onSaveTemplate(template.slot, trimmed, template.layout);
      setRenamingSlot(null);
      setRenamingName('');
    } catch {
      // Preserve editing state on failure.
    }
  };

  const handleSetDefault = async (template: PersonalChartTemplate) => {
    try {
      await onSetDefault(template.slot);
    } catch {
      // Owning chart displays server error.
    }
  };

  const handleDelete = async (template: PersonalChartTemplate) => {
    try {
      await onDeleteTemplate(template.slot);
      if (selectedTemplateSlot === template.slot) {
        setSelectedTemplateSlot(null);
      }
      if (renamingSlot === template.slot) {
        setRenamingSlot(null);
      }
    } catch {
      // Owning chart displays server error.
    }
  };

  const handleApplyAndClose = async () => {
    const nextLayout = buildDraftLayout();
    try {
      if (isSystemDefaultDraft) {
        await onApply(null, null);
      } else if (selectedTemplate && isDraftMatchingSelectedTemplate) {
        await onApply(selectedTemplate.layout, selectedTemplate.slot);
      } else {
        await onApply(nextLayout, null);
      }
      onHide();
    } catch {
      // Owning chart reports the error; keep dialog and draft intact.
    }
  };

  const handleApplyLegacy = async (template: PersonalChartTemplate) => {
    try {
      await onApply(template.layout, null);
      setTemplateMenuOpen(false);
      onHide();
    } catch {
      // Owning chart reports error.
    }
  };

  const handleMigrateLegacy = async (template: PersonalChartTemplate) => {
    if (!nextAvailableSlot || !canPersistTemplate) return;
    try {
      await onSaveTemplate(nextAvailableSlot, template.name, template.layout);
      applyLayoutToDraft(template.layout, freezeColumns, nextAvailableSlot);
      setTemplateMenuOpen(false);
    } catch {
      // Owning chart reports error.
    }
  };

  return (
    <StyledModal
      show={show}
      title={t('自定义列设置')}
      onHide={onHide}
      width="min(960px, 92vw)"
      responsive
      footer={
        <FooterContainer>
          <FooterGroup>
            {!dashboardSharedLayout && (
              <Button onClick={handleResetDraft} disabled={isSaving}>
                {t('恢复默认')}
              </Button>
            )}
            {selectedTemplate && !isDraftMatchingSelectedTemplate && (
              <Button
                onClick={handleUpdateSelectedTemplate}
                disabled={isSaving || !canPersistTemplate}
              >
                {t('更新当前模板')}
              </Button>
            )}
            <Button
              onClick={handleOpenSaveAsNew}
              disabled={isSaving || !canPersistTemplate}
            >
              {t('保存为新模板')}
            </Button>
          </FooterGroup>
          <FooterGroup>
            <Button onClick={onHide} disabled={isSaving}>
              {t('取消')}
            </Button>
            <Button
              buttonStyle="primary"
              onClick={handleApplyAndClose}
              loading={isSaving}
            >
              {t('保存并应用')}
            </Button>
          </FooterGroup>
        </FooterContainer>
      }
    >
      <SplitContainer>
        <LeftPane>
          <LeftToolbar>
            <TemplateDropdownWrapper ref={dropdownRef}>
              <TemplateTriggerButton
                type="button"
                aria-label={t('选择模板')}
                aria-expanded={templateMenuOpen}
                onClick={() => setTemplateMenuOpen(open => !open)}
              >
                <span title={currentTemplateTriggerLabel}>
                  {currentTemplateTriggerLabel}
                </span>
                <Icons.DownOutlined style={{ fontSize: 11 }} />
              </TemplateTriggerButton>

              {templateMenuOpen && (
                <TemplateMenuPanel role="menu">
                  <TemplateMenuItem
                    role="menuitem"
                    active={selectedTemplateSlot === 'system-default'}
                    onClick={handleSelectSystemDefault}
                  >
                    <TemplateMenuLabel>{t('默认模板')}</TemplateMenuLabel>
                  </TemplateMenuItem>

                  {templates.length > 0 && <TemplateMenuDivider />}
                  {templates.length > 0 && (
                    <TemplateMenuSectionTitle>
                      {t('个人模板（%(count)s/%(max)s）', {
                        count: templates.length,
                        max: MAX_PERSONAL_TEMPLATE_SLOTS,
                      })}
                    </TemplateMenuSectionTitle>
                  )}

                  {templates.map(template => {
                    const isRenaming = renamingSlot === template.slot;
                    return (
                      <TemplateMenuItem
                        key={template.slot}
                        role="menuitem"
                        active={selectedTemplateSlot === template.slot}
                        onClick={() => {
                          if (!isRenaming) {
                            handleSelectTemplate(template);
                          }
                        }}
                      >
                        {isRenaming ? (
                          <>
                            <Input
                              size="small"
                              aria-label={t('重命名模板')}
                              maxLength={40}
                              value={renamingName}
                              onClick={event => event.stopPropagation()}
                              onChange={event =>
                                setRenamingName(event.target.value)
                              }
                              onPressEnter={() => handleConfirmRename(template)}
                            />
                            <TemplateActionLink
                              type="button"
                              onClick={event => {
                                event.stopPropagation();
                                handleConfirmRename(template);
                              }}
                              disabled={isSaving || !renamingName.trim()}
                            >
                              {t('保存')}
                            </TemplateActionLink>
                            <TemplateActionLink
                              type="button"
                              onClick={event => {
                                event.stopPropagation();
                                setRenamingSlot(null);
                              }}
                            >
                              {t('取消')}
                            </TemplateActionLink>
                          </>
                        ) : (
                          <>
                            <TemplateMenuLabel title={template.name}>
                              <span>{template.name}</span>
                              {template.is_default && (
                                <TemplateDefaultBadge>
                                  {t('默认')}
                                </TemplateDefaultBadge>
                              )}
                            </TemplateMenuLabel>
                            <TemplateActionLink
                              type="button"
                              disabled={isSaving || template.is_default}
                              onClick={event => {
                                event.stopPropagation();
                                handleSetDefault(template);
                              }}
                            >
                              {template.is_default ? t('已默认') : t('设为默认')}
                            </TemplateActionLink>
                            <TemplateActionLink
                              type="button"
                              disabled={isSaving || !canPersistTemplate}
                              onClick={event => {
                                event.stopPropagation();
                                setRenamingSlot(template.slot);
                                setRenamingName(template.name);
                              }}
                            >
                              {t('重命名')}
                            </TemplateActionLink>
                            <TemplateActionLink
                              type="button"
                              danger
                              disabled={isSaving}
                              onClick={event => {
                                event.stopPropagation();
                                handleDelete(template);
                              }}
                            >
                              {t('删除')}
                            </TemplateActionLink>
                          </>
                        )}
                      </TemplateMenuItem>
                    );
                  })}

                  {legacyTemplates.length > 0 && (
                    <>
                      <TemplateMenuDivider />
                      <TemplateMenuSectionTitle>
                        {t('旧图表模板（保留）')}
                      </TemplateMenuSectionTitle>
                      {legacyTemplates.map(template => (
                        <TemplateMenuItem
                          key={`legacy-${template.slot}`}
                          onClick={() => {
                            applyLayoutToDraft(
                              template.layout,
                              freezeColumns,
                              null,
                            );
                            setTemplateMenuOpen(false);
                          }}
                        >
                          <TemplateMenuLabel title={template.name}>
                            {template.name}
                          </TemplateMenuLabel>
                          {nextAvailableSlot && canPersistTemplate && (
                            <TemplateActionLink
                              type="button"
                              disabled={isSaving}
                              onClick={event => {
                                event.stopPropagation();
                                handleMigrateLegacy(template);
                              }}
                            >
                              {t('迁移到新模板')}
                            </TemplateActionLink>
                          )}
                          <TemplateActionLink
                            type="button"
                            disabled={isSaving}
                            onClick={event => {
                              event.stopPropagation();
                              handleApplyLegacy(template);
                            }}
                          >
                            {t('使用旧模板')}
                          </TemplateActionLink>
                        </TemplateMenuItem>
                      ))}
                    </>
                  )}
                </TemplateMenuPanel>
              )}
            </TemplateDropdownWrapper>

            <ToolbarDivider />

            <SearchBox>
              <Input
                aria-label={t('搜索字段')}
                placeholder={t('搜索字段')}
                allowClear
                suffix={<Icons.SearchOutlined />}
                value={search}
                onChange={event => setSearch(event.target.value)}
              />
            </SearchBox>

            <FreezeControl>
              <span>{t('冻结列')}</span>
              <select
                aria-label={t('冻结到哪一列')}
                value={
                  frozenColumnKey === undefined
                    ? '__legacy__'
                    : frozenColumnKey || ''
                }
                disabled={isSaving}
                onChange={event => setFrozenColumnKey(event.target.value || null)}
              >
                <option value="">{t('不冻结')}</option>
                {frozenColumnKey === undefined && (
                  <option value="__legacy__" disabled>
                    {t('保留原冻结设置（请选择列名以更新）')}
                  </option>
                )}
                {availableFreezeColumns.map(column => (
                  <option key={column.key} value={column.key}>
                    {column.label}
                  </option>
                ))}
                {frozenColumnKey &&
                  !availableFreezeColumns.some(
                    column => column.key === frozenColumnKey,
                  ) && (
                    <option value={frozenColumnKey}>
                      {t('原冻结边界列当前不存在（不冻结）')}
                    </option>
                  )}
              </select>
            </FreezeControl>
          </LeftToolbar>

          <LeftScrollArea>
            {!canPersistTemplate && (
              <NoticeBanner>
                {t(
                  '当前指标存在重复或缺少稳定标识，仍可查看和调整，但不能保存为个人模板。',
                )}
              </NoticeBanner>
            )}

            <GlobalActionsRow>
              <InlineActionLink
                type="button"
                disabled={matchingMetricIds.length === 0}
                onClick={() =>
                  setIdsVisibility(matchingMetricIds, !allMatchingSelected)
                }
              >
                {searchLower
                  ? allMatchingSelected
                    ? t('取消全选匹配项')
                    : t('全选匹配项')
                  : allMatchingSelected
                    ? t('取消全选所有')
                    : t('全选所有')}
              </InlineActionLink>
              {searchLower && (
                <SubtleTag>
                  {t('匹配 %(count)s 项', { count: matchingMetricIds.length })}
                </SubtleTag>
              )}
            </GlobalActionsRow>

            {matchingLockedDimensions.length > 0 && (
              <GroupSectionBlock>
                <GroupSectionHeader>
                  <span>{t('基础信息')}</span>
                  <SubtleTag>{t('行维度固定显示')}</SubtleTag>
                </GroupSectionHeader>
                <CheckboxGrid>
                  {matchingLockedDimensions.map(dimLabel => (
                    <GridCheckboxLabel
                      key={dimLabel}
                      disabled
                      title={dimLabel}
                    >
                      <Checkbox checked disabled />
                      <span>{dimLabel}</span>
                    </GridCheckboxLabel>
                  ))}
                </CheckboxGrid>
              </GroupSectionBlock>
            )}

            {leftPaneSections.length === 0 ? (
              <EmptyHint>{t('未找到匹配的字段')}</EmptyHint>
            ) : (
              leftPaneSections.map(section => {
                const sectionIds = section.items.map(item => item.id);
                const allSectionChecked = sectionIds.every(
                  id => !hiddenSet.has(id),
                );
                return (
                  <GroupSectionBlock key={section.key}>
                    {resolvedGroups.isGrouped && (
                      <GroupSectionHeader>
                        <span>{section.label}</span>
                        <InlineActionLink
                          type="button"
                          onClick={() =>
                            setIdsVisibility(sectionIds, !allSectionChecked)
                          }
                        >
                          {allSectionChecked ? t('取消全选') : t('全选')}
                        </InlineActionLink>
                      </GroupSectionHeader>
                    )}
                    <CheckboxGrid>
                      {section.items.map(metric => {
                        const checked = !hiddenSet.has(metric.id);
                        const disableToggle =
                          checked && visibleMetricCount <= 1;
                        return (
                          <GridCheckboxLabel
                            key={metric.id}
                            disabled={disableToggle}
                            title={metric.label}
                          >
                            <Checkbox
                              checked={checked}
                              disabled={disableToggle}
                              onChange={() => handleToggleMetric(metric.id)}
                            />
                            <span>{metric.label}</span>
                          </GridCheckboxLabel>
                        );
                      })}
                    </CheckboxGrid>
                  </GroupSectionBlock>
                );
              })
            )}
          </LeftScrollArea>
        </LeftPane>

        <RightPane>
          <RightHeader>
            <div>
              {t('已选项')}
              <span className="count">
                ({visibleMetricCount}/{metricDescriptors.length})
              </span>
            </div>
          </RightHeader>
          <RightScrollArea>
            <DndContext
              sensors={sensors}
              collisionDetection={collisionDetection}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={() => setActiveDragItem(null)}
            >
              {resolvedGroups.isGrouped ? (
                <SortableContext
                  items={rightPaneSections.map(section =>
                    toGroupDragId(section.key),
                  )}
                  strategy={verticalListSortingStrategy}
                >
                  {rightPaneSections.map(section => (
                    <SortableSelectedGroup
                      key={section.key}
                      groupKey={section.key}
                      label={section.label}
                      visibleMetrics={section.visibleMetrics}
                      collapsed={Boolean(collapsedGroups[section.key])}
                      disableRemove={visibleMetricCount <= 1}
                      onToggleCollapse={key =>
                        setCollapsedGroups(prev => ({
                          ...prev,
                          [key]: !prev[key],
                        }))
                      }
                      onRemoveMetric={handleToggleMetric}
                    />
                  ))}
                </SortableContext>
              ) : (
                <SortableContext
                  items={rightPaneSections.flatMap(section =>
                    section.visibleMetrics.map(item => toMetricDragId(item.id)),
                  )}
                  strategy={verticalListSortingStrategy}
                >
                  {rightPaneSections.flatMap(section =>
                    section.visibleMetrics.map(item => (
                      <SortableSelectedMetricRow
                        key={item.id}
                        id={item.id}
                        groupKey={section.key}
                        label={item.label}
                        disableRemove={visibleMetricCount <= 1}
                        onRemove={handleToggleMetric}
                      />
                    )),
                  )}
                </SortableContext>
              )}

              <DragOverlay>
                {activeDragItem ? (
                  <DragOverlayCard>
                    <GripDots />
                    <SelectedLabel>
                      {activeDragItem.type === 'group'
                        ? `${activeDragItem.label} (${activeDragItem.count ?? 0})`
                        : activeDragItem.label}
                    </SelectedLabel>
                  </DragOverlayCard>
                ) : null}
              </DragOverlay>
            </DndContext>
          </RightScrollArea>
        </RightPane>
      </SplitContainer>

      {saveAsNewOpen && (
        <SaveTemplateBar>
          {nextAvailableSlot ? (
            <>
              <span style={{ whiteSpace: 'nowrap', fontSize: 13 }}>
                {t('新模板名称：')}
              </span>
              <Input
                aria-label={t('新模板名称')}
                placeholder={t('请输入模板名称（最多40字）')}
                maxLength={40}
                value={newTemplateName}
                disabled={isSaving}
                onChange={event => setNewTemplateName(event.target.value)}
                onPressEnter={handleConfirmSaveAsNew}
                style={{ maxWidth: 260 }}
              />
              <Button
                buttonStyle="primary"
                size="small"
                loading={isSaving}
                disabled={!canPersistTemplate}
                onClick={handleConfirmSaveAsNew}
              >
                {t('确认保存')}
              </Button>
              <Button
                size="small"
                disabled={isSaving}
                onClick={() => setSaveAsNewOpen(false)}
              >
                {t('取消')}
              </Button>
            </>
          ) : (
            <>
              <SubtleTag>
                {t(
                  '已达到个人模板上限（%(max)s个），请先在左上角模板菜单中删除不需要的模板。',
                  { max: MAX_PERSONAL_TEMPLATE_SLOTS },
                )}
              </SubtleTag>
              <Button size="small" onClick={() => setSaveAsNewOpen(false)}>
                {t('知道了')}
              </Button>
            </>
          )}
        </SaveTemplateBar>
      )}
    </StyledModal>
  );
}
