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
import type { QueryFormMetric } from '@superset-ui/core';
import type { PivotMetricDescriptor } from './metricLayout';

export interface DatasetColumnMetadata {
  column_name?: string;
  name?: string;
  verbose_name?: string | null;
  description?: string | null;
  extra?: string | Record<string, unknown> | null;
}

export interface DatasetMetricMetadata {
  metric_name?: string;
  verbose_name?: string | null;
  description?: string | null;
  expression?: string | null;
  metric_type?: string | null;
  extra?: string | Record<string, unknown> | null;
  uuid?: string;
}

export interface DatasetFolderNode {
  name?: string;
  type?: string;
  uuid?: string;
  children?: DatasetFolderNode[];
}

export interface MetricGroupingDataset {
  table_name?: string;
  datasource_name?: string;
  columns?: DatasetColumnMetadata[];
  metrics?: DatasetMetricMetadata[];
  folders?: DatasetFolderNode[];
  verbose_map?: Record<string, string>;
}

export interface MetricGroupSection {
  key: string;
  label: string;
  metricIds: string[];
}

export interface ResolvedMetricGroups {
  isGrouped: boolean;
  isDetailTable: boolean;
  groupByMetricId: Record<string, string>;
  defaultGroupOrder: string[];
  sections: MetricGroupSection[];
}

export const UNGROUPED_KEY = '__all__';
export const OTHER_GROUP_LABEL = '其他';
export const MAIN_FEE_SUMMARY_GROUP = '收入与费用汇总';

export const MAIN_GROUP_ORDER = [
  '销售与订单',
  '流量与表现',
  '售后与数量',
  '毛利与ROI',
  '内部成本',
  MAIN_FEE_SUMMARY_GROUP,
  '广告归因',
  '库存与排名',
  OTHER_GROUP_LABEL,
] as const;

export const DETAIL_GROUP_ORDER = [
  '商品销售额',
  '促销折扣',
  '其他收入',
  '退款额',
  '销售税费',
  'FBA配送费',
  '平台佣金',
  '推广费',
  '广告费',
  'FBA仓储费',
  '移除销毁费',
  '其他库存管理费',
  '亚马逊赔偿清算',
  '退货处理费',
  '平台其他',
  '库存损失合计',
  '产品及包装成本',
  '头程成本',
  OTHER_GROUP_LABEL,
] as const;

/**
 * Synced from Sellerfox V3 `profit_v3_fee_rules.py` + 2026-11-24 revision
 * (`shipping_charge_back` belongs to `其他收入`).
 */
const CATEGORY_COLUMN_LABELS: Record<string, string> = {
  category_product_sales: '商品销售额',
  category_promotion_discount: '促销折扣',
  category_other_income: '其他收入',
  category_refunds: '退款额',
  category_sales_tax: '销售税费',
  category_fba_delivery: 'FBA配送费',
  category_platform_commission: '平台佣金',
  category_promotion: '推广费',
  category_advertising: '广告费',
  category_fba_storage: 'FBA仓储费',
  category_removal_disposal: '移除销毁费',
  category_other_inventory: '其他库存管理费',
  category_amazon_compensation: '亚马逊赔偿清算',
  category_return_processing: '退货处理费',
  category_platform_other: '平台其他',
  category_inventory_loss: '库存损失合计',
};

