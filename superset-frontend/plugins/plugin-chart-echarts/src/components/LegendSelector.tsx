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
import { useRef, useState } from 'react';
import { ensureIsArray, LegendState } from '@superset-ui/core';
import { t } from '@apache-superset/core/translation';
import {
  Button,
  Checkbox,
  Input,
  Popover,
  Tooltip,
} from '@superset-ui/core/components';
import { styled } from '@apache-superset/core/theme';
import type { EChartsCoreOption } from 'echarts/core';
import type { RefObject } from 'react';
import type { EchartsHandler } from '../types';
import { getLegendStateChange, LegendGroupMetadata } from '../utils/series';

const Toolbar = styled.div`
  display: flex;
  justify-content: flex-end;
  align-items: center;
  height: 32px;
`;
const Panel = styled.div`
  width: min(460px, calc(100vw - 48px));
  .legend-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 8px 0;
  }
  .legend-list {
    max-height: 320px;
    overflow-y: auto;
  }
  .legend-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 0;
  }
  .ant-checkbox-wrapper {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    white-space: pre-line;
    align-self: stretch;
    align-items: center;
    padding: 4px 0;
  }
  .legend-footer {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  }
  .legend-summary {
    flex: 1;
    font-size: 12px;
    color: ${({ theme }) => theme.colorTextSecondary};
  }
`;

type Props = {
  options: EChartsCoreOption;
  groups: LegendGroupMetadata;
  onChange: (payload: { selected: LegendState }) => void;
  echartRef: RefObject<EchartsHandler | null>;
  itemLabel?: string;
  fullLabels?: Record<string, string>;
  inline?: boolean;
  confirmOnApply?: boolean;
  onClose?: () => void;
};

