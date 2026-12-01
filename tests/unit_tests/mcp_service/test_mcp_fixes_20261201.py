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

"""Unit tests covering MCP Dashboard-RBAC, truncation, normalization, and audit fixes."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from superset.mcp_service.chart.chart_utils import validate_chart_dataset
from superset.mcp_service.chart.schemas import (
    ChartData,
    DataColumn,
    PerformanceMetadata,
)
from superset.mcp_service.middleware import (
    GlobalErrorHandlerMiddleware,
    LoggingMiddleware,
    RequestNormalizationMiddleware,
    ResponseSizeGuardMiddleware,
    ToolPermissionFilterMiddleware,
)


def _strict_db_event_log(
    user_id: int | None,
    action: str,
    dashboard_id: int | None,
    duration_ms: int | None,
    slice_id: int | None,
    referrer: str | None,
    *args: Any,
    **kwargs: Any,
) -> None:
    """Matches DBEventLogger.log required positional signature."""


class TestDashboardRbacChartAccess:
    def test_validate_chart_dataset_allows_published_rbac_dashboard_chart(self) -> None:
        chart = MagicMock(id=842, datasource_id=184)
        dataset = MagicMock(id=184, table_name="profit_dws_daily_v3_usd", sql=None)

        with (
            patch(
                "superset.daos.dataset.DatasetDAO.find_by_id", return_value=dataset
            ),
            patch(
                "superset.mcp_service.auth.has_dataset_access", return_value=False
            ),
            patch(
                "superset.mcp_service.auth.has_dashboard_rbac_chart_access",
                return_value=True,
            ),
        ):
            res = validate_chart_dataset(chart, check_access=True)

        assert res.is_valid is True
        assert res.dataset_id == 184

    def test_validate_chart_dataset_denies_chart_outside_rbac_dashboards(self) -> None:
        chart = MagicMock(id=821, datasource_id=184)
        dataset = MagicMock(id=184, table_name="profit_dws_daily_v3_usd", sql=None)

        with (
            patch(
                "superset.daos.dataset.DatasetDAO.find_by_id", return_value=dataset
            ),
            patch(
                "superset.mcp_service.auth.has_dataset_access", return_value=False
            ),
            patch(
                "superset.mcp_service.auth.has_dashboard_rbac_chart_access",
                return_value=False,
            ),
        ):
            res = validate_chart_dataset(chart, check_access=True)

        assert res.is_valid is False
        assert "Access denied" in (res.error or "")

    def test_inject_dashboard_rbac_context_attaches_dashboard_and_slice(self) -> None:
        from superset.mcp_service.chart.tool.get_chart_data import (
            _inject_dashboard_rbac_context,
        )

        chart = MagicMock(id=842, datasource=MagicMock(id=184))
        dashboard = MagicMock(id=87)

        with (
            patch(
                "superset.mcp_service.auth.has_dataset_access", return_value=False
            ),
            patch(
                "superset.mcp_service.auth.find_rbac_dashboard_for_chart",
                return_value=dashboard,
            ),
        ):
            updated = _inject_dashboard_rbac_context({"viz_type": "pie"}, chart)

        assert updated == {"viz_type": "pie", "dashboardId": 87, "slice_id": 842}

    def test_inject_dashboard_rbac_context_skips_when_direct_access_exists(
        self,
    ) -> None:
        from superset.mcp_service.chart.tool.get_chart_data import (
            _inject_dashboard_rbac_context,
        )

        chart = MagicMock(id=842, datasource=MagicMock(id=184))
        orig = {"viz_type": "pie"}

        with patch(
            "superset.mcp_service.auth.has_dataset_access", return_value=True
        ):
            updated = _inject_dashboard_rbac_context(orig, chart)

        assert updated is orig


class TestChartDataTokenTruncation:
    def test_fit_chart_data_truncates_oversized_rows_with_guidance(self) -> None:
        from superset.mcp_service.chart.tool.get_chart_data import (
            _fit_chart_data_to_token_budget,
        )
        raw_cols = [f"指标_{i}" for i in range(15)]
        rows = [
            {col: f"value_{row_idx}_{col}_" + ("x" * 30) for col in raw_cols}
            for row_idx in range(120)
        ]
        chart_data = ChartData(
            chart_id=86,
            chart_name="宽表测试",
            chart_type="pivot_table_v2",
            columns=[
                DataColumn(
                    name=c,
                    display_name=c,
                    data_type="string",
                    sample_values=[],
                    null_count=0,
                    unique_count=1,
                )
                for c in raw_cols
            ],
            data=rows,
            row_count=len(rows),
            total_rows=500,
            summary="Chart '宽表测试'",
            insights=[],
            data_freshness=None,
            data_quality={},
            recommended_visualizations=[],
            performance=PerformanceMetadata(
                query_duration_ms=10, cache_status="fresh_query"
            ),
        )

        with (
            patch("flask.has_app_context", return_value=True),
            patch(
                "superset.mcp_service.chart.tool.get_chart_data.current_app"
            ) as mock_app,
        ):
            mock_app.config = {
                "MCP_RESPONSE_SIZE_CONFIG": {"enabled": True, "token_limit": 5000}
            }
            fitted = _fit_chart_data_to_token_budget(chart_data, raw_cols, 500)

        assert 1 <= fitted.row_count < len(rows)
        assert len(fitted.data) == fitted.row_count
        assert fitted.total_rows == 500
        assert "Auto-truncated" in fitted.summary
        assert any("columns" in tip for tip in fitted.insights)


class TestRequestNormalizationMiddleware:
    @pytest.mark.asyncio
    async def test_wraps_flat_arguments_for_single_request_tool(self) -> None:
        mw = RequestNormalizationMiddleware()
        mock_tool = MagicMock()
        mock_tool.parameters = {"properties": {"request": {"type": "object"}}}

        ctx = MagicMock()
        ctx.message.name = "list_databases"
        ctx.message.arguments = {"page_size": 30}
        ctx.fastmcp_context.fastmcp.get_tool = AsyncMock(return_value=mock_tool)
        call_next = AsyncMock(return_value="ok")

        res = await mw.on_call_tool(ctx, call_next)
        assert res == "ok"
        assert ctx.message.arguments == {"request": {"page_size": 30}}

    @pytest.mark.asyncio
    async def test_preserves_already_wrapped_request(self) -> None:
        mw = RequestNormalizationMiddleware()
        ctx = MagicMock()
        ctx.message.name = "list_databases"
        ctx.message.arguments = {"request": {"page_size": 30}}
        call_next = AsyncMock(return_value="ok")

        await mw.on_call_tool(ctx, call_next)
        assert ctx.message.arguments == {"request": {"page_size": 30}}


class TestToolPermissionFilterMiddleware:
    @pytest.mark.asyncio
    async def test_hides_denied_tools_and_execute_sql_without_db_access(self) -> None:
        mw = ToolPermissionFilterMiddleware()
        tool_charts = MagicMock(name="list_charts", fn=MagicMock())
        tool_charts.name = "list_charts"
        tool_generate = MagicMock(name="generate_chart", fn=MagicMock())
        tool_generate.name = "generate_chart"
        tool_sql = MagicMock(name="execute_sql", fn=MagicMock())
        tool_sql.name = "execute_sql"

        def _fake_check(fn: Any) -> bool:
            return fn is not tool_generate.fn

        mock_app = MagicMock()
        mock_app.config = {"MCP_RBAC_ENABLED": True}
        mock_app.app_context.return_value.__enter__ = MagicMock(return_value=None)
        mock_app.app_context.return_value.__exit__ = MagicMock(return_value=False)

        mock_sm = MagicMock()
        mock_sm.can_access_all_databases.return_value = False
        mock_sm.get_accessible_databases.return_value = set()

        with (
            patch("superset.mcp_service.middleware.has_app_context", return_value=False),
            patch(
                "superset.mcp_service.flask_singleton.get_flask_app",
                return_value=mock_app,
            ),
            patch("flask.current_app", mock_app),
            patch(
                "superset.mcp_service.auth._setup_user_context",
                return_value=MagicMock(username="林皓朋"),
            ),
            patch(
                "superset.mcp_service.auth.check_tool_permission",
                side_effect=_fake_check,
            ),
            patch("superset.security_manager", new=mock_sm),
        ):
            ctx = MagicMock()
            call_next = AsyncMock(return_value=[tool_charts, tool_generate, tool_sql])
            visible = await mw.on_list_tools(ctx, call_next)

        assert [t.name for t in visible] == ["list_charts"]


class TestAuditEventLoggerSignatures:
    @pytest.mark.asyncio
    async def test_error_and_size_guard_log_calls_match_db_event_logger_signature(
        self,
    ) -> None:
        strict_logger = MagicMock()
        strict_logger.log.side_effect = _strict_db_event_log

        err_mw = GlobalErrorHandlerMiddleware()
        ctx = MagicMock(method="tools/call")
        ctx.message.name = "execute_sql"

        with (
            patch("superset.mcp_service.middleware.event_logger", strict_logger),
            patch("superset.mcp_service.middleware.get_user_id", return_value=31),
        ):
            from fastmcp.exceptions import ToolError

            with pytest.raises(ToolError):
                await err_mw.on_message(
                    ctx, AsyncMock(side_effect=ValueError("bad input"))
                )

        size_mw = ResponseSizeGuardMiddleware(token_limit=50)
        ctx2 = MagicMock(method="tools/call")
        ctx2.message.name = "get_chart_data"
        ctx2.message.arguments = {"request": {"identifier": 86}}
        ctx2.message.params = None

        with (
            patch("superset.mcp_service.middleware.event_logger", strict_logger),
            patch("superset.mcp_service.middleware.get_user_id", return_value=39),
        ):
            from fastmcp.exceptions import ToolError

            with pytest.raises(ToolError):
                await size_mw.on_call_tool(
                    ctx2, AsyncMock(return_value={"payload": "x" * 1000})
                )

        actions = [c.kwargs["action"] for c in strict_logger.log.call_args_list]
        assert actions == ["mcp_tool_error", "mcp_response_size_exceeded"]
        assert strict_logger.log.call_args_list[0].kwargs["user_id"] == 31
        assert strict_logger.log.call_args_list[1].kwargs["user_id"] == 39

    def test_logging_middleware_extracts_nested_request_ids_and_jwt_user(self) -> None:
        mw = LoggingMiddleware()
        ctx = MagicMock()
        ctx.metadata = None
        ctx.session = None
        ctx.message.arguments = {
            "request": {"chart_id": 842, "dashboard_id": 87, "dataset_id": 184}
        }
        ctx.message.params = None

        with (
            patch("superset.mcp_service.middleware.get_user_id", return_value=None),
            patch(
                "superset.mcp_service.auth.resolve_mcp_user_id", return_value=31
            ),
        ):
            _agent, uid, dash_id, slice_id, ds_id, _params = mw._extract_context_info(
                ctx
            )

        assert uid == 31
        assert dash_id == 87
        assert slice_id == 842
        assert ds_id == 184