const DETAIL_FEE_CATEGORY_BY_COLUMN: Record<string, string> = {
  // 商品销售额
  shipped_sales: '商品销售额',
  // 促销折扣
  promotion_value: '促销折扣',
  // 其他收入（含 2026-11-24 修订移入的 shipping_charge_back）
  shipping_credits: '其他收入',
  shipping_charge_back: '其他收入',
  gift_wrap_fee: '其他收入',
  regulatory_fee: '其他收入',
  cod_item_charge: '其他收入',
  cod: '其他收入',
  // 退款额
  refund_sales: '退款额',
  shipping_charge_refund_sales: '退款额',
  promotion_refund_sales: '退款额',
  other_refund_sales: '退款额',
  refund_gift_wrap_credits_tax: '退款额',
  refund_amount: '退款额',
  legacy_refund_amount: '退款额',
  // 销售税费
  tax_refund_sales: '销售税费',
  withheld_amount: '销售税费',
  marketplace_facilitator_tax: '销售税费',
  retrocharge_tax: '销售税费',
  marketplace_withheld_tax: '销售税费',
  lvig: '销售税费',
  promotion_value_tax: '销售税费',
  shipping_credits_tax: '销售税费',
  product_sales_tax: '销售税费',
  gift_wrap_credits_tax: '销售税费',
  regulatory_tax: '销售税费',
  refund_product_sales_tax: '销售税费',
  refund_shipping_credits_tax: '销售税费',
  promotion_refund_sales_tax: '销售税费',
  refund_marketplace_withheld_tax: '销售税费',
  order_tax: '销售税费',
  tax_refund_unexplained: '销售税费',
  refundlvig: '销售税费',
  refund_tcs_cgst: '销售税费',
  refund_tcs_igst: '销售税费',
  refund_tcs_sgst: '销售税费',
  // FBA配送费
  fba_fulfillment_refund_sales: 'FBA配送费',
  fba_multi_channel_fee: 'FBA配送费',
  fba_non_multi_channel_fee: 'FBA配送费',
  fbm_postage_fee: 'FBA配送费',
  gift_wrap_charge_back: 'FBA配送费',
  cost_adjustment_remainder: 'FBA配送费',
  fba_transportation_fee: 'FBA配送费',
  fba_weight_based_fee: 'FBA配送费',
  fba_fulfillment_fee: 'FBA配送费',
  cost_adjustment: 'FBA配送费',
  // 平台佣金
  commission_refund_sales: '平台佣金',
  commission: '平台佣金',
  adjustment_amount: '平台佣金',
  // 推广费
  vine_enrollment_fee: '推广费',
  ld_promote_fee: '推广费',
  coupons_promote_fee: '推广费',
  evaluation_fee: '推广费',
  manual_promotion_fee: '推广费',
  promote_fee: '推广费',
  promote_fee_detail_difference: '推广费',
  // 广告费
  cpc_cost: '广告费',
  ad_fee_refund: '广告费',
  advertising_unexplained: '广告费',
  cpc_cost_diff: '广告费',
  sp_cost: '广告费',
  sd_cost: '广告费',
  sb_cost: '广告费',
  sbv_cost: '广告费',
  // FBA仓储费
  storage_renewal_billing: 'FBA仓储费',
  storage_fee: 'FBA仓储费',
  star_storage_fee: 'FBA仓储费',
  processing_fee: 'FBA仓储费',
  storage_transportation_fee: 'FBA仓储费',
  fba_overage_fee: 'FBA仓储费',
  // 移除销毁费
  fba_removal_fee: '移除销毁费',
  fba_disposal_fee: '移除销毁费',
  // 其他库存管理费
  return_postage_fee: '其他库存管理费',
  fba_inbound_carton_fee: '其他库存管理费',
  labeling_fee: '其他库存管理费',
  bubble_wrap_fee: '其他库存管理费',
  poly_bagging_fee: '其他库存管理费',
  high_volumelisting_fee: '其他库存管理费',
  opaque_bagging_fee: '其他库存管理费',
  fba_inbound_defect_fee: '其他库存管理费',
  postage_billing: '其他库存管理费',
  fba_return_fee: '其他库存管理费',
  fba_inbound_convenience_fee: '其他库存管理费',
  // 亚马逊赔偿清算
  compensated_clawback: '亚马逊赔偿清算',
  reimbursement: '亚马逊赔偿清算',
  fba_inventory_compensation: '亚马逊赔偿清算',
  amazon_shipping_reimbursement: '亚马逊赔偿清算',
  liquidation: '亚马逊赔偿清算',
  liquidations_adjustments_fee: '亚马逊赔偿清算',
  revenue_adjustment: '亚马逊赔偿清算',
  inventory_placement_fee: '亚马逊赔偿清算',
  compensation_fee: '亚马逊赔偿清算',
  // 退货处理费
  customer_return_hrr_unit_fee: '退货处理费',
  refund_management_fee: '退货处理费',
  recommerce_charge: '退货处理费',
  // 平台其他
  digital_services_fee: '平台其他',
  refund_digital_services_fee: '平台其他',
  subscription_fee: '平台其他',
  paid_services_fee: '平台其他',
  amazon_licensing_fee: '平台其他',
  amazon_exclusives_fee: '平台其他',
  fixed_closing_fee: '平台其他',
  fba_agl_fee: '平台其他',
  shipping_hb: '平台其他',
  get_paid_faster_fee: '平台其他',
  renewed_program_fee: '平台其他',
  fba_ship_fee: '平台其他',
  export_charge: '平台其他',
  fba_order_fee: '平台其他',
  commingling_vat: '平台其他',
  sales_tax_collection_fee: '平台其他',
  misc_adjustment: '平台其他',
  charge_back_recovery: '平台其他',
  fee_expend: '平台其他',
  amazon_vat_service_fee: '平台其他',
  capacity_reservation_fee: '平台其他',
  reimbursed_amount: '平台其他',
  guarantee_claim: '平台其他',
  refund_commission: '平台其他',
  commission_expend: '平台其他',
  guarantee_expend: '平台其他',
  csba_fee: '平台其他',
  netco: '平台其他',
  amazon_for_all_fee: '平台其他',
  amazon_accelerator_fee: '平台其他',
  gift_wrap_commission: '平台其他',
  imaging_services_fee: '平台其他',
  other_expend_fee: '平台其他',
  cost_of_points_granted: '平台其他',
  other_income_fee: '平台其他',
  trans_plan_label_fee: '平台其他',
  manual_transparency_fee: '平台其他',
  variable_closing_fee: '平台其他',
  subscription_fee_correction: '平台其他',
  order_other_income_unexplained: '平台其他',
  platform_other_unexplained: '平台其他',
  legacy_duplicate_income: '平台其他',
  legacy_adjustment_fee: '平台其他',
  legacy_transparency_fee: '平台其他',
  legacy_order_other_fee: '平台其他',
  legacy_order_net: '平台其他',
  legacy_sku_fee_total: '平台其他',
  order_other_income: '平台其他',
  order_expend: '平台其他',
  service_fee_expend: '平台其他',
  other_expend: '平台其他',
  // 库存损失合计
  inventory_removal_cost: '库存损失合计',
  inventory_damage_cost: '库存损失合计',
  // 内部成本
  purchase_cost: '产品及包装成本',
  head_trip_cost: '头程成本',
};

