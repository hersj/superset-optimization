# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.

from datetime import datetime
from unittest.mock import MagicMock

import pytest
from flask import g
from sqlalchemy import bindparam, literal_column, or_, text
from sqlalchemy.dialects.postgresql import dialect as postgresql_dialect

from superset.commands.dashboard.cascade_filter_options import (
    clear_cascade_filter_options_cache,
    GetCascadeFilterOptionsCommand,
)


class FakeRows(list):
    def mappings(self):
        return self

    def all(self):
        return list(self)


def setup_function():
    clear_cascade_filter_options_cache()


def test_calculated_columns_are_resolved_for_options_search_and_parent_filters():
    expression = (
        "jsonb_build_array(commodity_sku::text, shop_id::text, asin::text)::text"
    )
    identity = MagicMock(column_name="v3_sku_identity", expression=expression)
    identity.get_sqla_col.return_value = literal_column(expression).label(
        "v3_sku_identity"
    )
    dataset = MagicMock(schema="public", table_name="profit_dws_daily_v3_usd")
    dataset.columns = [identity]
    dataset.main_dttm_col = "biz_day"
    command = GetCascadeFilterOptionsCommand(
        87,
        184,
        ["v3_sku_identity", "shop_name"],
        applied_filters={"v3_sku_identity": ['["sku", "shop", "asin"]']},
        search={"column": "v3_sku_identity", "value": "sku%_"},
    )
    command._get_dashboard_filter_metadata = MagicMock(
        return_value={
            "parent_columns_by_column": {"shop_name": ["v3_sku_identity"]},
        }
    )
    statement, params = command._build_statement(
        dataset, datetime(2026, 10, 1), datetime(2026, 11, 1), ["(shop_id = 42)"]
    )
    sql = str(statement)
    assert 'to_jsonb("v3_sku_identity")' not in sql
    assert f"to_jsonb(({expression}))" in sql
    assert f"CAST(({expression}) AS TEXT) ILIKE :search" in sql
    assert f"({expression}) IN " in sql
    assert sql.count("(shop_id = 42)") == 2
    assert params["search"] == r"%sku\%\_%"
    assert params["column_1_parent_0_values"] == ['["sku", "shop", "asin"]']
    assert identity.get_sqla_col.call_count == 2
    identity.get_sqla_col.assert_called_with(
        template_processor=dataset.get_template_processor.return_value
    )


def test_profit_batch_reads_authorized_time_ranges_once_before_option_filters():
    command = GetCascadeFilterOptionsCommand(
        86,
        184,
        ["country", "lt"],
        applied_filters={"department_label": ["D1"]},
        time_ranges=["2026-09-01 : 2026-09-08", "2026-11-01 : 2026-11-08"],
        time_column="biz_day",
        limit=3,
    )
    command._filter_metadata = {
        "time_columns": {"biz_day"},
        "parent_columns_by_column": {"country": [], "lt": ["department_label"]},
    }
    dataset = MagicMock(schema="public", table_name="profit_dws_daily_v3_usd")
    statement, params = command._build_statement(dataset, None, None, ["(shop_id = 42)"])
    scope, options = str(statement).split("SELECT __column, __value", 1)
    assert 'SELECT "country", "department_label", "lt" FROM' in scope
    assert scope.count('FROM "public"."profit_dws_daily_v3_usd"') == 1
    assert "(shop_id = 42) AND ((" in scope
    assert ':range_0_until) OR ("biz_day" >= :range_1_since' in scope
    assert "profit_dws_daily_v3_usd" not in options
    assert options.count("FROM cascade_source") == 2
    assert '"department_label" IN' not in options.split("UNION ALL")[0]
    assert '"department_label" IN' in options.split("UNION ALL")[1]
    assert params["column_1_parent_0_values"] == ["D1"]
    assert params["limit_0"] == params["limit_1"] == 3


def test_point_cascade_compiles_union_in_every_column_with_rls():
    command = GetCascadeFilterOptionsCommand(
        44,
        98,
        ["shop", "country"],
        time_range="2025-04-27 : 2026-07-12",
        time_ranges=["2025-04-27 : 2025-05-04", "2026-07-05 : 2026-07-12"],
        time_column="event_date",
    )
    dataset = MagicMock(schema="public", table_name="point_events", catalog=None)
    # 精确传递绑定列，不借用数据集可能不同的 main_dttm_col。
    dataset.main_dttm_col = "wrong_date"
    metadata = {
        "columns": ["shop", "country"],
        "parent_columns_by_column": {"shop": [], "country": []},
        "time_columns": {"event_date"},
    }
    command._get_dashboard_filter_metadata = MagicMock(return_value=metadata)
    statement, params = command._build_statement(dataset, None, None, ["(shop = 42)"])
    sql = str(statement)
    scope, options = sql.split("SELECT __column, __value", 1)
    assert 'WITH cascade_source AS MATERIALIZED' in scope
    assert scope.count('FROM "public"."point_events"') == 1
    assert scope.count("range_0_since") == 1 and scope.count("range_1_since") == 1
    assert scope.count("(shop = 42)") == 1
    assert "point_events" not in options
    assert options.count("FROM cascade_source") == 2
    assert "wrong_date" not in sql
    assert params["range_0_until"] == datetime(2025, 5, 4)
    assert params["range_1_since"] == datetime(2026, 7, 5)


@pytest.mark.parametrize(
    "ranges,column,envelope",
    [
        ([], "event_date", "No filter"),
        ({}, "event_date", "2026-01-01 : 2026-02-01"),
        (["2026-01-01 : 2026-02-01"], "unbound", "2026-01-01 : 2026-02-01"),
        (["2026-01-01 : 2026-02-01"], "event_date", "2025-01-01 : 2026-02-01"),
    ],
)
def test_point_cascade_rejects_invalid_binding_or_envelope(ranges, column, envelope):
    command = GetCascadeFilterOptionsCommand(
        44, 98, ["shop"], time_ranges=ranges, time_column=column, time_range=envelope
    )
    command._get_dashboard_filter_metadata = MagicMock(
        return_value={"time_columns": {"event_date"}}
    )
    with pytest.raises(ValueError):
        command._resolve_time_range()


