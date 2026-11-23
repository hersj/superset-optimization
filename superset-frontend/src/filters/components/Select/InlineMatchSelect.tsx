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
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
  Ref,
} from 'react';
import { createPortal } from 'react-dom';
import { VariableSizeList, type ListChildComponentProps } from 'react-window';
import { styled } from '@apache-superset/core/theme';
import { t } from '@apache-superset/core/translation';
import {
  Button,
  Checkbox,
  RawAntdSelect as Select,
  type RefSelectProps,
} from '@superset-ui/core/components';
import type { SelectFilterMatchMode } from '../../utils';
import type { SelectValue } from './types';

type Option = { value: string | number | null; label: ReactNode };
const MAX_LIST_HEIGHT = 252;
type OptionRows = {
  options: Option[];
  selected: Set<Option['value']>;
  disabled: boolean;
  toggle: (option: Option, checked: boolean) => void;
  measure: (index: number, height: number) => void;
};

function OptionRow({
  index,
  style,
  data,
}: ListChildComponentProps<OptionRows>) {
  const content = useRef<HTMLDivElement>(null);
  const option = data.options[index];
  useEffect(() => {
    const element = content.current;
    if (!element) return undefined;
    const measure = () =>
      data.measure(index, element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [data.measure, index, option]);
  return (
    <div style={style}>
      <div ref={content}>
        <Checkbox
          className="match-option"
          checked={data.selected.has(option.value)}
          disabled={data.disabled}
          onChange={event => data.toggle(option, event.target.checked)}
        >
          {option.label}
        </Checkbox>
      </div>
    </div>
  );
}

type Props = {
  column: string;
  mode: SelectFilterMatchMode;
  allowFuzzyMatch?: boolean;
  matchModeContainer?: HTMLElement | null;
  keyword: string;
  value: SelectValue;
  options: Option[];
  multiple: boolean;
  loading: boolean;
  disabled: boolean;
  inputRef?: Ref<RefSelectProps>;
  onModeChange: (mode: SelectFilterMatchMode) => void;
  onKeywordChange: (value: string, committed: boolean) => void;
  onChange: (value: SelectValue) => void;
  onActiveChange: (open: boolean) => void;
  onClear?: () => void;
};

const Field = styled.div`
  width: 100%;
  min-width: 0;
  position: relative;
  .match-empty-clear {
    position: absolute;
    inset-inline-end: 28px;
    top: 50%;
    transform: translateY(-50%);
    padding: 0;
  }
  .match-selected {
    width: 100%;
  }
  .ant-select-selection-overflow-item:not(
    .ant-select-selection-overflow-item-rest
  ) {
    max-width: calc(100% - 96px);
  }
  .ant-select-selection-item-content {
    max-width: 160px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ant-select-selection-search {
    min-width: 72px;
  }
  .match-selected .ant-select-clear {
    opacity: 1;
  }
`;
const MatchMode = styled(Button)`
  padding-inline: 0;
  color: ${({ theme }) => theme.colorTextSecondary};
  font-weight: normal;
  &[aria-pressed='true'] {
    color: ${({ theme }) => theme.colorPrimary};
    font-weight: ${({ theme }) => theme.fontWeightStrong};
  }
`;
const Options = styled.div`
  max-width: calc(100vw - 48px);
  .match-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px 5px 6px;
    border-bottom: 1px solid ${({ theme }) => theme.colorBorderSecondary};
  }
  .match-count {
    margin-inline-start: auto;
    padding-inline: 6px;
    white-space: nowrap;
    color: ${({ theme }) => theme.colorTextSecondary};
    font-size: ${({ theme }) => theme.fontSizeSM}px;
    font-variant-numeric: tabular-nums;
  }
  .match-options {
    max-height: ${MAX_LIST_HEIGHT}px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-inline: 3px;
    margin-top: 4px;
  }
  .match-options [role='status'] {
    color: ${({ theme }) => theme.colorTextSecondary};
    padding: 8px;
  }
  .match-option {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    min-height: 34px;
    width: 100%;
    margin-inline-start: 0;
    padding: 6px 8px;
    overflow-wrap: anywhere;
    border-radius: ${({ theme }) => theme.borderRadiusSM}px;
  }
  .match-option:not(.ant-checkbox-wrapper-disabled):hover {
    background: ${({ theme }) => theme.colorFillQuaternary};
  }
  .match-option.ant-checkbox-wrapper-checked,
  .match-option.ant-checkbox-wrapper-checked:not(
      .ant-checkbox-wrapper-disabled
    ):hover {
    background: ${({ theme }) => theme.colorPrimaryBg};
  }
  .match-option:has(input:focus-visible) {
    outline: 2px solid ${({ theme }) => theme.colorPrimary};
    outline-offset: -2px;
  }
`;

export default function InlineMatchSelect({
  column,
  mode,
  allowFuzzyMatch = true,
  matchModeContainer,
  keyword,
  value,
  options,
  multiple,
  loading,
  disabled,
  inputRef,
  onModeChange,
  onKeywordChange,
  onChange,
  onActiveChange,
  onClear,
}: Props) {
  const field = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const clearing = useRef(false);
  const [isComposing, setIsComposing] = useState(false);
  const [open, setOpen] = useState(false);
  const [popupWidth, setPopupWidth] = useState(220);
  const [pinnedOnOpen, setPinnedOnOpen] = useState(
    () => new Set<Option['value']>(),
  );
  const selected = value ?? [];
  const selectedSet = useMemo(() => new Set(value ?? []), [value]);
  const displayOptions = useMemo(
    () =>
      options.map(option =>
        option.value === '' ? { ...option, label: t('空字符串') } : option,
      ),
    [options],
  );
  const visible = useMemo(() => {
    const search = keyword.trim().toLocaleLowerCase();
    const matches = displayOptions.filter(option =>
      String(option.label ?? option.value ?? '')
        .toLocaleLowerCase()
        .includes(search),
    );
    if (!pinnedOnOpen.size) return matches;
    return [
      ...matches.filter(option => pinnedOnOpen.has(option.value)),
      ...matches.filter(option => !pinnedOnOpen.has(option.value)),
    ];
  }, [displayOptions, keyword, pinnedOnOpen]);
  const visibleSet = useMemo(
    () => new Set(visible.map(option => option.value)),
    [visible],
  );
  const scrollContainer = useRef<HTMLDivElement>(null);
  const list = useRef<VariableSizeList>(null);
  const heights = useRef(new Map<number, number>());
  const measure = useCallback((index: number, height: number) => {
    if (height > 0 && heights.current.get(index) !== height) {
      heights.current.set(index, height);
      list.current?.resetAfterIndex(index);
    }
  }, []);
  useEffect(() => {
    heights.current.clear();
    list.current?.resetAfterIndex(0);
  }, [visible, popupWidth]);
  useEffect(() => {
    if (!open) return;
    list.current?.scrollTo(0);
    if (scrollContainer.current) scrollContainer.current.scrollTop = 0;
  }, [open, keyword]);
  const busy = loading || isComposing;
  const active = (next: boolean) => {
    setOpen(next);
    if (next) {
      setPinnedOnOpen(selectedSet);
      setPopupWidth(
        Math.max(
          180,
          (field.current?.getBoundingClientRect().width ?? 244) - 24,
        ),
      );
    }
    onActiveChange(next);
  };
  const change = (next: SelectValue) => onChange(next?.length ? next : null);
  const toggle = (option: Option, checked: boolean) => {
    change(
      checked
        ? multiple
          ? [...selected.filter(value => value !== option.value), option.value]
          : [option.value]
        : selected.filter(value => value !== option.value),
    );
    if (!multiple) active(false);
    else field.current?.querySelector('input')?.focus({ preventScroll: true });
  };
  const selectedVisible = visible.filter(option =>
    selectedSet.has(option.value),
  );
  const modeToggle = allowFuzzyMatch ? (
    <MatchMode
      buttonStyle="link"
      buttonSize="xsmall"
      showMarginRight={false}
      aria-label={`${t('匹配方式')}：${column}`}
      aria-pressed={mode === 'contains'}
      disabled={disabled}
      onClick={event => {
        event.stopPropagation();
        onModeChange(mode === 'contains' ? 'exact' : 'contains');
      }}
    >
      {mode === 'contains' ? t('模糊') : t('精确')}
    </MatchMode>
  ) : null;
  return (
    <Field
      ref={field}
      onCompositionStartCapture={() => {
        composing.current = true;
        setIsComposing(true);
      }}
      onCompositionEnd={event => {
        composing.current = false;
        setIsComposing(false);
        if (event.target instanceof HTMLInputElement)
          onKeywordChange(event.target.value, true);
      }}
      onKeyDownCapture={event => {
        if (composing.current && ['Enter', 'Escape'].includes(event.key))
          event.stopPropagation();
      }}
    >
      {matchModeContainer && createPortal(modeToggle, matchModeContainer)}
      <Select
        ref={inputRef}
        className="match-selected"
        aria-label={`${t('搜索选项')}：${column}`}
        mode={multiple ? 'multiple' : undefined}
        value={multiple ? selected : selected[0]}
        options={displayOptions}
        disabled={disabled}
        showSearch
        showAction={['focus']}
        searchValue={open ? keyword : ''}
        autoClearSearchValue={false}
        filterOption={false}
        defaultActiveFirstOption={false}
        onSearch={value => onKeywordChange(value, !composing.current)}
        onInputKeyDown={event => {
          if (event.key === 'Escape' && !composing.current) {
            event.stopPropagation();
            active(false);
          }
        }}
        allowClear={{
          clearIcon: <span aria-label={`${t('清空选择')}：${column}`}>×</span>,
        }}
        maxTagCount="responsive"
        maxTagPlaceholder={omitted => `+${omitted.length} …`}
        placeholder={t('输入或选择')}
        prefix={matchModeContainer ? undefined : modeToggle}
        open={open}
        onOpenChange={active}
        onClear={() => {
          clearing.current = true;
          onClear?.();
          if (!onClear) change(null);
        }}
        onChange={values => {
          if (clearing.current) {
            clearing.current = false;
            return;
          }
          change(
            Array.isArray(values)
              ? values
              : values === undefined
                ? null
                : [values],
          );
        }}
        popupRender={() => (
          <Options
            style={{ width: popupWidth }}
            aria-label={`${t('匹配选项')}：${column}`}
            onMouseDown={event => {
              event.preventDefault();
              event.stopPropagation();
            }}
          >
            {multiple && (
              <div className="match-actions">
                <Button
                  buttonStyle="link"
                  buttonSize="xsmall"
                  showMarginRight={false}
                  aria-label={t('全选当前结果')}
                  disabled={
                    disabled ||
                    busy ||
                    !visible.some(option => !selectedSet.has(option.value))
                  }
                  onClick={() =>
                    change([
                      ...selected,
                      ...visible
                        .filter(option => !selectedSet.has(option.value))
                        .map(option => option.value),
                    ])
                  }
                >
                  {t('全选')}
                </Button>
                <Button
                  buttonStyle="link"
                  buttonSize="xsmall"
                  showMarginRight={false}
                  disabled={disabled || busy || !selectedVisible.length}
                  onClick={() =>
                    change(selected.filter(value => !visibleSet.has(value)))
                  }
                >
                  {t('取消全选')}
                </Button>
                <span className="match-count" aria-live="polite">
                  {selectedVisible.length}/{visible.length}
                </span>
              </div>
            )}
            <div className="match-options" ref={scrollContainer}>
              {busy ? (
                <div role="status">{t('正在加载…')}</div>
              ) : visible.length > 100 ? (
                <VariableSizeList<OptionRows>
                  ref={list}
                  height={MAX_LIST_HEIGHT}
                  width="100%"
                  itemCount={visible.length}
                  itemSize={index => heights.current.get(index) ?? 36}
                  itemData={{
                    options: visible,
                    selected: selectedSet,
                    disabled,
                    toggle,
                    measure,
                  }}
                  itemKey={(index, data) =>
                    JSON.stringify(data.options[index].value)
                  }
                  style={{ overscrollBehavior: 'contain' }}
                  overscanCount={4}
                >
                  {OptionRow}
                </VariableSizeList>
              ) : visible.length ? (
                visible.map(option => (
                  <Checkbox
                    className="match-option"
                    key={JSON.stringify(option.value)}
                    checked={selectedSet.has(option.value)}
                    disabled={disabled}
                    onChange={event => toggle(option, event.target.checked)}
                  >
                    {option.label}
                  </Checkbox>
                ))
              ) : (
                <div role="status">{t('无匹配项')}</div>
              )}
            </div>
          </Options>
        )}
      />
      {!selected.length && keyword && (
        <Button
          className="match-empty-clear"
          buttonStyle="link"
          buttonSize="xsmall"
          showMarginRight={false}
          disabled={disabled}
          aria-label={`${t('清空选择')}：${column}`}
          onClick={() => {
            if (onClear) onClear();
            else {
              onKeywordChange('', true);
              change(null);
            }
          }}
        >
          ×
        </Button>
      )}
    </Field>
  );
}