const DETAIL_FEE_CATEGORY_BY_LABEL: Record<string, string> = {
  销售额: '商品销售额',
  商品销售额: '商品销售额',
  促销折扣: '促销折扣',
  买家运费: '其他收入',
  买家运费扣除: '其他收入',
  礼品包装费: '其他收入',
  监管费: '其他收入',
  COD收费: '其他收入',
  COD: '其他收入',
  其他收入: '其他收入',
  销售额退款: '退款额',
  买家运费退款: '退款额',
  促销折扣退款: '退款额',
  其他退款: '退款额',
  礼品包装税退款: '退款额',
  原始退款总项: '退款额',
  V2历史订单退款总额: '退款额',
  退款额: '退款额',
  税费退款: '销售税费',
  账户级代扣税: '销售税费',
  反向订单税代扣税: '销售税费',
  反向订单税: '销售税费',
  商城代扣税: '销售税费',
  低价值商品税: '销售税费',
  促销折扣税: '销售税费',
  买家运费税: '销售税费',
  商品价格税: '销售税费',
  礼品包装税: '销售税费',
  监管费代扣税费: '销售税费',
  商品价格税退款: '销售税费',
  买家运费税退款: '销售税费',
  促销折扣税退款: '销售税费',
  商城代扣税退款: '销售税费',
  当期税费子总项: '销售税费',
  退税明细差额: '销售税费',
  低价值商品税退款: '销售税费',
  'TCS-CGST退款': '销售税费',
  'TCS-IGST退款': '销售税费',
  'TCS-SGST退款': '销售税费',
  销售税费: '销售税费',
  FBA配送费退款: 'FBA配送费',
  'FBA配送费-多渠道订单': 'FBA配送费',
  'FBA配送费-非多渠道订单': 'FBA配送费',
  FBM便捷配送费: 'FBA配送费',
  礼品包装费扣除: 'FBA配送费',
  费用调整: 'FBA配送费',
  MCF计重费: 'FBA配送费',
  FBA计重费: 'FBA配送费',
  基础配送费子总项: 'FBA配送费',
  '费用调整总项（核对）': 'FBA配送费',
  FBA配送费: 'FBA配送费',
  佣金退款: '平台佣金',
  销售佣金: '平台佣金',
  佣金调整: '平台佣金',
  平台佣金: '平台佣金',
  VINE推广费: '推广费',
  促销活动推广费: '推广费',
  优惠券推广费: '推广费',
  '接口评价/测评费': '推广费',
  人工推广费: '推广费',
  API推广费子总项: '推广费',
  推广明细差额: '推广费',
  推广费: '推广费',
  CPC广告费: '广告费',
  广告费退款: '广告费',
  广告未拆分金额: '广告费',
  广告差异分摊: '广告费',
  SP广告费: '广告费',
  SD广告费: '广告费',
  SB广告费: '广告费',
  SBV广告费: '广告费',
  广告费: '广告费',
  长期仓储费: 'FBA仓储费',
  月仓储费: 'FBA仓储费',
  AWD月仓储费: 'FBA仓储费',
  AWD手续费: 'FBA仓储费',
  AWD配送费: 'FBA仓储费',
  仓储超量费: 'FBA仓储费',
  FBA仓储费: 'FBA仓储费',
  移除费: '移除销毁费',
  销毁费: '移除销毁费',
  移除销毁费: '移除销毁费',
  退货标签费: '其他库存管理费',
  人工处理费: '其他库存管理费',
  贴标费: '其他库存管理费',
  气泡膜包装费: '其他库存管理费',
  包装袋费: '其他库存管理费',
  sku超量费: '其他库存管理费',
  SKU超量费: '其他库存管理费',
  不透明包装费: '其他库存管理费',
  入库缺陷费: '其他库存管理费',
  邮资计费: '其他库存管理费',
  退货入仓费: '其他库存管理费',
  入库配置费: '其他库存管理费',
  其他库存管理费: '其他库存管理费',
  赔偿追回: '亚马逊赔偿清算',
  赔付: '亚马逊赔偿清算',
  FBA库存赔偿: '亚马逊赔偿清算',
  亚马逊运费赔偿: '亚马逊赔偿清算',
  清算: '亚马逊赔偿清算',
  清算支出: '亚马逊赔偿清算',
  清算调整支出: '亚马逊赔偿清算',
  非订阅费调整: '亚马逊赔偿清算',
  赔偿收支总项: '亚马逊赔偿清算',
  亚马逊赔偿清算: '亚马逊赔偿清算',
  退货处理费: '退货处理费',
  退款管理费: '退货处理费',
  评级与转售费: '退货处理费',
  数字服务费: '平台其他',
  数字服务费退款: '平台其他',
  订阅费: '平台其他',
  专属服务费: '平台其他',
  商标使用许可佣金: '平台其他',
  独家销售计划: '平台其他',
  固定费: '平台其他',
  AGL: '平台其他',
  '其他-运费手续费': '平台其他',
  '其他-加速收款费': '平台其他',
  '其他-翻新产品服务费': '平台其他',
  合作承运费: '平台其他',
  '其他-出口费': '平台其他',
  '其他-订单处理费': '平台其他',
  混标入库增值税: '平台其他',
  '其他-税务计算服务费': '平台其他',
  杂费调整: '平台其他',
  信用卡拒付调整: '平台其他',
  冲销调整: '平台其他',
  亚马逊增值税服务费: '平台其他',
  库容预留费: '平台其他',
  'SAFE-T索赔': '平台其他',
  'A-to-Z索赔收入': '平台其他',
  信用卡拒付收入: '平台其他',
  信用卡拒付支出: '平台其他',
  'A-to-Z索赔支出': '平台其他',
  '其他-CSBA费': '平台其他',
  netCo: '平台其他',
  '其他-买家灵活融资计划费': '平台其他',
  '其他-品牌加速器计划佣金': '平台其他',
  '其他-礼品包装费手续费': '平台其他',
  图片服务费: '平台其他',
  '其他支出-其他费': '平台其他',
  '其他-积分花费': '平台其他',
  '其余收入-其他费': '平台其他',
  透明计划标签费: '平台其他',
  人工透明计划费: '平台其他',
  媒体类成交费: '平台其他',
  订阅费更正: '平台其他',
  订单其他收入未解释部分: '平台其他',
  平台其他明细差额: '平台其他',
  旧毛利重复收入对照D: '平台其他',
  V2历史混合调整费: '平台其他',
  V2历史透明计划费: '平台其他',
  V2历史订单其他费: '平台其他',
  V2历史订单净回款总项: '平台其他',
  V2历史SKU复合费用总项: '平台其他',
  订单其他收入总项: '平台其他',
  订单支出总项: '平台其他',
  月摊后服务支出总项: '平台其他',
  其他支出总项: '平台其他',
  平台其他: '平台其他',
  库存移除: '库存损失合计',
  库存毁损: '库存损失合计',
  库存损失合计: '库存损失合计',
  内部产品及包装成本: '产品及包装成本',
  产品及包装成本: '产品及包装成本',
  内部头程成本: '头程成本',
  头程成本: '头程成本',
};

