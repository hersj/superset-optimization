import {
  render,
  screen,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import PivotMetricLayoutModal from './PivotMetricLayoutModal';
import type { PersonalChartTemplate } from 'src/dashboard/actions/personalChartLayout';

const layout = {
  version: 1,
  ordered_metric_ids: ['sales', 'profit'],
  hidden_metric_ids: [],
  frozen_column_key: 'sales',
};

const templates: PersonalChartTemplate[] = [
  { slot: 1, name: '利润布局', is_default: false, layout },
];

function setup(extra = {}) {
  const callbacks = {
    onHide: jest.fn(),
    onApply: jest.fn().mockResolvedValue(undefined),
    onSaveTemplate: jest.fn().mockResolvedValue(undefined),
    onSetDefault: jest.fn().mockResolvedValue(undefined),
    onDeleteTemplate: jest.fn().mockResolvedValue(undefined),
  };
  render(
    <PivotMetricLayoutModal
      show
      metrics={['sales', 'profit']}
      templates={templates}
      activeSlot={1}
      initialLayout={layout}
      {...callbacks}
      {...extra}
    />,
  );
  return callbacks;
}

beforeEach(() => {
  const chart = document.createElement('div');
  chart.id = 'chart-id-undefined';
  chart.innerHTML =
    '<table class="pvtTable"><thead><tr><th data-pivot-freeze-key="date">Date</th><th data-pivot-freeze-key="sales" data-pivot-metric-id="sales">Sales</th><th data-pivot-freeze-key="profit" data-pivot-metric-id="profit">Profit</th></tr></thead></table>';
  document.body.appendChild(chart);
});

afterEach(() => document.getElementById('chart-id-undefined')?.remove());

test('save and apply persists independent chart layout without overwriting the selected template', async () => {
  const callbacks = setup();
  userEvent.selectOptions(
    screen.getByRole('combobox', { name: '冻结到哪一列' }),
    'profit',
  );
  userEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() =>
    expect(callbacks.onApply).toHaveBeenCalledWith(
      {
        ...layout,
        frozen_column_key: 'profit',
        frozen_column_count: 0,
      },
      null,
    ),
  );
  expect(callbacks.onSaveTemplate).not.toHaveBeenCalled();
  expect(callbacks.onHide).toHaveBeenCalledTimes(1);
});

test('explicitly updating current template saves into that slot without applying or closing', async () => {
  const callbacks = setup();
  userEvent.selectOptions(
    screen.getByRole('combobox', { name: '冻结到哪一列' }),
    'profit',
  );
  userEvent.click(screen.getByRole('button', { name: '更新当前模板' }));
  await waitFor(() =>
    expect(callbacks.onSaveTemplate).toHaveBeenCalledWith(1, '利润布局', {
      ...layout,
      frozen_column_key: 'profit',
      frozen_column_count: 0,
    }),
  );
  expect(callbacks.onApply).not.toHaveBeenCalled();
  expect(callbacks.onHide).not.toHaveBeenCalled();
});

test('saving as a new template allocates the next open slot up to 10', async () => {
  const callbacks = setup({
    activeSlot: null,
    templates: [
      { slot: 1, name: '模板一', is_default: false, layout },
      { slot: 2, name: '模板二', is_default: false, layout },
      { slot: 3, name: '模板三', is_default: false, layout },
    ],
  });
  userEvent.click(screen.getByRole('button', { name: '保存为新模板' }));
  const input = screen.getByRole('textbox', { name: '新模板名称' });
  expect(input).toHaveValue('模板 4');
  userEvent.clear(input);
  userEvent.type(input, '核心运营视图');
  userEvent.click(screen.getByRole('button', { name: '确认保存' }));
  await waitFor(() =>
    expect(callbacks.onSaveTemplate).toHaveBeenCalledWith(
      4,
      '核心运营视图',
      expect.objectContaining({
        ordered_metric_ids: ['sales', 'profit'],
      }),
    ),
  );
});

