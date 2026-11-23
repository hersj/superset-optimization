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
import { useMemo, useState } from 'react';
import { uniqueId } from 'lodash';
import { t } from '@apache-superset/core/translation';
import { styled } from '@apache-superset/core/theme';
import {
  getPersonalSortMetricId,
  getPersonalSortOptions,
  type PersonalChartSort,
  type QueryFormData,
  type QueryFormMetric,
  type DataRecord,
} from '@superset-ui/core';
import {
  Button,
  Icons,
  Input,
  Popover,
  Radio,
  Select,
  Tooltip,
} from '@superset-ui/core/components';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

const Panel = styled.div`
  display: grid;
  width: 336px;
  max-width: calc(100vw - 40px);
  gap: 10px;
  padding: 2px 4px 4px;

  .sort-heading,
  .sort-tools {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .sort-heading {
    justify-content: space-between;
    min-height: 30px;
  }
  .sort-heading strong {
    color: ${({ theme }) => theme.colorText};
    font-size: ${({ theme }) => theme.fontSizeLG}px;
    font-weight: ${({ theme }) => theme.fontWeightStrong};
  }
  .sort-modes {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    text-align: center;
    border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  }
  .sort-modes .ant-radio-button-wrapper {
    height: auto;
    min-height: 34px;
    padding: 5px 2px;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    background: transparent;
    line-height: 22px;
  }
  .sort-modes .ant-radio-button-wrapper::before,
  .sort-direction .ant-radio-button-wrapper::before {
    display: none;
  }
  .sort-modes
    .ant-radio-button-wrapper-checked:not(.ant-radio-button-wrapper-disabled) {
    border-bottom-color: ${({ theme }) => theme.colorPrimary};
    color: ${({ theme }) => theme.colorPrimaryTextActive};
    font-weight: ${({ theme }) => theme.fontWeightStrong};
  }
  .sort-tools {
    flex-wrap: wrap;
  }
  .sort-field {
    flex: 1 1 125px;
    min-width: 0;
  }
  .sort-field input::placeholder {
    color: ${({ theme }) => theme.colorTextSecondary};
  }
  .sort-direction {
    display: flex;
    flex: none;
    padding: 2px;
    border-radius: ${({ theme }) => theme.borderRadius}px;
    background: ${({ theme }) => theme.colorFillQuaternary};
  }
  .sort-direction .ant-radio-button-wrapper {
    height: auto;
    padding: 4px 7px;
    border: 0;
    border-radius: ${({ theme }) => theme.borderRadiusSM}px;
    background: transparent;
    line-height: 22px;
  }
  .sort-direction .ant-radio-button-wrapper-checked {
    background: ${({ theme }) => theme.colorBgElevated};
    color: ${({ theme }) => theme.colorPrimaryTextActive};
    font-weight: ${({ theme }) => theme.fontWeightStrong};
  }
  .sort-metric-list {
    display: grid;
    max-height: min(260px, 38vh);
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .sort-metric-list .ant-radio-group {
    display: grid;
  }
  .sort-metric-list .ant-radio-wrapper {
    position: relative;
    display: flex;
    align-items: center;
    margin-inline-end: 0;
    min-height: 34px;
    padding: 5px 8px;
    border-radius: ${({ theme }) => theme.borderRadiusSM}px;
    overflow-wrap: anywhere;
  }
  .sort-metric-list .ant-radio {
    position: absolute;
    opacity: 0;
  }
  .sort-metric-list .ant-radio-label {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0;
  }
  .sort-check {
    visibility: hidden;
    flex: none;
    color: ${({ theme }) => theme.colorPrimary};
  }
  .sort-metric-list .ant-radio-wrapper:hover {
    background: ${({ theme }) => theme.colorFillQuaternary};
  }
  .sort-metric-list .ant-radio-wrapper-checked,
  .sort-metric-list .ant-radio-wrapper-checked:hover {
    background: ${({ theme }) => theme.colorPrimaryBg};
    font-weight: ${({ theme }) => theme.fontWeightStrong};
  }
  .sort-metric-list .ant-radio-wrapper-checked .sort-check {
    visibility: visible;
  }
  .sort-metric-list .ant-radio-wrapper:has(input:focus-visible) {
    outline: 2px solid ${({ theme }) => theme.colorPrimary};
    outline-offset: -2px;
  }
  .sort-empty,
  .sort-status {
    color: ${({ theme }) => theme.colorTextSecondary};
    padding-inline: 8px;
    font-size: ${({ theme }) => theme.fontSizeSM}px;
  }
  .sort-empty {
    padding-block: 12px;
  }
`;
const Row = styled.div`
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 6px 0;
`;
const List = styled.div`
  max-height: 260px;
  overflow-y: auto;
`;
const Name = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

