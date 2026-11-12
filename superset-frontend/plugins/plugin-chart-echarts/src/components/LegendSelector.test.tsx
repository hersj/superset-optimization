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
import { useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from 'spec/helpers/testing-library';
import type { LegendState } from '@superset-ui/core';
import type { EChartsType } from 'echarts/core';
import LegendSelector from './LegendSelector';
import { buildSkuSelection } from '../utils/skuLabels';
import {
  buildLegendGroupMetadata,
  getLegendStateChange,
  resolveLegendState,
} from '../utils/series';

jest.mock(
  'react-error-boundary',
  () => ({
    ErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
    withErrorBoundary: (component: unknown) => component,
  }),
  { virtual: true },
);
jest.mock('react-js-cron', () => ({ __esModule: true, default: () => null }), {
  virtual: true,
});

const names = Array.from({ length: 160 }, (_, i) => `费用指标${i}`);
const changed = jest.fn();
const dispatchAction = jest.fn();
const echartRef = {
  current: {
    getEchartInstance: () => ({ dispatchAction }) as unknown as EChartsType,
  },
};
function Harness({ count = 160 }: { count?: number }) {
  const selectedNames = names.slice(0, count);
  const selectionGroups = buildLegendGroupMetadata(
    selectedNames.map(name => ({ name, currentLabel: name })),
  );
  const [selected, setSelected] = useState<LegendState>({});
  return (
    <LegendSelector
      options={{
        legend: {
          data: selectedNames,
          selected: resolveLegendState(selected, selectionGroups),
        },
      }}
      groups={selectionGroups}
      echartRef={echartRef}
      onChange={payload => {
        const next = getLegendStateChange(payload.selected, selectionGroups);
        changed(next);
        setSelected(next);
      }}
    />
  );
}
beforeEach(() => {
  jest.useFakeTimers();
  changed.mockClear();
  dispatchAction.mockClear();
});
afterEach(() => {
  act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});
async function openPanel(count = 160) {
  render(<Harness count={count} />);
  fireEvent.click(
    screen.getByRole('button', { name: `指标选择（${count}/${count}）` }),
  );
  return screen.findByLabelText('指标选择面板');
}
test('metric edits remain a draft and confirmation commits every legend page once', async () => {
  const panel = await openPanel();
  fireEvent.change(within(panel).getByRole('textbox'), {
    target: { value: '费用指标159' },
  });
  expect(within(panel).getAllByRole('checkbox')).toHaveLength(1);
  fireEvent.click(within(panel).getByRole('checkbox', { name: '费用指标159' }));
  expect(
    within(panel).getByRole('checkbox', { name: '费用指标159' }),
  ).not.toBeChecked();
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(
    within(panel).getByRole('button', { name: /确\s*认/, exact: true }),
  );
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({
      'current:费用指标159': false,
      'current:费用指标0': true,
    }),
  );
  expect(
    screen.getByRole('button', { name: '指标选择（159/160）' }),
  ).toBeInTheDocument();
});
test('hover only highlights and closing restores emphasis without changing selection', async () => {
  const panel = await openPanel();
  fireEvent.change(within(panel).getByRole('textbox'), {
    target: { value: '费用指标0' },
  });
  const row = within(panel)
    .getByRole('checkbox', { name: '费用指标0' })
    .closest('.legend-row')!;
  fireEvent.mouseEnter(row);
  expect(dispatchAction).toHaveBeenLastCalledWith({
    type: 'highlight',
    batch: [{ seriesName: '费用指标0' }],
  });
  fireEvent.mouseLeave(row);
  expect(dispatchAction).toHaveBeenLastCalledWith({
    type: 'downplay',
    batch: [{ seriesName: '费用指标0' }],
  });
  fireEvent.click(screen.getByRole('button', { name: '指标选择（160/160）' }));
  await waitFor(() =>
    expect(dispatchAction).toHaveBeenLastCalledWith({ type: 'downplay' }),
  );
  expect(changed).not.toHaveBeenCalled();
});
test('duplicate labels remain independently addressable', async () => {
  render(
    <LegendSelector
      options={{
        legend: {
          data: ['Query A:费用', 'Query B:费用'],
          selected: { 'Query A:费用': true, 'Query B:费用': false },
        },
      }}
      groups={{
        groups: {},
        labels: { 'Query A:费用': '费用', 'Query B:费用': '费用' },
        kinds: {},
        parents: {},
        stateKeys: {},
      }}
      onChange={changed}
      echartRef={echartRef}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '指标选择（1/2）' }));
  expect(
    await screen.findByRole('checkbox', { name: '费用（Query A:费用）' }),
  ).toBeChecked();
  expect(
    screen.getByRole('checkbox', { name: '费用（Query B:费用）' }),
  ).not.toBeChecked();
  const panel = screen.getByLabelText('指标选择面板');
  fireEvent.change(within(panel).getByRole('textbox'), {
    target: { value: '费用' },
  });
  fireEvent.click(
    within(panel).getByRole('button', { name: /反\s*选/, exact: true }),
  );
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(
    within(panel).getByRole('button', { name: /确\s*认/, exact: true }),
  );
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenLastCalledWith({
    selected: { 'Query A:费用': false, 'Query B:费用': true },
  });
});