const MAIN_GROUP_BY_COLUMN: Record<string, string> = {
  // 销售与订单
  product_sales: '销售与订单',
  shipped_sales: '销售与订单',
  sales_num: '销售与订单',
  shipped_num: '销售与订单',
  order_num: '销售与订单',
  shipped_order_num: '销售与订单',
  fba_sales_num: '销售与订单',
  fbm_sales_num: '销售与订单',
  multi_channel_num: '销售与订单',
  ordered_units: '销售与订单',
  ordered_order_items: '销售与订单',
  // 流量与表现
  sessions: '流量与表现',
  page_views: '流量与表现',
  // 售后与数量
  return_num: '售后与数量',
  order_return_num: '售后与数量',
  refund_num: '售后与数量',
  fba_refund_num: '售后与数量',
  fbm_refund_num: '售后与数量',
  removal_num: '售后与数量',
  disposal_num: '售后与数量',
  reissue_num: '售后与数量',
  adj_compensation_num: '售后与数量',
  compensation_num: '售后与数量',
  cost_qty: '售后与数量',
  // 毛利与ROI
  gross_profit: '毛利与ROI',
  noncost_net: '毛利与ROI',
  // 内部成本
  purchase_cost: '内部成本',
  head_trip_cost: '内部成本',
  // 广告归因
  sp_sales: '广告归因',
  sd_sales: '广告归因',
  sb_sales: '广告归因',
  sbv_sales: '广告归因',
  sbs_sales: '广告归因',
  sp_same_sales: '广告归因',
  sp_orders: '广告归因',
  sd_orders: '广告归因',
  sb_orders: '广告归因',
  sbv_orders: '广告归因',
  sbs_orders: '广告归因',
  sp_units: '广告归因',
  sd_units: '广告归因',
  sb_units: '广告归因',
  sp_same_units: '广告归因',
  sp_impressions: '广告归因',
  sp_clicks: '广告归因',
  sd_impressions: '广告归因',
  sd_clicks: '广告归因',
  sb_impressions: '广告归因',
  sb_clicks: '广告归因',
  // 库存与排名
  fba_platform_inventory_qty: '库存与排名',
  amazon_warehouse_inventory_qty: '库存与排名',
  fba_inventory_qty: '库存与排名',
  warehouse_inventory_qty: '库存与排名',
  bsr_top: '库存与排名',
  bsr_sub: '库存与排名',
};