export default function LegendSelector({
  options,
  groups,
  onChange,
  echartRef,
  itemLabel = '指标',
  fullLabels,
  inline = false,
  confirmOnApply = true,
  onClose,
}: Props) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<LegendState>({});
  const composing = useRef(false);
  const legend = ensureIsArray(options.legend)[0] as
    | {
        show?: boolean;
        data?: Array<string | { name?: string }>;
        selected?: LegendState;
      }
    | undefined;
  const names = (legend?.data ?? [])
    .map(item => (typeof item === 'string' ? item : item.name))
    .filter((name): name is string => Boolean(name));
  if (!names.length || legend?.show === false) return null;
  const committed = Object.fromEntries(
    names.map(name => [
      name,
      legend?.selected?.[groups.stateKeys[name]] ??
        legend?.selected?.[name] ??
        true,
    ]),
  );
  const selected = Object.fromEntries(
    names.map(name => [
      name,
      draft[groups.stateKeys[name] ?? name] ?? committed[name],
    ]),
  );
  const changed = names.some(name => selected[name] !== committed[name]);
  const changeSelection = (changes: LegendState) => {
    if (confirmOnApply) {
      setDraft(previous => ({
        ...previous,
        ...Object.fromEntries(
          Object.entries(changes).map(([name, value]) => [
            groups.stateKeys[name] ?? name,
            value,
          ]),
        ),
      }));
    } else {
      onChange({ selected: { ...committed, ...changes } });
    }
  };
  const close = () => {
    setDraft({});
    setOpen(false);
    onClose?.();
    echartRef.current
      ?.getEchartInstance()
      ?.dispatchAction({ type: 'downplay' });
  };
  const label = (name: string) => {
    const text = groups.labels[name] ?? name;
    return names.some(
      other => other !== name && (groups.labels[other] ?? other) === text,
    )
      ? `${text}（${groups.offsets?.[name] ?? name}）`
      : text;
  };
  const matches = names.filter(name =>
    `${label(name)} ${fullLabels?.[name] ?? name}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  );
  const highlight = (name: string, active: boolean) => {
    echartRef.current?.getEchartInstance()?.dispatchAction({
      type: active ? 'highlight' : 'downplay',
      batch: (groups.groups[name] ?? [name]).map(seriesName => ({
        seriesName,
      })),
    });
  };
  const panel = (
    <Panel
      aria-label={`${itemLabel}选择面板`}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
        }
      }}
    >
      {inline && (
        <strong>
          {itemLabel}（{Object.values(selected).filter(Boolean).length}/
          {names.length}）
        </strong>
      )}
      <Input
        aria-label={`搜索${itemLabel}`}
        placeholder={`搜索${itemLabel}，回车全选匹配项`}
        allowClear
        value={search}
        onChange={event => setSearch(event.target.value)}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onPressEnter={event => {
          if (
            !composing.current &&
            !event.nativeEvent.isComposing &&
            event.nativeEvent.keyCode !== 229
          ) {
            event.preventDefault();
            changeSelection(
              Object.fromEntries(matches.map(name => [name, true])),
            );
          }
        }}
      />
      <div className="legend-actions">
        <Button
          buttonSize="small"
          disabled={!matches.length}
          onClick={() =>
            changeSelection(
              Object.fromEntries(matches.map(name => [name, true])),
            )
          }
        >
          全选
        </Button>
        <Button
          buttonSize="small"
          disabled={!matches.length}
          onClick={() =>
            changeSelection(
              Object.fromEntries(matches.map(name => [name, !selected[name]])),
            )
          }
        >
          反选
        </Button>
        <Button
          buttonSize="small"
          disabled={!matches.length}
          onClick={() =>
            changeSelection(
              Object.fromEntries(matches.map(name => [name, false])),
            )
          }
        >
          清除
        </Button>
        <span>
          {t(
            '匹配 %s 项 · 本次已选 %s 项 · 累计 %s 项',
            matches.length,
            matches.filter(name => selected[name]).length,
            Object.values(selected).filter(Boolean).length,
          )}
        </span>
      </div>
      <div className="legend-list">
        {matches.length === 0 && <div role="status">没有匹配的{itemLabel}</div>}
        {matches.map(name => (
          <div
            className="legend-row"
            key={name}
            onMouseEnter={() => highlight(name, true)}
            onMouseLeave={() => highlight(name, false)}
          >
            <Checkbox
              aria-label={fullLabels?.[name]}
              checked={selected[name]}
              onChange={event =>
                changeSelection({ [name]: event.target.checked })
              }
            >
              <Tooltip title={fullLabels?.[name]}>
                <span>{label(name)}</span>
              </Tooltip>
            </Checkbox>
            <Button
              buttonSize="small"
              aria-label={`仅看此项：${fullLabels?.[name] ?? label(name)}`}
              onClick={() => {
                const focused = getLegendStateChange(
                  selected,
                  groups,
                  name,
                  'focus',
                );
                onChange({
                  selected: Object.fromEntries(
                    names.map(key => [key, focused[key]]),
                  ),
                });
                close();
              }}
            >
              仅看此项
            </Button>
          </div>
        ))}
      </div>
      {confirmOnApply && (
        <div className="legend-footer">
          <span className="legend-summary" aria-live="polite">
            {t('已选 %s 项', Object.values(selected).filter(Boolean).length)}
            {' · '}
            {changed ? '待确认' : '已确认'}
          </span>
          <Button buttonSize="small" buttonStyle="secondary" onClick={close}>
            取消
          </Button>
          <Button
            buttonSize="small"
            onClick={() => {
              if (changed) onChange({ selected });
              close();
            }}
          >
            确认
          </Button>
        </div>
      )}
    </Panel>
  );
  if (inline) return panel;
  return (
    <Toolbar>
      <Popover
        trigger="click"
        placement="bottomRight"
        align={{ overflow: { adjustX: true, adjustY: true, shiftY: true } }}
        open={open}
        onOpenChange={open => {
          setOpen(open);
          setDraft({});
          setSearch('');
          if (!open)
            echartRef.current
              ?.getEchartInstance()
              ?.dispatchAction({ type: 'downplay' });
        }}
        content={panel}
      >
        <Button buttonSize="small">
          {itemLabel}选择（{Object.values(committed).filter(Boolean).length}/
          {names.length}）
        </Button>
      </Popover>
    </Toolbar>
  );
}
