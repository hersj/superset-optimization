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
import { buildMetricDescriptors } from '../src/metricLayout';
import {
  extractGroupFromDescription,
  flattenGroupedMetricSections,
  MAIN_FEE_SUMMARY_GROUP,
  reorderMetricGroups,
  reorderMetricWithinGroup,
  resolveMetricGroups,
} from '../src/metricGrouping';

test('groups main profit table metrics into compact business groups and collapses 16 fee categories', () => {
  const metrics = [
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(product_sales)', label: '订购销售额', optionName: 'm_sales' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(sessions)', label: '流量', optionName: 'm_sessions' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(gross_profit)', label: '毛利润', optionName: 'm_gp' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(purchase_cost)', label: '采购成本', optionName: 'm_purchase' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(category_fba_delivery)', label: 'FBA配送费', optionName: 'm_fba' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(category_platform_commission) / NULLIF(SUM(shipped_sales), 0)', label: '平台佣金率', optionName: 'm_comm_rate' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(category_brand_new_fee)', label: '未来新增主项费', optionName: 'm_new_cat' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(sp_sales)', label: 'SP销售额', optionName: 'm_sp' },
  ];
  const descriptors = buildMetricDescriptors(metrics);
  const resolved = resolveMetricGroups(
    descriptors,
    descriptors.map(d => d.id),
    { dataset: { table_name: 'profit_dws_daily_v3_usd' } },
  );

  expect(resolved.isGrouped).toBe(true);
  expect(resolved.isDetailTable).toBe(false);
  expect(resolved.groupByMetricId.m_sales).toBe('销售与订单');
  expect(resolved.groupByMetricId.m_sessions).toBe('流量与表现');
  expect(resolved.groupByMetricId.m_gp).toBe('毛利与ROI');
  expect(resolved.groupByMetricId.m_purchase).toBe('内部成本');
  expect(resolved.groupByMetricId.m_fba).toBe(MAIN_FEE_SUMMARY_GROUP);
  expect(resolved.groupByMetricId.m_comm_rate).toBe(MAIN_FEE_SUMMARY_GROUP);
  // Newly added `category_*` columns auto-classify without frontend code changes.
  expect(resolved.groupByMetricId.m_new_cat).toBe(MAIN_FEE_SUMMARY_GROUP);
  expect(resolved.groupByMetricId.m_sp).toBe('广告归因');
});

test('expands fee detail tables by authoritative Sheet2 main categories including 2026-11-24 revision', () => {
  const metrics = [
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(shipping_credits)', label: '买家运费', optionName: 'm_ship_credits' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(shipping_charge_back)', label: '买家运费扣除', optionName: 'm_ship_cb' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(fba_fulfillment_fee)', label: '基础配送费子总项', optionName: 'm_fba_ff' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(storage_fee)', label: '月仓储费', optionName: 'm_storage' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(commission)', label: '销售佣金', optionName: 'm_comm' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(inventory_removal_cost)', label: '库存移除', optionName: 'm_inv_loss' },
  ];
  const descriptors = buildMetricDescriptors(metrics);
  const resolved = resolveMetricGroups(
    descriptors,
    descriptors.map(d => d.id),
    { dataset: { table_name: 'profit_dws_daily_v3_fee_detail_usd' } },
  );

  expect(resolved.isGrouped).toBe(true);
  expect(resolved.isDetailTable).toBe(true);
  expect(resolved.groupByMetricId.m_ship_credits).toBe('其他收入');
  expect(resolved.groupByMetricId.m_ship_cb).toBe('其他收入');
  expect(resolved.groupByMetricId.m_fba_ff).toBe('FBA配送费');
  expect(resolved.groupByMetricId.m_storage).toBe('FBA仓储费');
  expect(resolved.groupByMetricId.m_comm).toBe('平台佣金');
  expect(resolved.groupByMetricId.m_inv_loss).toBe('库存损失合计');
});