def test_activate_request_identity_keeps_session_user_without_jwt(app, mocker):
    session_user = object()
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.verify_jwt_in_request",
        return_value=None,
    )

    with app.test_request_context("/"):
        g.user = session_user
        GetCascadeFilterOptionsCommand(44, 98, ["country"])._activate_request_identity()

        assert g.user is session_user


def test_activate_request_identity_uses_verified_jwt_user(app, mocker):
    verified_user = object()
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.verify_jwt_in_request",
        return_value=("header", "claims"),
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.jwt_current_user",
        new=verified_user,
    )

    with app.test_request_context("/"):
        g.user = object()
        GetCascadeFilterOptionsCommand(44, 98, ["country"])._activate_request_identity()

        assert g.user is verified_user


def test_valid_jwt_identity_reaches_rls_and_bypasses_shared_cache(app, mocker):
    fake_engine = MagicMock()
    fake_engine.dialect = postgresql_dialect()
    fake_engine.execute.return_value = FakeRows(
        [{"__column": "country", "__value": "US"}]
    )
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine
    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_daily_v2"
    fake_dataset.main_dttm_col = "earliest_ship_date"
    verified_user = object()
    observed_users = []

    def get_rls_filters():
        observed_users.append(g.user)
        return [text('"shop_id" = 42')]

    fake_dataset.get_sqla_row_level_filters.side_effect = get_rls_filters
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["country"],
            "parent_columns_by_column": {"country": []},
        },
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.verify_jwt_in_request",
        return_value=("header", "claims"),
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.jwt_current_user",
        new=verified_user,
    )
    cached_get = mocker.patch(
        "superset.commands.dashboard.cascade_filter_options._get_cached_options"
    )
    cached_set = mocker.patch(
        "superset.commands.dashboard.cascade_filter_options._set_cached_options"
    )

    with app.test_request_context("/"):
        GetCascadeFilterOptionsCommand(44, 98, ["country"]).run()

    assert observed_users == [verified_user]
    assert 'AND ("shop_id" = 42)' in str(fake_engine.execute.call_args.args[0])
    cached_get.assert_not_called()
    cached_set.assert_not_called()


def test_invalid_jwt_fails_before_cascade_query(app, mocker):
    fake_engine = MagicMock()
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine
    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["country"],
            "parent_columns_by_column": {"country": []},
        },
    )
    jwt_error = RuntimeError("invalid JWT")
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.verify_jwt_in_request",
        side_effect=jwt_error,
    )

    with app.test_request_context("/"):
        with pytest.raises(RuntimeError, match="invalid JWT"):
            GetCascadeFilterOptionsCommand(44, 98, ["country"]).run()

    fake_engine.execute.assert_not_called()


def test_cascade_filter_options_queries_each_column_with_parent_filters(mocker):
    fake_engine = MagicMock()
    fake_engine.execute.return_value = FakeRows(
        [
            {"__column": "country", "__value": "US"},
            {"__column": "shop_name", "__value": "Shop A"},
        ]
    )
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_daily_v2"
    fake_dataset.main_dttm_col = "earliest_ship_date"

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.get_since_until_from_time_range",
        return_value=(datetime(2026, 1, 1), datetime(2027, 1, 1)),
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": [
                "department_label",
                "country",
                "shop_name",
                "main_pf",
                "main_spu",
                "lt",
                "grade",
                "kk_sku",
            ],
            "parent_columns_by_column": {
                "department_label": [],
                "country": ["department_label"],
                "shop_name": ["department_label", "country"],
                "main_pf": ["department_label", "country", "shop_name"],
                "main_spu": [
                    "department_label",
                    "country",
                    "shop_name",
                    "main_pf",
                ],
                "lt": [
                    "department_label",
                    "country",
                    "shop_name",
                    "main_pf",
                    "main_spu",
                ],
                "grade": [
                    "department_label",
                    "country",
                    "shop_name",
                    "main_pf",
                    "main_spu",
                    "lt",
                ],
                "kk_sku": [
                    "department_label",
                    "country",
                    "shop_name",
                    "main_pf",
                    "main_spu",
                    "lt",
                    "grade",
                ],
            },
        },
    )

    result = GetCascadeFilterOptionsCommand(
        dashboard_id=44,
        dataset_id=98,
        columns=["country", "shop_name"],
        applied_filters={
            "department_label": ["D1"],
            "country": ["US"],
            "shop_name": ["Shop A"],
        },
        time_range="Current year",
    ).run()

    assert result == {
        "country": {
            "colnames": ["country"],
            "coltypes": [1],
            "data": [{"country": "US"}],
            "rowcount": 1,
        },
        "shop_name": {
            "colnames": ["shop_name"],
            "coltypes": [1],
            "data": [{"shop_name": "Shop A"}],
            "rowcount": 1,
        },
    }

    assert fake_engine.execute.call_count == 1
    params = fake_engine.execute.call_args.args[1]
    sql = str(fake_engine.execute.call_args.args[0])

    assert '"department_label" IN' in sql
    assert '"country" IN' in sql
    assert '"shop_name" IN' not in sql
    assert '"earliest_ship_date" >= :since' in sql
    assert '"earliest_ship_date" < :until' in sql
    assert ["D1"] in params.values()
    assert ["US"] in params.values()
    assert params["since"] == datetime(2026, 1, 1)
    assert params["until"] == datetime(2027, 1, 1)