export function getSortCategoryValues(
  data: DataRecord[],
  field: string,
): string[] {
  return [
    ...new Set(
      data.flatMap(row => {
        const value = row[field];
        return value === null ||
          value === undefined ||
          typeof value === 'object'
          ? []
          : [String(value)];
      }),
    ),
  ];
}

function SortableCategory({
  value,
  index,
  count,
  move,
}: {
  value: string;
  index: number;
  count: number;
  move: (from: number, to: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: value });
  return (
    <Row
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <Button
        buttonStyle="link"
        buttonSize="small"
        aria-label={t('拖动 %s', value)}
        {...attributes}
        {...listeners}
      >
        <Icons.MenuOutlined />
      </Button>
      <Tooltip title={value}>
        <Name>{value}</Name>
      </Tooltip>
      <Button
        buttonSize="small"
        disabled={index === 0}
        aria-label={t('上移 %s', value)}
        onClick={() => move(index, index - 1)}
      >
        ↑
      </Button>
      <Button
        buttonSize="small"
        disabled={index === count - 1}
        aria-label={t('下移 %s', value)}
        onClick={() => move(index, index + 1)}
      >
        ↓
      </Button>
    </Row>
  );
}

export default function ChartSortControl({
  value,
  formData,
  pivotSortMetrics,
  data = [],
  disabled,
  saving,
  error,
  onChange,
}: {
  value?: PersonalChartSort | null;
  formData: QueryFormData;
  pivotSortMetrics?: QueryFormMetric[];
  data?: DataRecord[];
  disabled?: boolean;
  saving?: boolean;
  error?: boolean;
  onChange: (sort: PersonalChartSort | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [metricSearch, setMetricSearch] = useState('');
  const [radioName] = useState(() => uniqueId('chart-sort-'));
  const options = useMemo(() => getPersonalSortOptions(formData), [formData]);
  const nameFields = options.filter(option => option.kind === 'name');
  const metricFields = useMemo(() => {
    const metrics = options.filter(option => option.kind === 'metric');
    if (!pivotSortMetrics) return metrics;
    const byId = new Map(metrics.map(metric => [metric.value, metric]));
    return [...new Set(pivotSortMetrics.map(getPersonalSortMetricId))].flatMap(
      id => byId.get(id) ?? [],
    );
  }, [options, pivotSortMetrics]);
  const mode = value?.mode ?? (metricFields.length ? 'metric' : 'name');
  const fields = mode === 'metric' ? metricFields : nameFields;
  const inlineMetricPicker = mode === 'metric' && Boolean(pivotSortMetrics);
  const metricKeyword = metricSearch.trim().toLocaleLowerCase();
  const matchingMetrics = inlineMetricPicker
    ? metricFields.filter(option =>
        option.label.toLocaleLowerCase().includes(metricKeyword),
      )
    : [];
  const selected = options.find(
    option =>
      option.value === value?.field &&
      option.kind === (mode === 'metric' ? 'metric' : 'name'),
  );
  const field = value?.field ?? fields[0]?.value ?? '';
  const direction = value?.direction ?? 'desc';
  const candidates = useMemo(
    () => getSortCategoryValues(data, field),
    [data, field],
  );
  const customOrder = value?.customOrder ?? [];
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  if (!options.length) return null;
  const label = value
    ? mode === 'custom'
      ? t('自定义')
      : (selected?.label ?? t('默认'))
    : t('默认');
  const change = (patch: Partial<PersonalChartSort>) =>
    onChange({ mode, field, direction, ...value, ...patch });
  const changeMode = (nextMode: PersonalChartSort['mode']) => {
    const first = (nextMode === 'metric' ? metricFields : nameFields)[0];
    if (!first) return;
    const nextField =
      fields.some(option => option.value === field) &&
      (nextMode === 'metric') === (mode === 'metric')
        ? field
        : first.value;
    onChange({
      mode: nextMode,
      field: nextField,
      direction,
      ...(nextMode === 'custom'
        ? { customOrder: getSortCategoryValues(data, nextField).slice(0, 100) }
        : {}),
    });
    setSearch('');
    setMetricSearch('');
  };
  const move = (from: number, to: number) =>
    change({ customOrder: arrayMove(customOrder, from, to) });
  const dragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id)
      move(
        customOrder.indexOf(String(active.id)),
        customOrder.indexOf(String(over.id)),
      );
  };
  const changeField = (next: string) =>
    change({
      field: next,
      customOrder:
        mode === 'custom'
          ? getSortCategoryValues(data, next).slice(0, 100)
          : undefined,
      columnValues: undefined,
    });
  const content = (
    <Panel aria-label={t('个人排序面板')}>
      <div className="sort-heading">
        <strong>{t('排序')}</strong>
        <Button
          buttonStyle="link"
          buttonSize="xsmall"
          showMarginRight={false}
          disabled={!value}
          onClick={() => onChange(null)}
        >
          {t('恢复默认')}
        </Button>
      </div>
      <Radio.Group
        className="sort-modes"
        aria-label={t('排序方式')}
        name={`${radioName}-mode`}
        size="small"
        value={mode}
        onChange={e => changeMode(e.target.value)}
        optionType="button"
        options={[
          {
            label: t('按指标'),
            value: 'metric',
            disabled: !metricFields.length,
          },
          { label: t('按名称'), value: 'name', disabled: !nameFields.length },
          { label: t('自定义'), value: 'custom', disabled: !nameFields.length },
        ]}
      />
      <div className="sort-tools">
        {inlineMetricPicker ? (
          <Input
            className="sort-field"
            aria-label={t('搜索指标')}
            placeholder={t('搜索指标')}
            prefix={<Icons.SearchOutlined />}
            allowClear
            value={metricSearch}
            onChange={event => setMetricSearch(event.target.value)}
          />
        ) : (
          <Select
            className="sort-field"
            aria-label={t('排序字段')}
            value={field || undefined}
            onChange={changeField}
            options={fields.map(option => ({
              value: option.value,
              label: option.label + (option.query ? ` (${option.query})` : ''),
            }))}
          />
        )}
        {mode !== 'custom' && (
          <Radio.Group
            className="sort-direction"
            aria-label={t('排序方向')}
            name={`${radioName}-direction`}
            size="small"
            value={direction}
            onChange={e => change({ direction: e.target.value })}
            optionType="button"
            options={[
              { label: t('升序'), value: 'asc' },
              { label: t('降序'), value: 'desc' },
            ]}
          />
        )}
      </div>
      {inlineMetricPicker &&
        (matchingMetrics.length ? (
          <div
            className="sort-metric-list"
            role="radiogroup"
            aria-label={t('排序指标')}
          >
            <Radio.Group
              name={`${radioName}-metric`}
              value={value?.field}
              onChange={event => changeField(event.target.value)}
            >
              {matchingMetrics.map(option => (
                <Radio key={option.value} value={option.value}>
                  <span>{option.label}</span>
                  <Icons.CheckOutlined className="sort-check" aria-hidden />
                </Radio>
              ))}
            </Radio.Group>
          </div>
        ) : (
          <div className="sort-empty" role="status">
            {t('无匹配项')}
          </div>
        ))}
      {mode === 'custom' && (
        <>
          <Select
            mode="multiple"
            maxTagCount={1}
            aria-label={t('选择置顶项')}
            placeholder={t('选择置顶项')}
            style={{ width: '100%' }}
            value={customOrder}
            options={[...new Set([...customOrder, ...candidates])].map(
              name => ({ value: name, label: name }),
            )}
            onChange={order => change({ customOrder: order })}
          />
          <Input
            aria-label={t('搜索自定义顺序')}
            placeholder={t('搜索自定义顺序')}
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ marginTop: 8 }}
          />
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={dragEnd}
          >
            <SortableContext
              items={customOrder}
              strategy={verticalListSortingStrategy}
            >
              <List>
                {customOrder.map(
                  (name, index) =>
                    name
                      .toLocaleLowerCase()
                      .includes(search.toLocaleLowerCase()) && (
                      <SortableCategory
                        key={name}
                        value={name}
                        index={index}
                        count={customOrder.length}
                        move={move}
                      />
                    ),
                )}
              </List>
            </SortableContext>
          </DndContext>
        </>
      )}
      {value?.columnValues?.length ? (
        <Row>{value.columnValues.join(' / ')}</Row>
      ) : null}
      {(error || saving) && (
        <div className="sort-status" role="status">
          {error ? t('尚未保存，请重试') : t('正在保存')}
        </div>
      )}
    </Panel>
  );
  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      arrow={false}
      open={open}
      onOpenChange={next => {
        setOpen(next);
        if (!next) setMetricSearch('');
      }}
      content={content}
    >
      <Button
        buttonSize="small"
        buttonStyle={value || open ? 'secondary' : 'tertiary'}
        disabled={disabled}
        aria-expanded={open}
        aria-label={t('排序：%s', label)}
        style={{ marginRight: 4 }}
      >
        <Icons.SortAscendingOutlined />
        {t('排序：%s', label)}
        {value &&
          mode !== 'custom' &&
          (direction === 'asc' ? (
            <Icons.UpOutlined iconSize="xs" aria-hidden />
          ) : (
            <Icons.DownOutlined iconSize="xs" aria-hidden />
          ))}
      </Button>
    </Popover>
  );
}