const MAIN_GROUP_BY_LABEL: Record<string, string> = {
  // 销售与订单
  订购销售额: '销售与订单',
  配送销售额: '销售与订单',
  销售额: '销售与订单',
  净销售额: '销售与订单',
  销售收益: '销售与订单',
  销量: '销售与订单',
  销售数量: '销售与订单',
  订购商品数: '销售与订单',
  配送商品数: '销售与订单',
  发货数量: '销售与订单',
  订单量: '销售与订单',
  订单数: '销售与订单',
  配送订单量: '销售与订单',
  发货订单数: '销售与订单',
  日均销量: '销售与订单',
  客单价: '销售与订单',
  平均售价: '销售与订单',
  测评销售额: '销售与订单',
  // 流量与表现
  流量: '流量与表现',
  会话数: '流量与表现',
  Sessions: '流量与表现',
  浏览量: '流量与表现',
  PV: '流量与表现',
  转化率: '流量与表现',
  变体销量占比: '流量与表现',
  // 售后与数量
  退货数量: '售后与数量',
  退货量: '售后与数量',
  退货率: '售后与数量',
  退款数量: '售后与数量',
  退款量: '售后与数量',
  退款率: '售后与数量',
  退款占比: '售后与数量',
  移除数量: '售后与数量',
  销毁数量: '售后与数量',
  补发数量: '售后与数量',
  赔偿调整数量: '售后与数量',
  成本计提数量: '售后与数量',
  // 毛利与ROI
  毛利润: '毛利与ROI',
  毛利率: '毛利与ROI',
  当期售出ROI: '毛利与ROI',
  当期售出运营ROI: '毛利与ROI',
  单组产品的毛利润: '毛利与ROI',
  经营投入率: '毛利与ROI',
  '经营投入率（V3）': '毛利与ROI',
  成本前净额: '毛利与ROI',
  // 内部成本
  采购成本: '内部成本',
  采购成本率: '内部成本',
  内部产品及包装成本: '内部成本',
  头程成本: '内部成本',
  头程成本率: '内部成本',
  头程费用: '内部成本',
  头程费率: '内部成本',
  内部头程成本: '内部成本',
  // 收入与费用汇总（16主类及配套费率）
  商品销售额: MAIN_FEE_SUMMARY_GROUP,
  促销折扣: MAIN_FEE_SUMMARY_GROUP,
  促销折扣率: MAIN_FEE_SUMMARY_GROUP,
  折扣费: MAIN_FEE_SUMMARY_GROUP,
  折扣费率: MAIN_FEE_SUMMARY_GROUP,
  其他收入: MAIN_FEE_SUMMARY_GROUP,
  其他收入率: MAIN_FEE_SUMMARY_GROUP,
  退款额: MAIN_FEE_SUMMARY_GROUP,
  退款额率: MAIN_FEE_SUMMARY_GROUP,
  退款金额: MAIN_FEE_SUMMARY_GROUP,
  销售税费: MAIN_FEE_SUMMARY_GROUP,
  销售税费率: MAIN_FEE_SUMMARY_GROUP,
  FBA配送费: MAIN_FEE_SUMMARY_GROUP,
  FBA配送费率: MAIN_FEE_SUMMARY_GROUP,
  配送费用: MAIN_FEE_SUMMARY_GROUP,
  配送费率: MAIN_FEE_SUMMARY_GROUP,
  平台佣金: MAIN_FEE_SUMMARY_GROUP,
  平台佣金率: MAIN_FEE_SUMMARY_GROUP,
  佣金: MAIN_FEE_SUMMARY_GROUP,
  佣金费率: MAIN_FEE_SUMMARY_GROUP,
  推广费: MAIN_FEE_SUMMARY_GROUP,
  推广费率: MAIN_FEE_SUMMARY_GROUP,
  广告费: MAIN_FEE_SUMMARY_GROUP,
  广告费率: MAIN_FEE_SUMMARY_GROUP,
  FBA仓储费: MAIN_FEE_SUMMARY_GROUP,
  FBA仓储费率: MAIN_FEE_SUMMARY_GROUP,
  仓储费: MAIN_FEE_SUMMARY_GROUP,
  仓储费率: MAIN_FEE_SUMMARY_GROUP,
  移除销毁费: MAIN_FEE_SUMMARY_GROUP,
  移除销毁费率: MAIN_FEE_SUMMARY_GROUP,
  其他库存管理费: MAIN_FEE_SUMMARY_GROUP,
  其他库存管理费率: MAIN_FEE_SUMMARY_GROUP,
  亚马逊赔偿清算: MAIN_FEE_SUMMARY_GROUP,
  亚马逊赔偿清算率: MAIN_FEE_SUMMARY_GROUP,
  退货处理费: MAIN_FEE_SUMMARY_GROUP,
  退货处理费率: MAIN_FEE_SUMMARY_GROUP,
  平台其他: MAIN_FEE_SUMMARY_GROUP,
  平台其他率: MAIN_FEE_SUMMARY_GROUP,
  库存损失合计: MAIN_FEE_SUMMARY_GROUP,
  库存损失率: MAIN_FEE_SUMMARY_GROUP,
  // 广告归因
  广告曝光量: '广告归因',
  广告点击量: '广告归因',
  广告转化率: '广告归因',
  广告点击率: '广告归因',
  广告花费: '广告归因',
  平均转化费: '广告归因',
  CPC: '广告归因',
  广告订单量: '广告归因',
  广告订单量占比: '广告归因',
  广告销售额: '广告归因',
  ACoS: '广告归因',
  ACoAS: '广告归因',
  ASoAS: '广告归因',
  ROAS: '广告归因',
  CPU: '广告归因',
  广告销量: '广告归因',
  // 库存与排名
  FBA可售库存: '库存与排名',
  FBA库存: '库存与排名',
  仓库库存: '库存与排名',
  BSR大类排名: '库存与排名',
  BSR小类排名: '库存与排名',
};