def test_cascade_filter_options_does_not_apply_implicit_time_filter_when_time_range_is_missing(
    mocker,
):
    fake_engine = MagicMock()
    fake_engine.execute.return_value = FakeRows(
        [{"__column": "department_label", "__value": "大EU部"}]
    )
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = "sellfox_prod"
    fake_dataset.schema = "public"
    fake_dataset.table_name = "product_base"
    fake_dataset.main_dttm_col = "created_at"

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.get_since_until_from_time_range",
        return_value=(None, datetime(2026, 7, 8)),
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["department_label"],
            "parent_columns_by_column": {"department_label": []},
        },
    )

    result = GetCascadeFilterOptionsCommand(
        dashboard_id=55,
        dataset_id=109,
        columns=["department_label"],
    ).run()

    sql = str(fake_engine.execute.call_args.args[0])

    assert result["department_label"]["data"] == [{"department_label": "大EU部"}]
    assert '"created_at" < :until' not in sql
    assert '"created_at" >= :since' not in sql


def test_cascade_filter_options_executes_one_statement_for_multiple_columns(mocker):
    fake_engine = MagicMock()
    fake_engine.execute.return_value = FakeRows(
        [
            {"__column": "country", "__value": "US"},
            {"__column": "shop_name", "__value": "Shop A"},
        ]
    )
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_daily_v2"
    fake_dataset.main_dttm_col = "earliest_ship_date"

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.get_since_until_from_time_range",
        return_value=(None, None),
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["department_label", "country", "shop_name"],
            "parent_columns_by_column": {
                "department_label": [],
                "country": ["department_label"],
                "shop_name": ["department_label", "country"],
            },
        },
    )

    result = GetCascadeFilterOptionsCommand(
        dashboard_id=44,
        dataset_id=98,
        columns=["country", "shop_name"],
        applied_filters={
            "department_label": ["D1"],
            "country": ["US"],
        },
    ).run()

    assert fake_engine.execute.call_count == 1
    assert result["country"]["data"] == [{"country": "US"}]
    assert result["shop_name"]["data"] == [{"shop_name": "Shop A"}]


def test_cascade_filter_options_rejects_out_of_scope_dashboard():
    command = GetCascadeFilterOptionsCommand(
        dashboard_id=43,
        dataset_id=98,
        columns=["country"],
        applied_filters={},
    )

    try:
        command._filter_metadata = {
            "columns": [],
            "parent_columns_by_column": {},
        }
        command.run()
    except ValueError as ex:
        assert "Unsupported dashboard/dataset cascade context" in str(ex)
    else:
        raise AssertionError("expected ValueError")


def test_cascade_filter_options_rejects_out_of_scope_dataset(mocker):
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": [],
            "parent_columns_by_column": {},
        },
    )
    command = GetCascadeFilterOptionsCommand(
        dashboard_id=43,
        dataset_id=98,
        columns=["country"],
        applied_filters={},
    )

    try:
        command.run()
    except ValueError as ex:
        assert "Unsupported dashboard/dataset cascade context" in str(ex)
    else:
        raise AssertionError("expected ValueError")


def test_cascade_filter_options_supports_kk_sku_with_full_parent_chain(mocker):
    fake_engine = MagicMock()
    fake_engine.execute.return_value = FakeRows(
        [{"__column": "kk_sku", "__value": "KK-001"}]
    )
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_daily_v2"
    fake_dataset.main_dttm_col = "earliest_ship_date"

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.get_since_until_from_time_range",
        return_value=(None, None),
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": [
                "department_label",
                "country",
                "shop_name",
                "main_pf",
                "main_spu",
                "lt",
                "grade",
                "kk_sku",
            ],
            "parent_columns_by_column": {
                "kk_sku": [
                    "department_label",
                    "country",
                    "shop_name",
                    "main_pf",
                    "main_spu",
                    "lt",
                    "grade",
                ],
            },
        },
    )

    result = GetCascadeFilterOptionsCommand(
        dashboard_id=44,
        dataset_id=98,
        columns=["kk_sku"],
        applied_filters={
            "department_label": ["D1"],
            "country": ["US"],
            "shop_name": ["Shop A"],
            "main_pf": ["PF1"],
            "main_spu": ["SPU1"],
            "lt": ["LT1"],
            "grade": ["A"],
            "kk_sku": ["KK-001"],
        },
    ).run()

    assert result["kk_sku"]["data"] == [{"kk_sku": "KK-001"}]

    sql = str(fake_engine.execute.call_args.args[0])
    params = fake_engine.execute.call_args.args[1]
    for parent_column in [
        "department_label",
        "country",
        "shop_name",
        "main_pf",
        "main_spu",
        "lt",
        "grade",
    ]:
        assert f'"{parent_column}" IN' in sql
        assert [
            {
                "department_label": "D1",
                "country": "US",
                "shop_name": "Shop A",
                "main_pf": "PF1",
                "main_spu": "SPU1",
                "lt": "LT1",
                "grade": "A",
            }[parent_column]
        ] in params.values()
    assert '"kk_sku" IN' not in sql


def test_cascade_filter_options_rejects_kk_sku_when_dashboard_has_no_kk_sku(
    mocker,
):
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": [
                "department_label",
                "country",
                "shop_name",
                "main_pf",
                "main_spu",
                "lt",
                "grade",
            ],
            "parent_columns_by_column": {},
        },
    )
    command = GetCascadeFilterOptionsCommand(
        dashboard_id=51,
        dataset_id=98,
        columns=["kk_sku"],
        applied_filters={},
    )

    try:
        command.run()
    except ValueError as ex:
        assert "Unsupported columns" in str(ex)
        assert "kk_sku" in str(ex)
    else:
        raise AssertionError("expected ValueError")


