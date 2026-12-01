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

/**
 * Fallback Chinese labels for standard Sellerfox business dimensions.
 * Dataset `verbose_name` and chart `customColumnName` always take precedence.
 */
export const DIMENSION_CHINESE_LABELS: Record<string, string> = {
  biz_day: '业务日',
  biz_month: '业务月',
  shop_id: '店铺ID',
  shop_name: '店铺',
  marketplace: '站点',
  marketplace_id: '站点ID',
  country: '国家',
  sku: '卖家SKU',
  commodity_sku: '商品SKU',
  kk_sku: 'KK编码',
  asin: 'ASIN',
  department_label: '项目部',
  main_pl: '主营PL',
  main_pf: '主营PF',
  main_spu: '主营SPU',
  lt: 'LT',
  grade: '分级',
  grade_state: '分级状态',
  variant_role: '变体角色',
  variant_num: '变体编号',
  developer_user: '开发人员',
  operator_engineer_name: '运营负责人',
  operator_user_names: '运营人员',
  listing_open_time: '上架时间',
  currency: '币种',
  source_currency: '原币种',
};

export function resolveDimensionChineseLabel(
  columnName: string,
  options?: {
    customLabels?: Record<string, string | undefined>;
    verboseName?: string | null;
    verboseMap?: Record<string, string>;
    columnConfig?: Record<string, Record<string, unknown>>;
  },
): string {
  const customAlias = options?.customLabels?.[columnName]?.trim();
  if (customAlias) {
    return customAlias;
  }

  const trimmedVerbose = options?.verboseName?.trim();
  if (trimmedVerbose && trimmedVerbose !== columnName) {
    return trimmedVerbose;
  }

  const customName = options?.columnConfig?.[columnName]?.customColumnName;
  if (typeof customName === 'string' && customName.trim()) {
    return customName.trim();
  }

  const mappedVerbose = options?.verboseMap?.[columnName]?.trim();
  if (mappedVerbose && mappedVerbose !== columnName) {
    return mappedVerbose;
  }

  const normalized = columnName.trim().toLowerCase();
  return (
    DIMENSION_CHINESE_LABELS[columnName] ||
    DIMENSION_CHINESE_LABELS[normalized] ||
    trimmedVerbose ||
    columnName
  );
}