test('SKU panel searches full names and bulk changes only matching results', async () => {
  const sku = buildSkuSelection('kk_sku', [
    'TL-香薰7-1-黑色-很长的规格-同尾码123456789',
    'TL-香薰7-1-白色-很长的规格-同尾码123456789',
    'FL-直杆布-白色',
  ]);
  render(
    <LegendSelector
      itemLabel="SKU"
      confirmOnApply={false}
      fullLabels={sku.values}
      options={{ legend: { data: sku.names, selected: sku.selected } }}
      groups={{
        groups: {},
        labels: sku.labels,
        kinds: {},
        parents: {},
        stateKeys: {},
      }}
      onChange={changed}
      echartRef={echartRef}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'SKU选择（3/3）' }));
  const panel = await screen.findByLabelText('SKU选择面板');
  fireEvent.change(within(panel).getByRole('textbox'), {
    target: { value: '黑色' },
  });
  expect(within(panel).getAllByRole('checkbox')).toHaveLength(1);
  fireEvent.click(
    within(panel).getByRole('button', { name: /清\s*除/, exact: true }),
  );
  const black = sku.names.find(key => sku.values[key].includes('黑色'))!;
  expect(changed).toHaveBeenLastCalledWith({
    selected: { ...sku.selected, [black]: false },
  });
  fireEvent.click(
    within(panel).getByRole('button', { name: /反\s*选/, exact: true }),
  );
  expect(changed).toHaveBeenLastCalledWith({
    selected: { ...sku.selected, [black]: false },
  });
});

test('metric bulk drafts affect every match and preserve unmatched selection until confirmation', async () => {
  const panel = await openPanel();
  const search = within(panel).getByRole('textbox');
  fireEvent.change(search, { target: { value: '费用指标0' } });
  fireEvent.click(
    within(panel).getByRole('button', { name: /清\s*除/, exact: true }),
  );
  fireEvent.change(search, { target: { value: '费用指标15' } });
  expect(within(panel).getAllByRole('checkbox')).toHaveLength(11);
  expect(panel).toHaveTextContent('匹配 11 项 · 本次已选 11 项');
  fireEvent.click(
    within(panel).getByRole('button', { name: /清\s*除/, exact: true }),
  );
  expect(panel).toHaveTextContent('匹配 11 项 · 本次已选 0 项');
  fireEvent.click(
    within(panel).getByRole('button', { name: /全\s*选/, exact: true }),
  );
  expect(panel).toHaveTextContent('匹配 11 项 · 本次已选 11 项');
  fireEvent.click(within(panel).getByRole('checkbox', { name: '费用指标159' }));
  fireEvent.click(
    within(panel).getByRole('button', { name: /反\s*选/, exact: true }),
  );
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(
    within(panel).getByRole('button', { name: /确\s*认/, exact: true }),
  );
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({
      'current:费用指标0': false,
      'current:费用指标1': true,
      'current:费用指标15': false,
      'current:费用指标159': true,
    }),
  );
});

test('empty search results disable bulk actions without changing selection', async () => {
  const panel = await openPanel();
  fireEvent.change(within(panel).getByRole('textbox'), {
    target: { value: '不存在' },
  });
  for (const name of ['全选', '反选', '清除']) {
    const button = within(panel).getByRole('button', {
      name: new RegExp(name.split('').join('\\s*')),
    });
    expect(button).toBeDisabled();
    fireEvent.click(button);
  }
  expect(changed).not.toHaveBeenCalled();
  expect(
    screen.getByRole('button', { name: '指标选择（160/160）' }),
  ).toBeInTheDocument();
});

test('bulk controls are exactly ordered and clearing an empty search confirms a remembered zero selection', async () => {
  const panel = await openPanel(4);
  const actionNames = ['全选', '反选', '清除'];
  expect(
    within(panel)
      .getAllByRole('button')
      .map(button => button.textContent?.replace(/\s/g, ''))
      .filter(name => actionNames.includes(name ?? '')),
  ).toEqual(actionNames);
  fireEvent.click(
    within(panel).getByRole('button', { name: /清\s*除/, exact: true }),
  );
  expect(
    within(panel)
      .getAllByRole('checkbox')
      .every(checkbox => !(checkbox as HTMLInputElement).checked),
  ).toBe(true);
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(
    within(panel).getByRole('button', { name: /确\s*认/, exact: true }),
  );
  expect(changed).toHaveBeenCalledTimes(1);
  expect(
    Object.values(changed.mock.calls[0][0]).every(value => value === false),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '指标选择（0/4）' }));
  const reopened = await screen.findByLabelText('指标选择面板');
  expect(
    within(reopened)
      .getAllByRole('checkbox')
      .every(checkbox => !(checkbox as HTMLInputElement).checked),
  ).toBe(true);
});