def test_cascade_filter_options_supports_dashboard_metadata_columns(mocker):
    fake_engine = MagicMock()
    fake_engine.execute.return_value = FakeRows(
        [{"__column": "店铺名称", "__value": "Shop A"}]
    )
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_monthly_v2_zh"
    fake_dataset.main_dttm_col = "月开始日期"

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.get_since_until_from_time_range",
        return_value=(datetime(2026, 6, 1), datetime(2026, 7, 1)),
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["年月", "事业部", "店铺名称"],
            "parent_columns_by_column": {
                "年月": [],
                "事业部": ["年月"],
                "店铺名称": ["年月", "事业部"],
            },
        },
    )

    result = GetCascadeFilterOptionsCommand(
        dashboard_id=43,
        dataset_id=95,
        columns=["店铺名称"],
        applied_filters={"年月": ["2026-06"], "事业部": ["D1"]},
        time_range="2026-06-01 : 2026-07-01",
    ).run()

    sql = str(fake_engine.execute.call_args.args[0])
    params = fake_engine.execute.call_args.args[1]

    assert result["店铺名称"]["data"] == [{"店铺名称": "Shop A"}]
    assert '"public"."profit_dws_monthly_v2_zh"' in sql
    assert '"年月" IN' in sql
    assert '"事业部" IN' in sql
    assert '"店铺名称" IN' not in sql
    assert '"月开始日期" >= :since' in sql
    assert ["2026-06"] in params.values()
    assert ["D1"] in params.values()


def test_cascade_filter_options_rejects_columns_not_declared_on_dashboard(mocker):
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["事业部"],
            "parent_columns_by_column": {"事业部": []},
        },
    )

    command = GetCascadeFilterOptionsCommand(
        dashboard_id=43,
        dataset_id=95,
        columns=["不存在字段"],
        applied_filters={},
    )

    with pytest.raises(ValueError, match="Unsupported columns"):
        command.run()


def test_cascade_filter_options_reuses_identical_request_cache(mocker):
    fake_engine = MagicMock()
    fake_engine.execute.return_value = FakeRows(
        [{"__column": "country", "__value": "US"}]
    )
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_daily_v2"
    fake_dataset.main_dttm_col = "earliest_ship_date"

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.get_since_until_from_time_range",
        return_value=(None, None),
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["department_label", "country"],
            "parent_columns_by_column": {
                "department_label": [],
                "country": ["department_label"],
            },
        },
    )

    command_kwargs = {
        "dashboard_id": 44,
        "dataset_id": 98,
        "columns": ["country"],
        "applied_filters": {"department_label": ["D1"]},
    }

    first = GetCascadeFilterOptionsCommand(**command_kwargs).run()
    second = GetCascadeFilterOptionsCommand(**command_kwargs).run()

    assert first == second
    assert fake_engine.execute.call_count == 1


def test_cascade_filter_options_applies_rls_and_does_not_share_cached_options(mocker):
    fake_engine = MagicMock()
    fake_engine.dialect = postgresql_dialect()
    fake_engine.execute.return_value = FakeRows(
        [
            {"__column": "country", "__value": "US"},
            {"__column": "shop_name", "__value": "Shop A"},
        ]
    )
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_daily_v2"
    fake_dataset.main_dttm_col = "earliest_ship_date"
    fake_dataset.get_sqla_row_level_filters.return_value = [
        or_(
            text('"shop_id" = :shop_a').bindparams(bindparam("shop_a", value=42)),
            text('"shop_id" = :shop_b').bindparams(bindparam("shop_b", value=43)),
        )
    ]

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["country", "shop_name"],
            "parent_columns_by_column": {
                "country": ["department_label"],
                "shop_name": ["department_label"],
            },
        },
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.get_since_until_from_time_range",
        return_value=(datetime(2026, 1, 1), datetime(2027, 1, 1)),
    )

    command_kwargs = {
        "dashboard_id": 44,
        "dataset_id": 98,
        "columns": ["country", "shop_name"],
        "applied_filters": {"department_label": ["D1"]},
        "time_range": "Current year",
    }

    GetCascadeFilterOptionsCommand(**command_kwargs).run()
    GetCascadeFilterOptionsCommand(**command_kwargs).run()

    assert fake_engine.execute.call_count == 2
    sql = str(fake_engine.execute.call_args.args[0])
    scope, options = sql.split("SELECT __column, __value", 1)
    assert 'WITH cascade_source AS MATERIALIZED' in scope
    assert scope.count('FROM "public"."profit_dws_daily_v2"') == 1
    assert scope.count('("shop_id" = 42 OR "shop_id" = 43)') == 1
    assert scope.count('"earliest_ship_date" >= :since') == 1
    assert scope.count('"earliest_ship_date" < :until') == 1
    assert "profit_dws_daily_v2" not in options
    assert options.count("FROM cascade_source") == 2
    assert options.count('"department_label" IN') == 2
    assert ":shop_a" not in sql
    assert ":shop_b" not in sql


def test_cascade_filter_options_rejects_uncompilable_rls_before_query(mocker):
    fake_engine = MagicMock()
    fake_engine.dialect = postgresql_dialect()
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    rls_filter = MagicMock()
    rls_filter.compile.side_effect = ValueError("bad RLS")
    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_daily_v2"
    fake_dataset.get_sqla_row_level_filters.return_value = [rls_filter]

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["country"],
            "parent_columns_by_column": {"country": []},
        },
    )

    with pytest.raises(ValueError, match="Unable to compile row level security"):
        GetCascadeFilterOptionsCommand(
            dashboard_id=44,
            dataset_id=98,
            columns=["country"],
        ).run()

    fake_engine.execute.assert_not_called()


def test_cascade_filter_options_keeps_one_postgresql_percent_escape():
    dialect = postgresql_dialect()
    rls_filter = text('"shop_name" ILIKE :pattern').bindparams(
        bindparam("pattern", value="%foo%")
    )

    rls_clauses = GetCascadeFilterOptionsCommand._compile_rls_clauses(
        [rls_filter],
        dialect,
    )
    statement = text(f"SELECT 1 WHERE {' AND '.join(rls_clauses)}")
    sql = str(statement.compile(dialect=dialect))

    assert "ILIKE '%%foo%%'" in sql
    assert "%%%%foo%%%%" not in sql


@pytest.mark.parametrize("invalid_time_range", [[], {}, "", "No filter"])
def test_cascade_filter_options_rejects_invalid_time_range_at_api_boundary(
    mocker, invalid_time_range
):
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["country"],
            "parent_columns_by_column": {"country": []},
            "applicable_time_filter_count": 0,
        },
    )
    command = GetCascadeFilterOptionsCommand(
        dashboard_id=44,
        dataset_id=98,
        columns=["country"],
        applied_filters={},
        time_range=invalid_time_range,
    )

    with pytest.raises(ValueError, match="time_range"):
        command.run()