const DENOMINATOR_COLUMNS = new Set([
  'shipped_sales',
  'product_sales',
  'category_product_sales',
  'sales_num',
  'shipped_num',
  'order_num',
  'sessions',
  'page_views',
  'cost_qty',
]);

const SQL_KEYWORDS = new Set([
  'sum',
  'avg',
  'min',
  'max',
  'count',
  'coalesce',
  'nullif',
  'case',
  'when',
  'then',
  'else',
  'end',
  'and',
  'or',
  'not',
  'is',
  'null',
  'cast',
  'as',
  'numeric',
  'float',
  'double',
  'precision',
  'int',
  'integer',
  'bigint',
  'abs',
  'round',
  'distinct',
  'true',
  'false',
]);

function parseExtraObject(
  extra: string | Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!extra) return null;
  if (typeof extra === 'object') return extra;
  try {
    const parsed = JSON.parse(extra);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function extractGroupFromExtra(
  extra: string | Record<string, unknown> | null | undefined,
): string | null {
  const obj = parseExtraObject(extra);
  if (!obj) return null;
  for (const key of ['metric_group', 'column_group', 'category', 'group']) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return null;
}

/**
 * Supports PostgreSQL `COMMENT ON COLUMN` synced into Superset `description`,
 * e.g. `[主类:FBA配送费] 基础配送费` or `[分组:FBA仓储费]` or `主类：平台其他`.
 */
export function extractGroupFromDescription(
  description: string | null | undefined,
): string | null {
  if (!description) return null;
  const bracketMatch = description.match(
    /[[【]\s*(?:主类|分组|分类|group|category)\s*[:：]\s*([^\]】]+?)\s*[\]】]/i,
  );
  if (bracketMatch?.[1]?.trim()) {
    return bracketMatch[1].trim();
  }
  const lineMatch = description.match(
    /(?:^|[\n;；])\s*(?:主类|分组|分类)\s*[:：]\s*([^\n;；,，]+)/,
  );
  if (lineMatch?.[1]?.trim()) {
    return lineMatch[1].trim();
  }
  return null;
}

function extractSqlIdentifiers(expression: string | null | undefined): string[] {
  if (!expression) return [];
  const matches = expression.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
  const unique: string[] = [];
  const seen = new Set<string>();
  matches.forEach(token => {
    const lower = token.toLowerCase();
    if (!SQL_KEYWORDS.has(lower) && !seen.has(lower)) {
      seen.add(lower);
      unique.push(lower);
    }
  });
  return unique;
}

function getMetricReferencedColumns(
  metric: QueryFormMetric,
  datasetMetric?: DatasetMetricMetadata,
): string[] {
  const cols: string[] = [];
  if (typeof metric === 'string') {
    cols.push(metric.toLowerCase());
  } else {
    const colName = (metric as { column?: { column_name?: string } }).column
      ?.column_name;
    if (colName) {
      cols.push(colName.toLowerCase());
    }
    const sqlExpr = (metric as { sqlExpression?: string }).sqlExpression;
    if (sqlExpr) {
      cols.push(...extractSqlIdentifiers(sqlExpr));
    }
  }
  if (datasetMetric?.expression) {
    cols.push(...extractSqlIdentifiers(datasetMetric.expression));
  }
  return Array.from(new Set(cols));
}

function buildFolderMap(
  folders: DatasetFolderNode[] | undefined,
): { byUuid: Map<string, string>; byName: Map<string, string> } {
  const byUuid = new Map<string, string>();
  const byName = new Map<string, string>();
  if (!Array.isArray(folders)) {
    return { byUuid, byName };
  }
  const walk = (nodes: DatasetFolderNode[], folderName?: string) => {
    nodes.forEach(node => {
      if (node.type === 'folder' && node.name?.trim()) {
        walk(node.children || [], node.name.trim());
        return;
      }
      if (folderName) {
        if (node.uuid) byUuid.set(node.uuid, folderName);
        if (node.name) byName.set(node.name.toLowerCase(), folderName);
      }
      if (node.children?.length) {
        walk(node.children, folderName);
      }
    });
  };
  walk(folders);
  return { byUuid, byName };
}

function pickPrimaryColumn(columns: string[]): string[] {
  const nonDenominator = columns.filter(col => !DENOMINATOR_COLUMNS.has(col));
  return nonDenominator.length > 0 ? [...nonDenominator, ...columns] : columns;
}