test('cancel and closing the popover discard metric drafts without publishing', async () => {
  const panel = await openPanel(4);
  fireEvent.click(
    within(panel).getByRole('button', { name: /清\s*除/, exact: true }),
  );
  fireEvent.click(
    within(panel).getByRole('button', { name: /取\s*消/, exact: true }),
  );
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '指标选择（4/4）' }));
  const reopened = await screen.findByLabelText('指标选择面板');
  expect(
    within(reopened).getByRole('checkbox', { name: '费用指标0' }),
  ).toBeChecked();
  fireEvent.click(
    within(reopened).getByRole('checkbox', { name: '费用指标0' }),
  );
  fireEvent.click(screen.getByRole('button', { name: '指标选择（4/4）' }));
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '指标选择（4/4）' }));
  const afterClose = await screen.findByLabelText('指标选择面板');
  expect(
    within(afterClose).getByRole('checkbox', { name: '费用指标0' }),
  ).toBeChecked();
});

test('search batches accumulate FBA and promotion metrics before one confirmation', () => {
  const metricNames = ['FBA配送费', 'FBA仓储费', '促销折扣', '平台佣金'];
  const metadata = buildLegendGroupMetadata(
    metricNames.map(name => ({ name, currentLabel: name })),
  );
  const close = jest.fn();
  render(
    <LegendSelector
      inline
      options={{
        legend: {
          data: metricNames,
          selected: resolveLegendState(
            Object.fromEntries(
              metricNames.map(name => [`current:${name}`, false]),
            ),
            metadata,
          ),
        },
      }}
      groups={metadata}
      echartRef={echartRef}
      onChange={changed}
      onClose={close}
    />,
  );
  const panel = screen.getByLabelText('指标选择面板');
  const search = within(panel).getByRole('textbox');
  fireEvent.change(search, { target: { value: 'FBA' } });
  fireEvent.click(
    within(panel).getByRole('button', { name: /全\s*选/, exact: true }),
  );
  expect(
    within(panel).getByRole('checkbox', { name: 'FBA配送费' }),
  ).toBeChecked();
  expect(
    within(panel).getByRole('checkbox', { name: 'FBA仓储费' }),
  ).toBeChecked();
  fireEvent.change(search, { target: { value: '促销' } });
  fireEvent.click(
    within(panel).getByRole('button', { name: /全\s*选/, exact: true }),
  );
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(
    within(panel).getByRole('button', { name: /确\s*认/, exact: true }),
  );
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenLastCalledWith({
    selected: expect.objectContaining({
      FBA配送费: true,
      FBA仓储费: true,
      促销折扣: true,
      平台佣金: false,
    }),
  });
  expect(close).toHaveBeenCalledTimes(1);
});

test('Enter selects the search batch while Chinese composition Enter cannot alter the draft', () => {
  const metricNames = ['FBA配送费', '促销折扣'];
  const metadata = buildLegendGroupMetadata(
    metricNames.map(name => ({ name, currentLabel: name })),
  );
  render(
    <LegendSelector
      inline
      options={{
        legend: {
          data: metricNames,
          selected: resolveLegendState(
            { 'current:FBA配送费': false, 'current:促销折扣': false },
            metadata,
          ),
        },
      }}
      groups={metadata}
      echartRef={echartRef}
      onChange={changed}
    />,
  );
  const panel = screen.getByLabelText('指标选择面板');
  const search = within(panel).getByRole('textbox');
  fireEvent.change(search, { target: { value: 'FBA' } });
  fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 13 });
  expect(
    within(panel).getByRole('checkbox', { name: 'FBA配送费' }),
  ).toBeChecked();
  fireEvent.keyUp(search, { key: 'Enter', code: 'Enter' });
  fireEvent.compositionStart(search);
  fireEvent.change(search, { target: { value: '促销' } });
  fireEvent.keyDown(search, {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    isComposing: true,
  });
  expect(
    within(panel).getByRole('checkbox', { name: '促销折扣' }),
  ).not.toBeChecked();
  fireEvent.keyUp(search, { key: 'Enter', code: 'Enter' });
  fireEvent.compositionEnd(search);
  fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 229 });
  expect(
    within(panel).getByRole('checkbox', { name: '促销折扣' }),
  ).not.toBeChecked();
  fireEvent.keyUp(search, { key: 'Enter', code: 'Enter' });
  fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 13 });
  expect(
    within(panel).getByRole('checkbox', { name: '促销折扣' }),
  ).toBeChecked();
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(
    within(panel).getByRole('button', { name: /确\s*认/, exact: true }),
  );
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenLastCalledWith({
    selected: expect.objectContaining({ FBA配送费: true, 促销折扣: true }),
  });
});