def test_cascade_filter_options_rejects_missing_range_when_filter_is_configured(
    mocker,
):
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["country"],
            "parent_columns_by_column": {"country": []},
            "applicable_time_filter_count": 1,
        },
    )
    command = GetCascadeFilterOptionsCommand(
        dashboard_id=44,
        dataset_id=98,
        columns=["country"],
        applied_filters={},
    )

    with pytest.raises(ValueError, match="time_range"):
        command.run()


@pytest.mark.parametrize("operator", ["ILIKE", "NOT ILIKE", "NOT IN"])
def test_text_parent_keeps_country_time_and_rls(operator):
    command = GetCascadeFilterOptionsCommand(
        73,
        156,
        ["brand"],
        applied_filters={"competitor": ["%深圳%"], "site": ["US"]},
        filter_operators={"competitor": operator},
    )
    command._get_dashboard_filter_metadata = MagicMock(
        return_value={
            "columns": ["site", "competitor", "brand"],
            "parent_columns_by_column": {"brand": ["site", "competitor"]},
        }
    )
    command.validate()
    dataset = MagicMock(
        schema="public",
        table_name="market_monthly_fact",
        main_dttm_col="snapshot_month",
    )
    statement, params = command._build_statement(
        dataset, datetime(2026, 1, 1), datetime(2026, 10, 1), ["(allowed = TRUE)"]
    )
    sql = str(statement)
    assert '"site" IN' in sql
    assert operator in sql
    assert "深圳" not in sql
    assert "since" in sql
    assert "until" in sql
    assert "(allowed = TRUE)" in sql
    assert ["US"] in params.values()
    assert ("%深圳%" if operator != "NOT IN" else ["%深圳%"]) in params.values()
    old_cache_key = command._get_cache_key()
    command._filter_operators = {}
    assert command._get_cache_key() != old_cache_key


@pytest.mark.parametrize(
    "operators,values",
    [
        ({"competitor": "ILIKE OR TRUE"}, ["%深圳%"]),
        ({"competitor": "ILIKE"}, ["a", "b"]),
        ({"competitor": "ILIKE"}, [1]),
        ({"unconfigured": "ILIKE"}, ["a"]),
    ],
)
def test_rejects_invalid_parent_patterns(operators, values):
    command = GetCascadeFilterOptionsCommand(
        73,
        156,
        ["brand"],
        applied_filters={"competitor": values},
        filter_operators=operators,
    )
    command._get_dashboard_filter_metadata = MagicMock(
        return_value={"columns": ["brand", "competitor"]}
    )
    with pytest.raises(ValueError, match="Unsupported parent|Pattern filters"):
        command.validate()


def test_preview_search_is_bounded_parameterized_and_keeps_country_time_and_rls():
    command = GetCascadeFilterOptionsCommand(
        73,
        156,
        ["competitor"],
        applied_filters={"site": ["US"]},
        limit=5,
        search={"column": "competitor", "value": "50%_O'Brand"},
    )
    command._get_dashboard_filter_metadata = MagicMock(
        return_value={
            "columns": ["site", "competitor"],
            "parent_columns_by_column": {"competitor": ["site"]},
        }
    )
    command.validate()
    dataset = MagicMock(
        schema="public",
        table_name="market_monthly_fact",
        main_dttm_col="snapshot_month",
    )
    statement, params = command._build_statement(
        dataset, datetime(2026, 1, 1), datetime(2026, 10, 1), ["(allowed = TRUE)"]
    )
    sql = str(statement)
    assert "ILIKE :search" in sql
    assert "O'Brand" not in sql
    assert '"site" IN' in sql
    assert "(allowed = TRUE)" in sql
    assert "since" in sql
    assert "until" in sql
    assert params["search"] == "%50\\%\\_O'Brand%"
    assert params["limit_0"] == 5
    old_key = command._get_cache_key()
    command._search["value"] = "another"
    assert command._get_cache_key() != old_key


@pytest.mark.parametrize(
    "search",
    [
        {"column": "unknown", "value": "a"},
        {"column": "competitor", "value": ""},
        {"column": "competitor", "value": 1},
        {"column": "competitor", "value": "x" * 1001},
        {"column": "competitor", "value": "  "},
        {"column": "competitor", "value": " " + "x" * 1000},
    ],
)
def test_invalid_preview_search_is_rejected(search):
    command = GetCascadeFilterOptionsCommand(73, 156, ["competitor"], search=search)
    command._get_dashboard_filter_metadata = MagicMock(
        return_value={"columns": ["competitor"]}
    )
    with pytest.raises(ValueError, match="Search requires"):
        command.validate()


@pytest.mark.parametrize(
    "current,offset,expected",
    [
        (
            "2026-10-01 : 2026-11-01",
            "1 month ago",
            (datetime(2026, 9, 1), datetime(2026, 10, 1)),
        ),
        (
            "2024-02-29 : 2024-03-01",
            "1 year ago",
            (datetime(2023, 2, 28), datetime(2023, 3, 1)),
        ),
    ],
)
def test_comparison_options_use_actual_date_parser(app, current, offset, expected):
    command = GetCascadeFilterOptionsCommand(
        87,
        184,
        ["sku"],
        time_range=current,
        time_column="event_date",
        time_offsets=[offset],
    )
    command._get_dashboard_filter_metadata = MagicMock(
        return_value={"time_columns": {"event_date"}, "applicable_time_filter_count": 1}
    )
    with app.app_context():
        since, until = command._resolve_time_range()
        ranges = command._option_time_ranges(since, until)
    assert ranges == [(since, until), expected]