export function resolveMetricGroups(
  descriptors: PivotMetricDescriptor[],
  orderedMetricIds: string[],
  options?: {
    dataset?: MetricGroupingDataset;
    columnConfig?: Record<string, Record<string, unknown>>;
  },
): ResolvedMetricGroups {
  const dataset = options?.dataset;
  const columnConfig = options?.columnConfig;

  const datasetMetricsByName = new Map<string, DatasetMetricMetadata>();
  (dataset?.metrics || []).forEach(item => {
    if (item.metric_name) {
      datasetMetricsByName.set(item.metric_name.toLowerCase(), item);
    }
  });

  const datasetColumnsByName = new Map<string, DatasetColumnMetadata>();
  (dataset?.columns || []).forEach(col => {
    const key = (col.column_name || col.name || '').toLowerCase();
    if (key) {
      datasetColumnsByName.set(key, col);
    }
  });

  const folderMap = buildFolderMap(dataset?.folders);

  const tableName = (
    dataset?.table_name ||
    dataset?.datasource_name ||
    ''
  ).toLowerCase();

  // Detect whether this chart is a fee-detail table (子类表) vs main table (主类表).
  const detailOnlyHits = descriptors.filter(descriptor => {
    const dm =
      typeof descriptor.metric === 'string'
        ? datasetMetricsByName.get(descriptor.metric.toLowerCase())
        : undefined;
    const refCols = getMetricReferencedColumns(descriptor.metric, dm);
    const hasDetailCol = refCols.some(
      col =>
        col in DETAIL_FEE_CATEGORY_BY_COLUMN &&
        !(col in MAIN_GROUP_BY_COLUMN) &&
        !col.startsWith('category_'),
    );
    const hasDetailLabel =
      descriptor.label in DETAIL_FEE_CATEGORY_BY_LABEL &&
      !(descriptor.label in MAIN_GROUP_BY_LABEL);
    return hasDetailCol || hasDetailLabel;
  }).length;

  const isDetailTable =
    tableName.includes('fee_detail') ||
    tableName.includes('明细') ||
    tableName.includes('细节') ||
    detailOnlyHits >= 5;

  const groupByMetricId: Record<string, string> = {};
  const dynamicGroupNames: string[] = [];
  let matchedCount = 0;

  descriptors.forEach(descriptor => {
    const metricName =
      typeof descriptor.metric === 'string'
        ? descriptor.metric.toLowerCase()
        : '';
    const datasetMetric = metricName
      ? datasetMetricsByName.get(metricName)
      : undefined;
    const refCols = pickPrimaryColumn(
      getMetricReferencedColumns(descriptor.metric, datasetMetric),
    );

    // 1. Explicit metadata priority (auto-updating without frontend deploy)
    let resolved: string | null =
      (typeof columnConfig?.[descriptor.label]?.metric_group === 'string'
        ? String(columnConfig[descriptor.label].metric_group).trim()
        : null) ||
      (typeof columnConfig?.[descriptor.id]?.metric_group === 'string'
        ? String(columnConfig[descriptor.id].metric_group).trim()
        : null) ||
      extractGroupFromExtra(datasetMetric?.extra) ||
      extractGroupFromDescription(datasetMetric?.description) ||
      (datasetMetric?.uuid ? folderMap.byUuid.get(datasetMetric.uuid) || null : null) ||
      (metricName ? folderMap.byName.get(metricName) || null : null);

    if (!resolved) {
      for (const col of refCols) {
        const colMeta = datasetColumnsByName.get(col);
        if (!colMeta) continue;
        const fromCol =
          extractGroupFromExtra(colMeta.extra) ||
          extractGroupFromDescription(colMeta.description) ||
          folderMap.byName.get(col) ||
          null;
        if (fromCol) {
          resolved = fromCol;
          break;
        }
      }
    }

    // 2. Auto-detect newly added `category_*` columns (and their ratios)
    if (!resolved) {
      const categoryCol = refCols.find(col => col.startsWith('category_'));
      if (categoryCol) {
        resolved = isDetailTable
          ? CATEGORY_COLUMN_LABELS[categoryCol] || MAIN_FEE_SUMMARY_GROUP
          : MAIN_FEE_SUMMARY_GROUP;
      }
    }

    // 3. Authoritative built-in dictionary fallback
    if (!resolved) {
      if (isDetailTable) {
        for (const col of refCols) {
          if (DETAIL_FEE_CATEGORY_BY_COLUMN[col]) {
            resolved = DETAIL_FEE_CATEGORY_BY_COLUMN[col];
            break;
          }
          if (CATEGORY_COLUMN_LABELS[col]) {
            resolved = CATEGORY_COLUMN_LABELS[col];
            break;
          }
        }
        if (!resolved && DETAIL_FEE_CATEGORY_BY_LABEL[descriptor.label]) {
          resolved = DETAIL_FEE_CATEGORY_BY_LABEL[descriptor.label];
        }
      } else {
        for (const col of refCols) {
          if (MAIN_GROUP_BY_COLUMN[col]) {
            resolved = MAIN_GROUP_BY_COLUMN[col];
            break;
          }
        }
        if (!resolved && MAIN_GROUP_BY_LABEL[descriptor.label]) {
          resolved = MAIN_GROUP_BY_LABEL[descriptor.label];
        }
        // Fallback: if a detail-only column appears on a main-like chart, group under fee summary.
        if (!resolved) {
          const matchedDetail =
            refCols.some(col => col in DETAIL_FEE_CATEGORY_BY_COLUMN) ||
            descriptor.label in DETAIL_FEE_CATEGORY_BY_LABEL;
          if (matchedDetail) {
            resolved = MAIN_FEE_SUMMARY_GROUP;
          }
        }
      }
    }

    if (resolved) {
      matchedCount += 1;
      groupByMetricId[descriptor.id] = resolved;
      if (!dynamicGroupNames.includes(resolved)) {
        dynamicGroupNames.push(resolved);
      }
    } else {
      groupByMetricId[descriptor.id] = OTHER_GROUP_LABEL;
    }
  });

  // 4. Graceful flat fallback for generic dashboards (no business metric matched)
  if (matchedCount === 0) {
    const flatGroupMap: Record<string, string> = {};
    descriptors.forEach(descriptor => {
      flatGroupMap[descriptor.id] = UNGROUPED_KEY;
    });
    return {
      isGrouped: false,
      isDetailTable: false,
      groupByMetricId: flatGroupMap,
      defaultGroupOrder: [UNGROUPED_KEY],
      sections: [
        {
          key: UNGROUPED_KEY,
          label: '全部字段',
          metricIds: orderedMetricIds.filter(id => id in flatGroupMap),
        },
      ],
    };
  }

  const baseOrder: readonly string[] = isDetailTable
    ? DETAIL_GROUP_ORDER
    : MAIN_GROUP_ORDER;
  const defaultGroupOrder = [
    ...baseOrder.filter(name => name !== OTHER_GROUP_LABEL),
    ...dynamicGroupNames.filter(
      name => !baseOrder.includes(name) && name !== OTHER_GROUP_LABEL,
    ),
    OTHER_GROUP_LABEL,
  ];

  const sections = buildGroupedMetricSections(
    orderedMetricIds,
    groupByMetricId,
    defaultGroupOrder,
  );

  return {
    isGrouped: true,
    isDetailTable,
    groupByMetricId,
    defaultGroupOrder,
    sections,
  };
}