test('auto-updates grouping from dataset column comments, extra JSON, and folders', () => {
  expect(extractGroupFromDescription('[主类:FBA配送费] 新增配送附加费')).toBe('FBA配送费');
  expect(extractGroupFromDescription('主类：平台其他；来源API')).toBe('平台其他');

  const metrics = [
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(future_delivery_surcharge)', label: '未来配送附加费', optionName: 'm_future_comment' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(future_extra_fee)', label: '未来扩展费', optionName: 'm_future_extra' },
    'saved_folder_metric',
  ];
  const descriptors = buildMetricDescriptors(metrics);
  const resolved = resolveMetricGroups(
    descriptors,
    descriptors.map(d => d.id),
    {
      dataset: {
        table_name: 'profit_dws_daily_v3_fee_detail_usd',
        columns: [
          {
            column_name: 'future_delivery_surcharge',
            description: '[主类:FBA配送费] 由PG列注释自动同步',
          },
          {
            column_name: 'future_extra_fee',
            extra: JSON.stringify({ metric_group: '自定义新主类' }),
          },
        ],
        metrics: [
          {
            metric_name: 'saved_folder_metric',
            uuid: 'u-1',
          },
        ],
        folders: [
          {
            type: 'folder',
            name: '文件夹主类',
            children: [{ type: 'metric', uuid: 'u-1', name: 'saved_folder_metric' }],
          },
        ],
      },
    },
  );

  expect(resolved.groupByMetricId.m_future_comment).toBe('FBA配送费');
  expect(resolved.groupByMetricId.m_future_extra).toBe('自定义新主类');
  expect(resolved.groupByMetricId.saved_folder_metric).toBe('文件夹主类');
});

test('falls back cleanly to ungrouped flat list for generic non-profit charts', () => {
  const descriptors = buildMetricDescriptors(['sales', 'profit']);
  const resolved = resolveMetricGroups(descriptors, ['sales', 'profit']);
  expect(resolved.isGrouped).toBe(false);
  expect(resolved.sections).toHaveLength(1);
  expect(resolved.sections[0].metricIds).toEqual(['sales', 'profit']);
});

test('supports group-level and within-group reordering and aligns legacy interleaved layouts', () => {
  const metrics = [
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(sessions)', label: '流量', optionName: 'm_sessions' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(product_sales)', label: '订购销售额', optionName: 'm_sales' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(page_views)', label: '浏览量', optionName: 'm_pv' },
    { expressionType: 'SQL' as const, sqlExpression: 'SUM(order_num)', label: '订单量', optionName: 'm_orders' },
  ];
  const descriptors = buildMetricDescriptors(metrics);
  // Legacy interleaved order: sessions (流量), sales (销售), pv (流量), orders (销售)
  const resolved = resolveMetricGroups(
    descriptors,
    ['m_sessions', 'm_sales', 'm_pv', 'm_orders'],
  );

  // Groups preserve first-appearance order: 流量与表现 first, 销售与订单 second
  expect(resolved.sections.map(s => s.key)).toEqual(['流量与表现', '销售与订单']);
  expect(flattenGroupedMetricSections(resolved.sections)).toEqual([
    'm_sessions',
    'm_pv',
    'm_sales',
    'm_orders',
  ]);

  // Move whole group 销售与订单 before 流量与表现
  const groupMoved = reorderMetricGroups(
    resolved.sections,
    '销售与订单',
    '流量与表现',
  );
  expect(flattenGroupedMetricSections(groupMoved)).toEqual([
    'm_sales',
    'm_orders',
    'm_sessions',
    'm_pv',
  ]);

  // Reorder within 销售与订单
  const itemMoved = reorderMetricWithinGroup(
    groupMoved,
    '销售与订单',
    'm_orders',
    'm_sales',
  );
  expect(flattenGroupedMetricSections(itemMoved)).toEqual([
    'm_orders',
    'm_sales',
    'm_sessions',
    'm_pv',
  ]);
});