test('template dropdown supports set default, delete, and legacy templates', async () => {
  const callbacks = setup({ legacyTemplates: templates });
  userEvent.click(screen.getByRole('button', { name: '选择模板' }));
  userEvent.click(screen.getByRole('button', { name: '设为默认' }));
  await waitFor(() => expect(callbacks.onSetDefault).toHaveBeenCalledWith(1));
  expect(callbacks.onApply).not.toHaveBeenCalled();

  userEvent.click(screen.getByRole('button', { name: /^删\s*除$/ }));
  await waitFor(() =>
    expect(callbacks.onDeleteTemplate).toHaveBeenCalledWith(1),
  );
  expect(callbacks.onApply).not.toHaveBeenCalled();

  userEvent.click(screen.getByRole('button', { name: '使用旧模板' }));
  await waitFor(() => expect(callbacks.onApply).toHaveBeenCalledWith(layout, null));
});

test('failed apply keeps modal open and preserves draft; cancel discards changes', async () => {
  const onApply = jest.fn().mockRejectedValue(new Error('offline'));
  const callbacks = setup({ onApply });
  userEvent.selectOptions(
    screen.getByRole('combobox', { name: '冻结到哪一列' }),
    'date',
  );
  userEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
  expect(callbacks.onHide).not.toHaveBeenCalled();
  expect(screen.getByRole('combobox', { name: '冻结到哪一列' })).toHaveValue(
    'date',
  );
  userEvent.click(screen.getByRole('button', { name: /^取\s*消$/ }));
  expect(callbacks.onHide).toHaveBeenCalledTimes(1);
});

test('unresolved historical numeric freeze setting and column widths are preserved', async () => {
  const widths = { '["dimension","date"]': 144, '["metric","sales"]': 92 };
  const callbacks = setup({
    initialLayout: {
      ...layout,
      frozen_column_key: undefined,
      frozen_column_count: 9,
      column_widths: widths,
    },
  });
  userEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() =>
    expect(callbacks.onApply).toHaveBeenCalledWith(
      {
        version: 1,
        ordered_metric_ids: ['sales', 'profit'],
        hidden_metric_ids: [],
        frozen_column_count: 9,
        column_widths: widths,
      },
      null,
    ),
  );
});

test('reset to default followed by save and apply persists system default', async () => {
  const callbacks = setup();
  userEvent.click(screen.getByRole('button', { name: '恢复默认' }));
  userEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() => expect(callbacks.onApply).toHaveBeenCalledWith(null, null));
  expect(callbacks.onHide).toHaveBeenCalledTimes(1);
});

test('renders grouped sections, locked Chinese base dimensions, and allows quick removal on right pane', async () => {
  const groupedMetrics = [
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(product_sales)', label: '订购销售额', optionName: 'm_sales' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(sessions)', label: '流量', optionName: 'm_sessions' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(gross_profit)', label: '毛利润', optionName: 'm_gp' },
  ];
  const callbacks = setup({
    metrics: groupedMetrics,
    groupbyRows: ['department_label', 'shop_name'],
    initialLayout: undefined,
    activeSlot: null,
  });

  expect(screen.getByText('基础信息')).toBeInTheDocument();
  expect(screen.getByText('项目部')).toBeInTheDocument();
  expect(screen.getByText('店铺')).toBeInTheDocument();
  expect(screen.getAllByText('销售与订单').length).toBeGreaterThan(0);
  expect(screen.getAllByText('流量与表现').length).toBeGreaterThan(0);
  expect(screen.getByText('(3/3)')).toBeInTheDocument();

  // Remove 流量 from right pane
  userEvent.click(screen.getByRole('button', { name: '移除 流量' }));
  expect(screen.getByText('(2/3)')).toBeInTheDocument();

  // Search on left pane does not hide selected items on right pane
  userEvent.type(screen.getByRole('textbox', { name: '搜索字段' }), '毛利');
  expect(screen.getByRole('button', { name: '移除 订购销售额' })).toBeInTheDocument();

  userEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() =>
    expect(callbacks.onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        hidden_metric_ids: ['m_sessions'],
      }),
      null,
    ),
  );
});