test('automatic refresh preserves edited logical keys while untouched choices follow committed state', () => {
  const firstNames = ['FBA旧代表', '促销代表', '平台代表'];
  const labels = ['FBA配送费', '促销折扣', '平台佣金'];
  const firstGroups = buildLegendGroupMetadata(
    firstNames.map((name, index) => ({ name, currentLabel: labels[index] })),
  );
  const { rerender } = render(
    <LegendSelector
      inline
      options={{
        legend: {
          data: firstNames,
          selected: resolveLegendState({}, firstGroups),
        },
      }}
      groups={firstGroups}
      echartRef={echartRef}
      onChange={changed}
    />,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'FBA配送费' }));
  expect(screen.getByRole('checkbox', { name: 'FBA配送费' })).not.toBeChecked();
  expect(changed).not.toHaveBeenCalled();
  const refreshedNames = ['FBA新代表', '促销代表', '平台代表'];
  const refreshedGroups = buildLegendGroupMetadata(
    refreshedNames.map((name, index) => ({
      name,
      currentLabel: labels[index],
    })),
  );
  rerender(
    <LegendSelector
      inline
      options={{
        legend: {
          data: refreshedNames,
          selected: resolveLegendState(
            { 'current:促销折扣': false },
            refreshedGroups,
          ),
        },
      }}
      groups={refreshedGroups}
      echartRef={echartRef}
      onChange={changed}
    />,
  );
  expect(screen.getByRole('checkbox', { name: 'FBA配送费' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: '促销折扣' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: '平台佣金' })).toBeChecked();
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /确\s*认/, exact: true }));
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenLastCalledWith({
    selected: expect.objectContaining({
      FBA新代表: false,
      促销代表: false,
      平台代表: true,
    }),
  });
});

test('only this item overrides the draft, applies once, closes and reopens from the committed choice', async () => {
  const panel = await openPanel(4);
  fireEvent.click(within(panel).getByRole('checkbox', { name: '费用指标0' }));
  fireEvent.change(within(panel).getByRole('textbox'), {
    target: { value: '费用指标1' },
  });
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(
    within(panel).getByRole('button', { name: '仅看此项：费用指标1' }),
  );
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({
      'current:费用指标0': false,
      'current:费用指标1': true,
      'current:费用指标2': false,
      'current:费用指标3': false,
    }),
  );
  await waitFor(() => expect(panel).not.toBeVisible());
  fireEvent.click(screen.getByRole('button', { name: '指标选择（1/4）' }));
  const reopened = await screen.findByLabelText('指标选择面板');
  expect(within(reopened).getAllByRole('checkbox')).toHaveLength(4);
  expect(
    within(reopened).getByRole('checkbox', { name: '费用指标1' }),
  ).toBeChecked();
  expect(
    within(reopened).getByRole('checkbox', { name: '费用指标0' }),
  ).not.toBeChecked();
  fireEvent.click(
    within(reopened).getByRole('button', { name: /取\s*消/, exact: true }),
  );
  expect(changed).toHaveBeenCalledTimes(1);
});

test.each([true, false])(
  'inline only-this applies and closes directly when confirmOnApply is %s',
  confirmOnApply => {
    const metricNames = ['销售额', '毛利润', '毛利率'];
    const metadata = buildLegendGroupMetadata(
      metricNames.map(name => ({ name, currentLabel: name })),
    );
    const closed = jest.fn();
    render(
      <LegendSelector
        inline
        confirmOnApply={confirmOnApply}
        itemLabel={confirmOnApply ? '指标' : 'SKU'}
        options={{
          legend: {
            data: metricNames,
            selected: { 销售额: true, 毛利润: false, 毛利率: false },
          },
        }}
        groups={metadata}
        echartRef={echartRef}
        onChange={changed}
        onClose={closed}
      />,
    );
    if (confirmOnApply) {
      fireEvent.click(screen.getByRole('checkbox', { name: '毛利润' }));
      expect(changed).not.toHaveBeenCalled();
    }
    fireEvent.click(screen.getByRole('button', { name: '仅看此项：毛利率' }));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenLastCalledWith({
      selected: { 销售额: false, 毛利润: false, 毛利率: true },
    });
    expect(closed).toHaveBeenCalledTimes(1);
    expect(dispatchAction).toHaveBeenLastCalledWith({ type: 'downplay' });
  },
);
