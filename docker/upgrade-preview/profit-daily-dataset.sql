-- Licensed to the Apache Software Foundation (ASF) under one
-- or more contributor license agreements.  See the NOTICE file
-- distributed with this work for additional information
-- regarding copyright ownership.  The ASF licenses this file
-- to you under the Apache License, Version 2.0 (the
-- "License"); you may not use this file except in compliance
-- with the License.  You may obtain a copy of the License at
--
--   http://www.apache.org/licenses/LICENSE-2.0
--
-- Unless required by applicable law or agreed to in writing,
-- software distributed under the License is distributed on an
-- "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
-- KIND, either express or implied.  See the License for the
-- specific language governing permissions and limitations
-- under the License.
{% set inventory_refs = ((metrics | default([], true)) + (columns | default([], true)) + (groupby | default([], true)) + (filter | default([], true))) | tojson %}
{% set need = namespace(inv=false) %}
{% for name in ['inventory_removal_num', 'inventory_count_in_num', 'inventory_count_out_num', 'inventory_diff_in_num', 'inventory_diff_out_num', 'inventory_damage_net_num'] %}
{% if name in inventory_refs %}{% set need.inv = true %}{% endif %}{% endfor %}
{% set need_fee = 'cpc_cost_diff' in inventory_refs %}
{% set bounded = need.inv or need_fee %}
{% set dates = from_dttm and to_dttm %}
{% if bounded or dates %}
{% set period = get_time_filter('biz_day', remove_filter=bounded, as_predicate=True, require_bounded=true) %}
{% endif %}
SELECT main.*,
{% if need.inv or dates %}
CASE WHEN proof.published THEN CASE WHEN inv.shop_id IS NULL THEN CAST(0 AS BIGINT) ELSE inv."inventory_removal_num" END END AS "inventory_removal_num",
CASE WHEN proof.published THEN CASE WHEN inv.shop_id IS NULL THEN CAST(0 AS BIGINT) ELSE inv."inventory_count_in_num" END END AS "inventory_count_in_num",
CASE WHEN proof.published THEN CASE WHEN inv.shop_id IS NULL THEN CAST(0 AS BIGINT) ELSE inv."inventory_count_out_num" END END AS "inventory_count_out_num",
CASE WHEN proof.published THEN CASE WHEN inv.shop_id IS NULL THEN CAST(0 AS BIGINT) ELSE inv."inventory_diff_in_num" END END AS "inventory_diff_in_num",
CASE WHEN proof.published THEN CASE WHEN inv.shop_id IS NULL THEN CAST(0 AS BIGINT) ELSE inv."inventory_diff_out_num" END END AS "inventory_diff_out_num",
CASE WHEN proof.published THEN CASE WHEN inv.shop_id IS NULL THEN CAST(0 AS BIGINT) ELSE inv.inventory_count_out_num-inv.inventory_count_in_num+inv.inventory_diff_out_num-inv.inventory_diff_in_num END END AS "inventory_damage_net_num"{% else %}
CAST(NULL AS BIGINT) AS "inventory_removal_num",
CAST(NULL AS BIGINT) AS "inventory_count_in_num",
CAST(NULL AS BIGINT) AS "inventory_count_out_num",
CAST(NULL AS BIGINT) AS "inventory_diff_in_num",
CAST(NULL AS BIGINT) AS "inventory_diff_out_num",
CAST(NULL AS BIGINT) AS "inventory_damage_net_num"{% endif %},
{% if bounded or dates %}fees.cpc_cost_diff{% else %}
(SELECT fees.cpc_cost_diff FROM public.profit_dws_daily_v3_fee_detail_usd fees WHERE (fees.biz_day,fees.shop_id,fees.commodity_sku,fees.asin,fees.source_run_id)=(main.biz_day,main.shop_id,main.commodity_sku,main.asin,main.source_run_id)) AS cpc_cost_diff{% endif %}
FROM (SELECT * FROM public.profit_dws_daily_v3_usd{% if bounded or dates %} WHERE {{ period }}{% endif %}) main
{% if bounded or dates %}
LEFT JOIN (SELECT biz_day,shop_id,commodity_sku,asin,source_run_id,cpc_cost_diff FROM public.profit_dws_daily_v3_fee_detail_usd WHERE {{ period }} AND cpc_cost_diff IS NOT NULL) fees USING (biz_day,shop_id,commodity_sku,asin,source_run_id)
{% endif %}
{% if need.inv or dates %}
LEFT JOIN (SELECT * FROM public.profit_v3_inventory_published_days WHERE {{ period }}) proof USING (biz_day,shop_id)
LEFT JOIN public.profit_v3_inventory_quantity_read inv
ON (inv.biz_day,inv.shop_id,inv.asin,inv.commodity_sku)=(main.biz_day,main.shop_id,main.asin,main.commodity_sku) AND proof.published
{% endif %}