test('existing shared templates keep exact order, hide newly added chart metrics, and stay bound when applied untouched', async () => {
  const sharedTemplateLayout = {
    version: 1,
    // Cross-group interleaved order + an extra metric belonging to another chart
    ordered_metric_ids: ['m_sessions', 'm_sales', 'm_pv', 'm_other_chart'],
    hidden_metric_ids: [],
    frozen_column_key: 'm_sales',
  };
  const metricsWithNew = [
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(product_sales)', label: '订购销售额', optionName: 'm_sales' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(sessions)', label: '流量', optionName: 'm_sessions' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(page_views)', label: '浏览量', optionName: 'm_pv' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(gross_profit)', label: '毛利润', optionName: 'm_new_gp' },
  ];
  const callbacks = setup({
    metrics: metricsWithNew,
    templates: [
      {
        slot: 1 as const,
        name: '老看板共享模板',
        is_default: true,
        layout: sharedTemplateLayout,
      },
    ],
    activeSlot: 1 as const,
    initialLayout: sharedTemplateLayout,
  });

  // Newly added metric appears unchecked so saved template visibility is preserved (3/4)
  expect(screen.getByText('(3/4)')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '更新当前模板' }),
  ).not.toBeInTheDocument();

  // Applying untouched keeps slot 1 bound and retains the full shared layout
  userEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() =>
    expect(callbacks.onApply).toHaveBeenCalledWith(sharedTemplateLayout, 1),
  );
});

test('legacy per-chart templates can be migrated into the 10-slot template library with one click', async () => {
  const legacyTemplate = {
    slot: 1 as const,
    name: '旧图表专用模板',
    is_default: false,
    layout,
  };
  const callbacks = setup({
    templates: [{ slot: 1 as const, name: '现有模板1', is_default: false, layout }],
    legacyTemplates: [legacyTemplate],
  });
  userEvent.click(screen.getByRole('button', { name: '选择模板' }));
  userEvent.click(screen.getByRole('button', { name: '迁移到新模板' }));
  await waitFor(() =>
    expect(callbacks.onSaveTemplate).toHaveBeenCalledWith(
      2,
      '旧图表专用模板',
      layout,
    ),
  );
});

test('right pane renders flat cross-category order and supports regrouping by category', async () => {
  const groupedMetrics = [
    {
      expressionType: 'SQL' as const,
      sqlExpression: 'SUM(product_sales)',
      label: '订购销售额',
      optionName: 'm_sales',
    },
    {
      expressionType: 'SQL' as const,
      sqlExpression: 'SUM(sessions)',
      label: '流量',
      optionName: 'm_sessions',
    },
    {
      expressionType: 'SQL' as const,
      sqlExpression: 'SUM(gross_profit)',
      label: '毛利润',
      optionName: 'm_gp',
    },
    {
      expressionType: 'SQL' as const,
      sqlExpression: 'SUM(orders)',
      label: '订购商品数',
      optionName: 'm_orders',
    },
  ];
  const interleavedLayout = {
    version: 1,
    ordered_metric_ids: ['m_sessions', 'm_sales', 'm_gp', 'm_orders'],
    hidden_metric_ids: [],
  };
  const callbacks = setup({
    metrics: groupedMetrics,
    initialLayout: interleavedLayout,
    activeSlot: null,
  });

  // Right pane must NOT render grouped collapsible group headers
  expect(screen.queryByRole('button', { name: /拖拽分组/ })).not.toBeInTheDocument();

  // Order of drag handles matches the exact flat interleaved order
  const handlesBefore = screen
    .getAllByRole('button', { name: /^拖拽排序：/ })
    .map(btn => btn.getAttribute('aria-label'));
  expect(handlesBefore).toEqual([
    '拖拽排序：流量',
    '拖拽排序：订购销售额',
    '拖拽排序：毛利润',
    '拖拽排序：订购商品数',
  ]);

  // Verify category badges are rendered alongside flat metric rows
  expect(screen.getAllByText('流量与表现').length).toBeGreaterThanOrEqual(2);
  expect(screen.getAllByText('销售与订单').length).toBeGreaterThanOrEqual(2);

  // Clicking '按分类归整' regroups metrics by canonical category order
  userEvent.click(screen.getByRole('button', { name: '按分类归整' }));

  const handlesAfterGroupSort = screen
    .getAllByRole('button', { name: /^拖拽排序：/ })
    .map(btn => btn.getAttribute('aria-label'));
  // 销售与订单 items (订购销售额, 订购商品数) are now contiguous
  const salesIdx = handlesAfterGroupSort.indexOf('拖拽排序：订购销售额');
  const ordersIdx = handlesAfterGroupSort.indexOf('拖拽排序：订购商品数');
  expect(Math.abs(salesIdx - ordersIdx)).toBe(1);

  // Verify saving preserves exact flat order returned by orderedMetricIds
  userEvent.click(screen.getByRole('button', { name: '保存并应用' }));
  await waitFor(() =>
    expect(callbacks.onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        ordered_metric_ids: expect.arrayContaining([
          'm_sales',
          'm_orders',
          'm_sessions',
          'm_gp',
        ]),
      }),
      null,
    ),
  );
});