@pytest.mark.parametrize(
    "offsets", ["1 month ago", [None], [""], ["invalid"], ["1 day ago"] * 17]
)
def test_comparison_options_reject_invalid_offsets_before_query(app, offsets):
    command = GetCascadeFilterOptionsCommand(87, 184, ["sku"], time_offsets=offsets)
    with app.app_context(), pytest.raises(ValueError, match="comparison|Comparison"):
        command._option_time_ranges(datetime(2026, 10, 1), datetime(2026, 11, 1))


@pytest.mark.parametrize(
    ("rule", "compact"),
    [
        (None, True),
        (
            """(("shop_id" IN (
                SELECT ss.shop_id FROM shop_staff ss JOIN operators o ON o.operator_id = ss.operator_id
                WHERE o.login_username = 'O''Brien' AND o.is_active
            )))""",
            True,
        ),
        (
            """(("shop_id" IN (SELECT DISTINCT shop_id FROM other_permissions)))""",
            False,
        ),
        ("""(("asin" = 'X'))""", False),
        ("((1 = 1))", True),
        ("((1 = 0))", True),
        ("""(("shop_id"::text IN ('185005','203100','239967')))""", True),
        (
            '((("shop_id"::text,"lt"::text) IN '
            "(('258345','直杆LED1-EU'),('258345','O''Brien'))))",
            True,
        ),
        ("""((1 = 1) OR ("asin" = 'X'))""", False),
        ("""(("shop_id"::text IN ('185005')) OR ("asin" = 'X'))""", False),
        ("""(("asin"::text IN ('B001')))""", False),
    ],
)
def test_profit_option_source_keeps_exact_ranges_and_unsupported_rls_on_facts(
    rule, compact
):
    dataset = MagicMock(schema="public", table_name="profit_dws_daily_v3_usd")
    dataset.columns = []
    command = GetCascadeFilterOptionsCommand(
        85,
        184,
        ["country", "lt"],
        time_column="biz_day",
        time_ranges=["2026-03-01 : 2026-03-03", "2026-04-07 : 2026-04-08"],
    )
    command._filter_metadata = {
        "time_columns": {"biz_day"},
        "parent_columns_by_column": {"country": [], "lt": []},
    }
    engine = MagicMock()
    engine.execute.return_value.scalar.return_value = True
    statement, params = command._build_statement(
        dataset,
        None,
        None,
        [rule] if rule else [],
        engine=engine,
    )
    sql = str(statement)
    assert ("profit_v3_cascade_source" in sql) == compact
    assert sql.count("active_days && daterange") == (2 if compact else 0)
    if rule:
        assert rule in sql
    if compact:
        assert params["first_month"] == datetime(2026, 3, 1).date()
        assert params["end_date"] == datetime(2026, 4, 8).date()
        engine.execute.return_value.scalar.return_value = False
        fallback, _ = command._build_statement(
            dataset, None, None, [rule] if rule else [], engine=engine
        )
        assert "profit_v3_cascade_source" not in str(fallback)
    else:
        engine.execute.assert_not_called()


def test_cascade_filter_options_caches_constant_bi_rls_and_isolates_scopes(mocker):
    clear_cascade_filter_options_cache()
    fake_engine = MagicMock()
    fake_engine.dialect = postgresql_dialect()
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    responses = iter(
        [
            [{"__column": "country", "__value": "US"}],
            [{"__column": "country", "__value": "DE"}],
            [{"__column": "country", "__value": "JP"}],
        ]
    )

    def execute_side_effect(*_args, **_kwargs):
        result = MagicMock()
        result.mappings.return_value.all.return_value = next(responses)
        return result

    fake_engine.execute.side_effect = execute_side_effect

    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_daily_v3_usd"
    fake_dataset.main_dttm_col = "biz_day"
    fake_dataset.columns = []

    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dataset",
        return_value=fake_dataset,
    )
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options.GetCascadeFilterOptionsCommand._get_dashboard_filter_metadata",
        return_value={
            "columns": ["country"],
            "parent_columns_by_column": {"country": []},
            "applicable_time_filter_count": 0,
            "time_columns": {"biz_day"},
        },
    )

    command_kwargs = {
        "dashboard_id": 85,
        "dataset_id": 184,
        "columns": ["country"],
    }

    # Same constant bi_rls scope hits cache on second call.
    fake_dataset.get_sqla_row_level_filters.return_value = [text("(1 = 1)")]
    first_all = GetCascadeFilterOptionsCommand(**command_kwargs).run()
    second_all = GetCascadeFilterOptionsCommand(**command_kwargs).run()
    assert first_all == second_all
    assert first_all["country"]["data"] == [{"country": "US"}]
    assert fake_engine.execute.call_count == 1

    # Different constant bi_rls scope misses cache and does not leak previous scope.
    fake_dataset.get_sqla_row_level_filters.return_value = [
        text("""("shop_id"::text IN ('185005','203100'))""")
    ]
    first_staff = GetCascadeFilterOptionsCommand(**command_kwargs).run()
    second_staff = GetCascadeFilterOptionsCommand(**command_kwargs).run()
    assert first_staff == second_staff
    assert first_staff["country"]["data"] == [{"country": "DE"}]
    assert fake_engine.execute.call_count == 2

    # Admin (no RLS) is isolated from ALL ((1 = 1)) cache entry.
    fake_dataset.get_sqla_row_level_filters.return_value = []
    admin_res = GetCascadeFilterOptionsCommand(**command_kwargs).run()
    assert admin_res["country"]["data"] == [{"country": "JP"}]
    assert fake_engine.execute.call_count == 3

    # Legacy subquery RLS remains strictly uncached.
    fake_dataset.get_sqla_row_level_filters.return_value = [
        text(
            """("shop_id" IN (SELECT ss.shop_id FROM shop_staff ss """
            """JOIN operators o ON o.operator_id = ss.operator_id """
            """WHERE o.login_username = 'alice' AND o.is_active))"""
        )
    ]
    fake_engine.execute.side_effect = None
    fake_engine.execute.return_value.mappings.return_value.all.return_value = []
    GetCascadeFilterOptionsCommand(**command_kwargs).run()
    GetCascadeFilterOptionsCommand(**command_kwargs).run()
    assert fake_engine.execute.call_count == 5


