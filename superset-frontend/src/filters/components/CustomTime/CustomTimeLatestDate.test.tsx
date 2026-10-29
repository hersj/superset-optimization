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
import { fireEvent, render, screen } from 'spec/helpers/testing-library';
import CustomTimeFilterPlugin from './CustomTimeFilterPlugin';

const props = {
  formData: {
    defaultPreset: 'last_7d',
    defaultGrain: 'day',
    groupby: ['biz_day'],
  },
  filterState: { value: 'last_7d', grain: 'day' },
  ownState: {},
  latestDataDate: '2026-10-20',
  width: 320,
};

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-10-29T10:00:00+08:00'));
});

afterEach(() => jest.useRealTimers());

test('existing presets use the actual latest business date without adding controls', () => {
  const setDataMask = jest.fn();
  render(<CustomTimeFilterPlugin {...props} setDataMask={setDataMask} />);
  expect(setDataMask).toHaveBeenLastCalledWith(
    expect.objectContaining({
      extraFormData: expect.objectContaining({
        time_range: '2026-10-14 : 2026-10-21',
      }),
      ownState: expect.objectContaining({ profitDataEndDate: '2026-10-20' }),
    }),
  );
  expect(screen.queryByText('自动更新')).not.toBeInTheDocument();
  expect(screen.queryByText('最新一天')).not.toBeInTheDocument();
});

test('waiting for the first table date applies the preset once', () => {
  const setDataMask = jest.fn();
  const { rerender } = render(
    <CustomTimeFilterPlugin
      {...props}
      latestDataDate={null}
      setDataMask={setDataMask}
    />,
  );
  expect(setDataMask).not.toHaveBeenCalled();
  rerender(<CustomTimeFilterPlugin {...props} setDataMask={setDataMask} />);
  expect(setDataMask).toHaveBeenCalledTimes(1);
});

test('a refreshed latest date advances a preset once and retains a manual comparison', () => {
  const setDataMask = jest.fn();
  const comparisonProps = {
    ...props,
    formData: { ...props.formData, enableCustomComparison: true },
    filterState: {
      ...props.filterState,
      customComparisonMode: 'custom',
      comparisonStartDate: '2026-09-01',
      comparisonEndDate: '2026-09-04',
      comparisonEndMode: 'manual',
    },
  };
  const { rerender } = render(
    <CustomTimeFilterPlugin {...comparisonProps} setDataMask={setDataMask} />,
  );
  setDataMask.mockClear();
  rerender(
    <CustomTimeFilterPlugin
      {...comparisonProps}
      latestDataDate="2026-10-21"
      setDataMask={setDataMask}
    />,
  );
  expect(setDataMask).toHaveBeenLastCalledWith(
    expect.objectContaining({
      extraFormData: expect.objectContaining({
        time_range: '2026-10-15 : 2026-10-22',
        custom_form_data: {
          custom_period_comparison: expect.objectContaining({
            comparisonTimeRange: '2026-09-01 : 2026-09-05',
          }),
        },
      }),
      ownState: expect.objectContaining({ comparisonEndMode: 'manual' }),
    }),
  );
  setDataMask.mockClear();
  rerender(
    <CustomTimeFilterPlugin
      {...comparisonProps}
      latestDataDate="2026-10-21"
      setDataMask={setDataMask}
    />,
  );
  expect(setDataMask).not.toHaveBeenCalled();
});

test('table refresh does not replace a saved absolute range', () => {
  const setDataMask = jest.fn();
  const fixedProps = {
    ...props,
    filterState: { value: '2026-08-01 : 2026-09-01', grain: 'month' },
    ownState: { activePreset: null, lastRange: '2026-08-01 : 2026-09-01' },
  };
  const { rerender } = render(
    <CustomTimeFilterPlugin {...fixedProps} setDataMask={setDataMask} />,
  );
  setDataMask.mockClear();
  rerender(
    <CustomTimeFilterPlugin
      {...fixedProps}
      latestDataDate="2026-10-21"
      setDataMask={setDataMask}
    />,
  );
  expect(setDataMask).not.toHaveBeenCalled();
});

test('refresh keeps a browsed calendar month when the table advances to another month', () => {
  const setDataMask = jest.fn();
  const { rerender } = render(
    <CustomTimeFilterPlugin
      {...props}
      latestDataDate="2026-09-20"
      setDataMask={setDataMask}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /展开/ }));
  fireEvent.click(screen.getByRole('button', { name: '上个月' }));
  expect(screen.getByRole('combobox', { name: '快速跳转月份' })).toHaveValue(
    '2026-08-01',
  );
  rerender(
    <CustomTimeFilterPlugin
      {...props}
      latestDataDate="2026-10-20"
      setDataMask={setDataMask}
    />,
  );
  expect(screen.getByRole('combobox', { name: '快速跳转月份' })).toHaveValue(
    '2026-08-01',
  );
  expect(screen.getByRole('option', { name: '2026-10' })).toBeInTheDocument();
});

test('an unbound legacy calendar keeps its existing clock-based navigation', () => {
  const setDataMask = jest.fn();
  const { rerender } = render(
    <CustomTimeFilterPlugin
      {...props}
      latestDataDate={undefined}
      setDataMask={setDataMask}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /展开/ }));
  jest.setSystemTime(new Date('2026-11-03T10:00:00+08:00'));
  rerender(
    <CustomTimeFilterPlugin
      {...props}
      latestDataDate={undefined}
      width={321}
      setDataMask={setDataMask}
    />,
  );
  expect(screen.getByRole('combobox', { name: '快速跳转月份' })).toHaveValue(
    '2026-11-01',
  );
});

test('an empty latest-date result does not replace the saved range with clock dates', () => {
  const setDataMask = jest.fn();
  render(
    <CustomTimeFilterPlugin
      {...props}
      latestDataDate={null}
      ownState={{
        activePreset: 'last_7d',
        lastRange: '2026-10-14 : 2026-10-21',
        profitDataEndDate: '2026-10-20',
      }}
      setDataMask={setDataMask}
    />,
  );
  expect(setDataMask).not.toHaveBeenCalled();
});