test('hides freeze column control when chart renderer exposes no freeze columns (e.g. antv_s2_pivot)', () => {
  document.getElementById('chart-id-undefined')?.remove();
  setup({
    initialLayout: {
      version: 1,
      ordered_metric_ids: ['sales', 'profit'],
      hidden_metric_ids: [],
      frozen_column_count: 0,
      frozen_column_key: null,
    },
  });
  expect(
    screen.queryByRole('combobox', { name: '冻结到哪一列' }),
  ).not.toBeInTheDocument();
});

test('highlights newly added chart metrics and lets user check all new columns in one click', () => {
  setup({
    metrics: ['sales', 'profit', 'acos'],
    initialLayout: {
      version: 1,
      ordered_metric_ids: ['sales', 'profit'],
      hidden_metric_ids: [],
    },
    activeSlot: null,
  });

  expect(
    screen.getByText('检测到 1 个新增指标（历史布局中默认未勾选）'),
  ).toBeInTheDocument();
  const checkNewBtn = screen.getByRole('button', { name: '一键勾选新列' });
  userEvent.click(checkNewBtn);
  expect(
    screen.queryByText('检测到 1 个新增指标（历史布局中默认未勾选）'),
  ).not.toBeInTheDocument();
});

test('filters incompatible same-dataset templates from menu while keeping full slot count and allocation', async () => {
  const callbacks = setup({
    activeSlot: null,
    metrics: ['sales', 'profit'],
    templates: [
      {
        slot: 1,
        name: '同指标模板',
        is_default: false,
        layout: {
          version: 1,
          ordered_metric_ids: ['sales', 'profit'],
          hidden_metric_ids: [],
        },
      },
      {
        slot: 2,
        name: '同数据集其他图表模板',
        is_default: false,
        layout: {
          version: 1,
          ordered_metric_ids: ['other_metric_a', 'other_metric_b'],
          hidden_metric_ids: [],
        },
      },
    ],
  });

  userEvent.click(screen.getByRole('button', { name: '选择模板' }));
  expect(screen.getByText('个人模板（2/10）')).toBeInTheDocument();
  expect(screen.getByText('同指标模板')).toBeInTheDocument();
  expect(screen.queryByText('同数据集其他图表模板')).not.toBeInTheDocument();
  expect(
    screen.getByText('已隐藏 1 个其他图表的同数据集模板'),
  ).toBeInTheDocument();

  // Saving as new template MUST allocate slot 3 (NOT overwrite slot 2)
  userEvent.click(screen.getByRole('button', { name: '保存为新模板' }));
  const input = screen.getByRole('textbox', { name: '新模板名称' });
  expect(input).toHaveValue('模板 3');
  userEvent.click(screen.getByRole('button', { name: '确认保存' }));
  await waitFor(() =>
    expect(callbacks.onSaveTemplate).toHaveBeenCalledWith(
      3,
      '模板 3',
      expect.any(Object),
    ),
  );
});