def test_generic_multi_column_view_scans_source_once_via_materialized_cte():
    dataset = MagicMock(
        schema="voc_workbench",
        table_name="voc_bi_return_details",
        main_dttm_col=None,
        extra=None,
    )
    dataset.columns = []
    command = GetCascadeFilterOptionsCommand(
        100,
        231,
        ["reason_cn", "return_status"],
    )
    command._filter_metadata = {
        "time_columns": set(),
        "parent_columns_by_column": {"reason_cn": [], "return_status": []},
    }
    statement, _ = command._build_statement(dataset, None, None, ["(1 = 1)"])
    scope, options = str(statement).split("SELECT __column, __value", 1)
    assert "WITH cascade_source AS MATERIALIZED" in scope
    assert scope.count('FROM "voc_workbench"."voc_bi_return_details"') == 1
    assert "voc_bi_return_details" not in options
    assert options.count("FROM cascade_source") == 2


def test_single_column_search_and_live_columns_use_compact_source():
    dataset = MagicMock(
        schema="public",
        table_name="profit_dws_daily_v3_usd",
        database_id=2,
        extra=None,
    )
    dataset.columns = []
    engine = MagicMock()
    engine.dialect = postgresql_dialect()
    # Live PG catalog includes main_pl without requiring a hardcoded allowlist update.
    engine.execute.return_value.scalar.return_value = (
        "month_start,shop_id,country,lt,main_pl,active_days"
    )
    command = GetCascadeFilterOptionsCommand(
        87,
        184,
        ["main_pl"],
        search={"column": "main_pl", "value": "LED"},
        time_column="biz_day",
    )
    command._filter_metadata = {
        "time_columns": {"biz_day"},
        "parent_columns_by_column": {"main_pl": []},
    }
    statement, params = command._build_statement(
        dataset,
        datetime(2026, 11, 1),
        datetime(2026, 12, 1),
        ["((1 = 1))"],
        engine=engine,
    )
    sql = str(statement)
    assert 'FROM "public"."profit_v3_cascade_source"' in sql
    assert "WITH cascade_source" not in sql
    assert "active_days && daterange" in sql
    assert 'CAST("main_pl" AS TEXT) ILIKE :search' in sql
    assert params["search"] == "%LED%"
    # Second call reuses cached compact-source metadata without hitting PG catalog again.
    command._build_statement(
        dataset,
        datetime(2026, 11, 1),
        datetime(2026, 12, 1),
        ["((1 = 1))"],
        engine=engine,
    )
    assert engine.execute.call_count == 1


def test_dataset_extra_cascade_source_routes_any_dataset_without_hardcoding():
    dataset = MagicMock(
        schema="voc_workbench",
        table_name="voc_bi_return_details",
        database_id=9,
        main_dttm_col=None,
        extra='{"cascade_source": {"table": "voc_workbench.voc_return_dim_mv", "date_mode": "column"}}',
    )
    dataset.columns = []
    engine = MagicMock()
    engine.dialect = postgresql_dialect()
    engine.execute.return_value.scalar.return_value = "reason_cn,return_status,shop_id"
    command = GetCascadeFilterOptionsCommand(
        100,
        231,
        ["reason_cn", "return_status"],
    )
    command._filter_metadata = {
        "time_columns": set(),
        "parent_columns_by_column": {"reason_cn": [], "return_status": []},
    }
    statement, _ = command._build_statement(
        dataset, None, None, [], engine=engine
    )
    scope, options = str(statement).split("SELECT __column, __value", 1)
    assert 'FROM "voc_workbench"."voc_return_dim_mv"' in scope
    assert "voc_bi_return_details" not in str(statement)
    assert options.count("FROM cascade_source") == 2


def test_shared_redis_cache_version_invalidation_and_swr(app, mocker):
    clear_cascade_filter_options_cache()

    class FakeSharedCache:
        def __init__(self):
            self.store = {}
            self.cache = object()  # Non-NullCache sentinel

        def get(self, key):
            return self.store.get(key)

        def get_many(self, *keys):
            return [self.store.get(k) for k in keys]

        def set(self, key, value, timeout=None):
            self.store[key] = value
            return True

        def add(self, key, value, timeout=None):
            if key in self.store:
                return False
            self.store[key] = value
            return True

        def delete(self, key):
            self.store.pop(key, None)

    fake_redis = FakeSharedCache()
    mocker.patch(
        "superset.commands.dashboard.cascade_filter_options._get_shared_cache",
        return_value=fake_redis,
    )
    swr_spy = mocker.patch.object(
        GetCascadeFilterOptionsCommand, "_schedule_swr_refresh"
    )

    fake_engine = MagicMock()
    fake_engine.dialect = postgresql_dialect()
    responses = iter(
        [
            [{"__column": "country", "__value": "US"}],
            [{"__column": "country", "__value": "DE"}],
        ]
    )
    fake_engine.execute.side_effect = lambda *_a, **_kw: FakeRows(next(responses))
    fake_context = MagicMock()
    fake_context.__enter__.return_value = fake_engine

    fake_dataset = MagicMock()
    fake_dataset.database.get_sqla_engine.return_value = fake_context
    fake_dataset.catalog = None
    fake_dataset.schema = "public"
    fake_dataset.table_name = "profit_dws_daily_v2"
    fake_dataset.main_dttm_col = "earliest_ship_date"
    fake_dataset.columns = []
    fake_dataset.extra = None
    fake_dataset.get_sqla_row_level_filters.return_value = []

    mocker.patch.object(
        GetCascadeFilterOptionsCommand, "_get_dataset", return_value=fake_dataset
    )
    mocker.patch.object(
        GetCascadeFilterOptionsCommand,
        "_get_dashboard_filter_metadata",
        return_value={
            "columns": ["country"],
            "parent_columns_by_column": {"country": []},
            "applicable_time_filter_count": 0,
            "time_columns": set(),
        },
    )

    with app.app_context():
        # 1. Cold miss writes Redis
        res1 = GetCascadeFilterOptionsCommand(44, 98, ["country"]).run()
        assert res1["country"]["data"] == [{"country": "US"}]
        assert fake_engine.execute.call_count == 1

        # 2. Clear L1 (simulating another Gunicorn worker): hits shared Redis fresh!
        clear_cascade_filter_options_cache()
        res2 = GetCascadeFilterOptionsCommand(44, 98, ["country"]).run()
        assert res2["country"]["data"] == [{"country": "US"}]
        assert fake_engine.execute.call_count == 1
        swr_spy.assert_not_called()

        # 3. Age entry past fresh TTL (300s) but inside stale TTL (1800s): returns stale + schedules SWR!
        clear_cascade_filter_options_cache()
        for k, v in fake_redis.store.items():
            if isinstance(v, dict) and "ts" in v:
                v["ts"] -= 600
        res3 = GetCascadeFilterOptionsCommand(44, 98, ["country"]).run()
        assert res3["country"]["data"] == [{"country": "US"}]
        assert fake_engine.execute.call_count == 1
        assert swr_spy.call_count == 1

        # 4. Bump dataset version in Redis (simulating ETL refresh): forces fresh DB reload!
        clear_cascade_filter_options_cache()
        fake_redis.set("cascade_opts:version:98", "2026-12-02T12:00:00")
        res4 = GetCascadeFilterOptionsCommand(44, 98, ["country"]).run()
        assert res4["country"]["data"] == [{"country": "DE"}]
        assert fake_engine.execute.call_count == 2