/**
 * Projects a flat `orderedMetricIds` list into group sections while preserving:
 * - group order by first appearance in `orderedMetricIds` (smooth legacy migration),
 * - metric relative order within each group.
 */
export function buildGroupedMetricSections(
  orderedMetricIds: string[],
  groupByMetricId: Record<string, string>,
  defaultGroupOrder: string[],
): MetricGroupSection[] {
  const buckets = new Map<string, string[]>();
  const seenGroupOrder: string[] = [];

  orderedMetricIds.forEach(metricId => {
    const groupKey = groupByMetricId[metricId] || OTHER_GROUP_LABEL;
    if (!buckets.has(groupKey)) {
      buckets.set(groupKey, []);
      seenGroupOrder.push(groupKey);
    }
    buckets.get(groupKey)!.push(metricId);
  });

  const orderedGroupKeys = [
    ...seenGroupOrder,
    ...defaultGroupOrder.filter(key => buckets.has(key) && !seenGroupOrder.includes(key)),
  ];

  return orderedGroupKeys.map(key => ({
    key,
    label: key === UNGROUPED_KEY ? '全部字段' : key,
    metricIds: buckets.get(key) || [],
  }));
}

export function flattenGroupedMetricSections(
  sections: MetricGroupSection[],
): string[] {
  return sections.flatMap(section => section.metricIds);
}

export function reorderMetricGroups(
  sections: MetricGroupSection[],
  activeGroupKey: string,
  overGroupKey: string,
): MetricGroupSection[] {
  if (activeGroupKey === overGroupKey) return sections;
  const oldIndex = sections.findIndex(section => section.key === activeGroupKey);
  const newIndex = sections.findIndex(section => section.key === overGroupKey);
  if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return sections;
  const next = [...sections];
  const [moved] = next.splice(oldIndex, 1);
  next.splice(newIndex, 0, moved);
  return next;
}

export function reorderMetricWithinGroup(
  sections: MetricGroupSection[],
  groupKey: string,
  activeMetricId: string,
  overMetricId: string,
): MetricGroupSection[] {
  if (activeMetricId === overMetricId) return sections;
  return sections.map(section => {
    if (section.key !== groupKey) return section;
    const oldIndex = section.metricIds.indexOf(activeMetricId);
    const newIndex = section.metricIds.indexOf(overMetricId);
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) {
      return section;
    }
    const nextIds = [...section.metricIds];
    const [moved] = nextIds.splice(oldIndex, 1);
    nextIds.splice(newIndex, 0, moved);
    return { ...section, metricIds: nextIds };
  });
}
