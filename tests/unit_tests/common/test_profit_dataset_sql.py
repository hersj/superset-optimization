# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements. See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership. The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License. You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied. See the License for the
# specific language governing permissions and limitations
# under the License.
from pathlib import Path

import sqlalchemy as sa
from jinja2 import Environment


def test_inventory_dataset_preserves_publication_null_zero_and_fee_version():
    source = (
        Path(__file__).parents[3] / "docker/upgrade-preview/profit-daily-dataset.sql"
    ).read_text()
    period = "biz_day >= '2026-11-01' AND biz_day < '2026-11-04'"
    statement = (
        Environment(autoescape=False)  # noqa: S701 -- SQL literals must stay unescaped.
        .from_string(source)
        .render(
            metrics=["inventory_removal_num"],
            from_dttm="2026-11-01",
            to_dttm="2026-11-04",
            get_time_filter=lambda *args, **kwargs: period,
        )
    )
    with sa.create_engine("sqlite://").connect() as c:
        c.exec_driver_sql("ATTACH DATABASE ':memory:' AS public")
        c.exec_driver_sql(
            """CREATE TABLE public.profit_dws_daily_v3_usd (biz_day TEXT,shop_id
            TEXT,commodity_sku TEXT,asin TEXT,source_run_id TEXT)"""
        )
        c.exec_driver_sql(
            """INSERT INTO public.profit_dws_daily_v3_usd VALUES
            ('2026-11-01','S','sku','asin','current'),('2026-11-02','S','sku','asin','current'),('2026-11-03','S','sku','asin','current')"""
        )
        c.exec_driver_sql(
            """CREATE TABLE public.profit_dws_daily_v3_fee_detail_usd (biz_day
            TEXT,shop_id TEXT,commodity_sku TEXT,asin TEXT,source_run_id
            TEXT,cpc_cost_diff INTEGER)"""
        )
        c.exec_driver_sql(
            """INSERT INTO public.profit_dws_daily_v3_fee_detail_usd VALUES
            ('2026-11-01','S','sku','asin','current',7),('2026-11-02','S','sku','asin','old',99)"""
        )
        c.exec_driver_sql(
            """CREATE TABLE public.profit_v3_inventory_published_days (biz_day
            TEXT,shop_id TEXT,published BOOLEAN)"""
        )
        c.exec_driver_sql(
            """INSERT INTO public.profit_v3_inventory_published_days VALUES
            ('2026-11-01','S',true),('2026-11-02','S',true),('2026-11-03','S',false)"""
        )
        c.exec_driver_sql(
            """CREATE TABLE public.profit_v3_inventory_quantity_read (biz_day
            TEXT,shop_id TEXT,commodity_sku TEXT,asin TEXT,inventory_removal_num
            INTEGER,inventory_count_in_num INTEGER,inventory_count_out_num
            INTEGER,inventory_diff_in_num INTEGER,inventory_diff_out_num INTEGER)"""
        )
        c.exec_driver_sql(
            """INSERT INTO public.profit_v3_inventory_quantity_read VALUES
            ('2026-11-01','S','sku','asin',5,1,2,3,4),('2026-11-03','S','sku','asin',99,1,2,3,4)"""
        )
        rows = list(c.exec_driver_sql(statement + " ORDER BY main.biz_day").mappings())
    assert [r["inventory_removal_num"] for r in rows] == [5, 0, None]
    assert [r["inventory_damage_net_num"] for r in rows] == [2, 0, None]
    assert [r["cpc_cost_diff"] for r in rows] == [7, None, None]