def test_dataset_extra_cascade_source_supports_allowlisted_calculated_columns():
    import json

    pl_expr = "CASE WHEN pl = '__DWS_FORWARD__' THEN '待分类' ELSE pl END"
    pl_col = MagicMock(column_name="pl", expression=pl_expr)
    pl_col.get_sqla_col.return_value = literal_column(pl_expr).label("pl")
    extra_col = MagicMock(column_name="other_calc", expression="COALESCE(brand, 'N/A')")
    extra_col.get_sqla_col.return_value = literal_column("COALESCE(brand, 'N/A')").label(
        "other_calc"
    )
    dataset = MagicMock(
        schema="market_layers",
        table_name="ads_market_monthly_standard_classification",
        database_id=3,
        main_dttm_col="snapshot_month",
        extra=json.dumps(
            {
                "cascade_source": {
                    "table": "market_layers.ads_market_monthly_std_cascade_cache",
                    "date_mode": "column",
                    "time_column": "snapshot_month",
                    "allow_calculated_columns": ["pl"],
                }
            }
        ),
    )
    dataset.columns = [pl_col, extra_col]
    engine = MagicMock()
    engine.dialect = postgresql_dialect()
    engine.execute.return_value.scalar.return_value = "snapshot_month,site,brand,pl,pf,spu"

    # Allowlisted calculated column uses compact cache + single-scan CTE projecting pl once
    cmd_ok = GetCascadeFilterOptionsCommand(
        73,
        156,
        ["site", "pl", "pf"],
        applied_filters={"pl": ["待分类"]},
        time_column="snapshot_month",
    )
    cmd_ok._filter_metadata = {
        "time_columns": {"snapshot_month"},
        "parent_columns_by_column": {"site": [], "pl": [], "pf": ["pl"]},
    }
    stmt_ok, _ = cmd_ok._build_statement(
        dataset, datetime(2026, 10, 1), datetime(2026, 11, 1), [], engine=engine
    )
    sql_ok = str(stmt_ok)
    scope, options = sql_ok.split("SELECT __column, __value", 1)
    assert cmd_ok._last_used_compact_source is True
    assert 'FROM "market_layers"."ads_market_monthly_std_cascade_cache"' in scope
    assert f'({pl_expr}) AS "pl"' in scope
    assert "ads_market_monthly_standard_classification" not in sql_ok
    assert options.count("FROM cascade_source") == 3
    assert '"pl" IN ' in options

    # Non-allowlisted calculated column falls back safely to base relation
    cmd_fallback = GetCascadeFilterOptionsCommand(
        73,
        156,
        ["site", "other_calc"],
        time_column="snapshot_month",
    )
    cmd_fallback._filter_metadata = {
        "time_columns": {"snapshot_month"},
        "parent_columns_by_column": {"site": [], "other_calc": []},
    }
    stmt_fb, _ = cmd_fallback._build_statement(
        dataset, datetime(2026, 10, 1), datetime(2026, 11, 1), [], engine=engine
    )
    assert cmd_fallback._last_used_compact_source is False
    assert "ads_market_monthly_standard_classification" in str(stmt_fb)


def test_dataset_extra_cascade_source_column_date_mode_requires_time_column():
    dataset = MagicMock(
        schema="voc_workbench",
        table_name="voc_bi_return_details",
        database_id=9,
        main_dttm_col="event_date",
        extra='{"cascade_source": {"table": "voc_workbench.voc_bi_return_details_cascade_cache", "date_mode": "column"}}',
    )
    dataset.columns = []
    engine = MagicMock()
    engine.dialect = postgresql_dialect()
    engine.execute.return_value.scalar.return_value = "shop_id,lt,reason_cn,return_status"

    # When a time filter applies on event_date, cache table without event_date falls back safely
    cmd = GetCascadeFilterOptionsCommand(
        100,
        231,
        ["reason_cn", "return_status"],
        time_column="event_date",
    )
    cmd._filter_metadata = {
        "time_columns": {"event_date"},
        "parent_columns_by_column": {"reason_cn": [], "return_status": []},
    }
    stmt, _ = cmd._build_statement(
        dataset, datetime(2026, 10, 1), datetime(2026, 11, 1), [], engine=engine
    )
    assert cmd._last_used_compact_source is False
    assert '"voc_workbench"."voc_bi_return_details"' in str(stmt)

