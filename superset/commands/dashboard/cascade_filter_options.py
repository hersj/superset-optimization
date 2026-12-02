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
from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
from collections import OrderedDict
from copy import deepcopy
from datetime import datetime
from typing import Any

from flask import current_app, g, has_app_context, has_request_context
from flask_jwt_extended import (
    current_user as jwt_current_user,
    verify_jwt_in_request,
)
from sqlalchemy import bindparam, text
from sqlalchemy.engine import Engine

from superset import db
from superset.commands.base import BaseCommand
from superset.common.utils.time_range_utils import get_since_until_from_time_range
from superset.connectors.sqla.models import SqlaTable
from superset.extensions import cache_manager
from superset.models.dashboard import Dashboard
from superset.utils.selected_time_ranges import (
    parse_selected_time_ranges,
    PREVIOUS_SELECTED_PERIOD,
)

logger = logging.getLogger(__name__)

# The compact view carries only these physical option columns and shop_id.
PROFIT_OPTION_COLUMNS = frozenset(
    {
        "country",
        "department_label",
        "grade",
        "kk_sku",
        "lt",
        "main_pf",
        "main_spu",
        "operator_engineer_name",
        "shop_name",
    }
)
# Only these complete, compiled shop/lt rules can be applied unchanged on that grain.
# Keep all other predicates on the original facts, including ASIN/SKU permissions.
SHOP_STAFF_RLS = re.compile(
    r"""\(\(\s*"shop_id"\s+IN\s+\(\s*SELECT\s+ss\.shop_id\s+FROM\s+shop_staff\s+ss\s+"""
    r"JOIN\s+operators\s+o\s+ON\s+o\.operator_id\s*=\s*ss\.operator_id\s+"
    r"WHERE\s+o\.login_username\s*=\s*'(?:''|[^'])*'\s+AND\s+o\.is_active\s*\)\s*\)\s*\)"
)
_SQL_STRING_LITERAL = r"'(?:''|[^'])*'"
BI_RLS_CONSTANT_BOOL = re.compile(r"1\s*=\s*[01]")
BI_RLS_SHOP_IN = re.compile(
    rf'"shop_id"::text\s+IN\s*\(\s*{_SQL_STRING_LITERAL}'
    rf"(?:\s*,\s*{_SQL_STRING_LITERAL})*\s*\)"
)
BI_RLS_SHOP_LT_IN = re.compile(
    rf'\(\s*"shop_id"::text\s*,\s*"lt"::text\s*\)\s+IN\s*\(\s*'
    rf"\(\s*{_SQL_STRING_LITERAL}\s*,\s*{_SQL_STRING_LITERAL}\s*\)"
    rf"(?:\s*,\s*\(\s*{_SQL_STRING_LITERAL}\s*,\s*{_SQL_STRING_LITERAL}\s*\))*\s*\)"
)


def _outer_parens_wrap_whole(text_clause: str) -> bool:
    if not (text_clause.startswith("(") and text_clause.endswith(")")):
        return False
    depth = 0
    in_quote = False
    idx = 0
    length = len(text_clause)
    while idx < length:
        ch = text_clause[idx]
        if ch == "'":
            if in_quote and idx + 1 < length and text_clause[idx + 1] == "'":
                idx += 2
                continue
            in_quote = not in_quote
        elif not in_quote and ch == "(":
            depth += 1
        elif not in_quote and ch == ")":
            depth -= 1
            if depth == 0 and idx < length - 1:
                return False
        idx += 1
    return depth == 0 and not in_quote


def _unwrap_outer_parens(clause: str) -> str:
    text_clause = clause.strip()
    while _outer_parens_wrap_whole(text_clause):
        text_clause = text_clause[1:-1].strip()
    return text_clause


def _is_cacheable_bi_rls(rule: str) -> bool:
    """Match pure-constant bi_rls predicates (already resolved from live policy)."""
    inner = _unwrap_outer_parens(rule)
    return bool(
        BI_RLS_CONSTANT_BOOL.fullmatch(inner)
        or BI_RLS_SHOP_IN.fullmatch(inner)
        or BI_RLS_SHOP_LT_IN.fullmatch(inner)
    )


def _is_compact_profit_rls(rule: str) -> bool:
    """Allow compact profit view only for legacy shop_staff or constant bi_rls rules."""
    return bool(SHOP_STAFF_RLS.fullmatch(rule) or _is_cacheable_bi_rls(rule))

GENERIC_STRING_TYPE = 1
CASCADE_FILTER_OPTIONS_L1_TTL_SECONDS = 15
CASCADE_FILTER_OPTIONS_CACHE_TTL_SECONDS = 300
CASCADE_FILTER_OPTIONS_STALE_TTL_SECONDS = 1800
CASCADE_FILTER_OPTIONS_CACHE_MAX_SIZE = 128
CASCADE_FILTER_OPTIONS_SLOW_MS = 500
CASCADE_SOURCE_META_TTL_SECONDS = 300
_cache_lock = threading.Lock()
_cascade_filter_options_cache: OrderedDict[str, tuple[float, dict[str, Any]]] = (
    OrderedDict()
)
_cascade_source_meta_cache: dict[
    tuple[int, str, str], tuple[float, frozenset[str] | None]
] = {}
_inflight_events: dict[str, threading.Event] = {}


def quote_identifier(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'


def quote_table_name(table_name: str) -> str:
    return ".".join(quote_identifier(part) for part in table_name.split("."))


def get_dataset_table_name(dataset: SqlaTable) -> str:
    if not dataset.table_name:
        raise ValueError(f"Dataset {dataset.id} does not have a table name")
    if dataset.schema:
        return quote_table_name(f"{dataset.schema}.{dataset.table_name}")
    return quote_table_name(dataset.table_name)


def clear_cascade_filter_options_cache() -> None:
    with _cache_lock:
        _cascade_filter_options_cache.clear()
        _cascade_source_meta_cache.clear()
        _inflight_events.clear()


def _get_shared_cache() -> Any | None:
    if not has_app_context():
        return None
    cache = getattr(cache_manager, "data_cache", None)
    if cache is None:
        return None
    backend = getattr(cache, "cache", None)
    if backend is None or type(backend).__name__ == "NullCache":
        return None
    return cache


def _redis_cache_key(cache_key: str) -> str:
    digest = hashlib.sha256(cache_key.encode("utf-8")).hexdigest()
    return f"cascade_opts:v2:{digest}"


def _dataset_version_key(dataset_id: int) -> str:
    return f"cascade_opts:version:{dataset_id}"


def _get_cache_ttls() -> tuple[int, int]:
    if has_app_context():
        fresh = int(
            current_app.config.get(
                "CASCADE_FILTER_OPTIONS_CACHE_TTL_SECONDS",
                CASCADE_FILTER_OPTIONS_CACHE_TTL_SECONDS,
            )
        )
        stale = int(
            current_app.config.get(
                "CASCADE_FILTER_OPTIONS_STALE_TTL_SECONDS",
                CASCADE_FILTER_OPTIONS_STALE_TTL_SECONDS,
            )
        )
        return max(fresh, 1), max(stale, fresh)
    return (
        CASCADE_FILTER_OPTIONS_CACHE_TTL_SECONDS,
        CASCADE_FILTER_OPTIONS_STALE_TTL_SECONDS,
    )


def _get_l1_cached_options(cache_key: str, ttl: float) -> dict[str, Any] | None:
    with _cache_lock:
        cached = _cascade_filter_options_cache.get(cache_key)
        if not cached:
            return None

        cached_at, result = cached
        if time.monotonic() - cached_at > ttl:
            _cascade_filter_options_cache.pop(cache_key, None)
            return None

        _cascade_filter_options_cache.move_to_end(cache_key)
        return deepcopy(result)


def _set_l1_cached_options(cache_key: str, result: dict[str, Any]) -> None:
    with _cache_lock:
        _cascade_filter_options_cache[cache_key] = (
            time.monotonic(),
            deepcopy(result),
        )
        _cascade_filter_options_cache.move_to_end(cache_key)
        while (
            len(_cascade_filter_options_cache)
            > CASCADE_FILTER_OPTIONS_CACHE_MAX_SIZE
        ):
            _cascade_filter_options_cache.popitem(last=False)


def _get_cached_options(cache_key: str) -> dict[str, Any] | None:
    return _get_l1_cached_options(cache_key, CASCADE_FILTER_OPTIONS_CACHE_TTL_SECONDS)


def _set_cached_options(cache_key: str, result: dict[str, Any]) -> None:
    _set_l1_cached_options(cache_key, result)


def _read_cache(
    cache_key: str,
    dataset_id: int,
) -> tuple[dict[str, Any] | None, str, str | None]:
    """Read L1/Redis cache with optional dataset version check and SWR status.

    Returns (data_or_none, status, current_version) where status is one of:
    'l1_hit', 'redis_hit', 'redis_stale', or 'miss'.
    """
    shared = _get_shared_cache()
    if shared is None:
        fresh_ttl, _ = _get_cache_ttls()
        data = _get_l1_cached_options(cache_key, fresh_ttl)
        return (data, "l1_hit", None) if data is not None else (None, "miss", None)

    l1_data = _get_l1_cached_options(cache_key, CASCADE_FILTER_OPTIONS_L1_TTL_SECONDS)
    if l1_data is not None:
        return l1_data, "l1_hit", None

    fresh_ttl, stale_ttl = _get_cache_ttls()
    redis_key = _redis_cache_key(cache_key)
    version_key = _dataset_version_key(dataset_id)
    version: str | None = None
    envelope: Any = None
    try:
        if hasattr(shared, "get_many"):
            values = shared.get_many(version_key, redis_key)
            if isinstance(values, (list, tuple)) and len(values) == 2:
                version, envelope = values[0], values[1]
            else:
                version = shared.get(version_key)
                envelope = shared.get(redis_key)
        else:
            version = shared.get(version_key)
            envelope = shared.get(redis_key)
    except Exception:
        logger.warning("Failed reading cascade filter options from Redis", exc_info=True)
        return None, "miss", None

    version_str = str(version) if version is not None else None
    if isinstance(envelope, dict) and "data" in envelope and "ts" in envelope:
        if envelope.get("ver") != version_str:
            return None, "miss", version_str
        age = time.time() - float(envelope["ts"])
        if age <= fresh_ttl:
            data = deepcopy(envelope["data"])
            _set_l1_cached_options(cache_key, data)
            return data, "redis_hit", version_str
        if age <= stale_ttl:
            return deepcopy(envelope["data"]), "redis_stale", version_str
    return None, "miss", version_str


def _write_cache(
    cache_key: str,
    dataset_id: int,
    result: dict[str, Any],
    version: str | None = None,
) -> None:
    _set_l1_cached_options(cache_key, result)
    shared = _get_shared_cache()
    if shared is None:
        return
    _, stale_ttl = _get_cache_ttls()
    redis_key = _redis_cache_key(cache_key)
    try:
        shared.set(
            redis_key,
            {"ts": time.time(), "ver": version, "data": result},
            timeout=stale_ttl,
        )
    except Exception:
        logger.warning("Failed writing cascade filter options to Redis", exc_info=True)


class GetCascadeFilterOptionsCommand(BaseCommand):
    def __init__(
        self,
        dashboard_id: int,
        dataset_id: int,
        columns: list[str],
        applied_filters: dict[str, list[Any]] | None = None,
        time_range: str | None = None,
        limit: int = 1000,
        time_ranges: list[str] | None = None,
        time_column: str | None = None,
        filter_operators: dict[str, str] | None = None,
        search: dict[str, str] | None = None,
        comparison_time_ranges: list[str] | None = None,
        time_offsets: list[str] | None = None,
    ) -> None:
        self._dashboard_id = dashboard_id
        self._dataset_id = dataset_id
        self._columns = columns
        self._applied_filters = applied_filters or {}
        self._filter_operators = filter_operators or {}
        self._search = search or {}
        self._time_range = time_range
        self._time_ranges = time_ranges
        self._time_column = time_column
        self._comparison_time_ranges = comparison_time_ranges
        self._time_offsets = time_offsets
        self._limit = min(max(limit, 1), 5000)
        self._filter_metadata: dict[str, Any] | None = None
        self._last_used_compact_source = False

    def validate(self) -> None:
        metadata = self._get_filter_metadata()
        if not metadata["columns"]:
            raise ValueError(
                "Unsupported dashboard/dataset cascade context: "
                f"{self._dashboard_id}/{self._dataset_id}"
            )
        if not self._columns:
            raise ValueError("At least one column is required")
        supported_columns = metadata["columns"]
        if not isinstance(self._applied_filters, dict):
            raise ValueError("applied_filters must be an object")
        if not isinstance(self._filter_operators, dict):
            raise ValueError("filter_operators must be an object")
        for column, operator in self._filter_operators.items():
            if (
                not isinstance(operator, str)
                or column not in supported_columns
                or operator not in {"IN", "NOT IN", "ILIKE", "NOT ILIKE"}
            ):
                raise ValueError("Unsupported parent filter operator or column")
            values = self._applied_filters.get(column)
            if not isinstance(values, list) or not values:
                raise ValueError("Parent filter values must be a nonempty list")
            if operator in {"ILIKE", "NOT ILIKE"} and (
                len(values) != 1 or not isinstance(values[0], str) or not values[0]
            ):
                raise ValueError("Pattern filters require exactly one string")
        self._validate_search()
        unknown_columns = set(self._columns) - set(supported_columns)
        if unknown_columns:
            raise ValueError(f"Unsupported columns: {sorted(unknown_columns)}")

    def _validate_search(self) -> None:
        if not isinstance(self._search, dict):
            raise ValueError("search must be an object")
        if self._search and (
            self._search.get("column") not in self._columns
            or not isinstance(self._search.get("value"), str)
            or not self._search["value"].strip()
            or len(self._search["value"]) > 1000
        ):
            raise ValueError("Search requires a requested column and a keyword")

    def _activate_request_identity(self) -> None:
        # 功能审计（可重写规格）：级联筛选选项的请求身份激活
        # - 功能目的与触发方式：级联筛选命令在解析数据集 RLS 前调用，确保
        #   JWT 请求的当前用户已经完成验证和加载，避免 RLS 误用 Public 匿名身份。
        # - 输入契约：必须在 Flask request context 中执行；JWT 由现有
        #   Flask-JWT-Extended 配置解析，session cookie 请求可能没有 JWT。
        # - 输出契约：无 JWT 时保留既有 g.user；有效 JWT 时将已验证的用户写入
        #   g.user；无 request context 时不改变任何状态。
        # - 处理流程与业务规则：调用 verify_jwt_in_request(optional=True)；返回
        #   None 只表示没有 JWT，继续使用 session 身份；有 JWT 时读取
        #   jwt_current_user 并覆盖 g.user。不能用异常来判断“没有 JWT”。
        # - 状态与副作用：只更新当前 Flask 请求上下文，不写数据库、缓存或用户会话。
        # - 外部依赖：复用 Flask-JWT-Extended 的既有 JWT 验证、用户加载和异常语义。
        # - 异常与边界：无效、过期、撤销 JWT 或用户加载失败的异常必须向上抛出，
        #   在数据集 RLS 和 engine.execute 前终止请求，禁止回退旧身份而扩大可见范围。
        # - 不变量与约束：session-only 请求行为不变；JWT 请求必须使用已验证用户；
        #   安全失败采用 fail-closed。
        # - 验证方式：请求 context 下分别验证无 JWT、有效 JWT、无效 JWT，且无效
        #   JWT 时不发生数据库 engine.execute。
        if not has_request_context():
            return
        jwt_result = verify_jwt_in_request(optional=True)
        if jwt_result is not None:
            g.user = jwt_current_user  # 触发 load_user_jwt，使用已验证用户

    # 功能审计（可重写规格）：级联筛选选项的行级权限执行
    # - 功能目的与触发方式：看板级联筛选请求由 run 触发。
    #   返回当前用户可见的数据集维度值。
    # - 输入契约：已校验的看板、数据集、目标列、父级筛选值和时间范围。
    #   数据集 RLS 使用 Superset 当前用户上下文解析。
    # - 输出契约：每列返回去重、排序、限量后的选项，不能包含规则外值。
    # - 处理流程：先激活请求身份(JWT→g.user)，再解析时间和 RLS，
    #   并按目标数据库方言编译完整谓词；
    #   无 RLS 或纯常量 bi_rls 谓词（缓存键包含编译后 RLS 摘要）可读写短期缓存，
    #   其余动态/自定义 RLS 不进入共享进程缓存，各列分组前必须应用原权限谓词。
    # - 业务规则：复用 dataset.get_sqla_row_level_filters 的角色与模板语义。
    #   RLS 为空或仅为纯常量 bi_rls 谓词时可复用短期缓存（按编译后 RLS 隔离）。
    # - 状态与副作用：只读数据库；动态/自定义 RLS 响应不得进入共享进程缓存。
    # - 外部依赖：SqlaTable、当前 Flask 用户、security_manager 和原生筛选元数据。
    # - 异常与边界：RLS 模板解析或方言编译失败时请求失败，不能退回无 RLS 查询。
    #   无 RLS 数据集继续使用既有缓存。
    # - 不变量与约束：每列只能从满足完整 RLS 条件的行中选取，
    #   不改变组内 OR、组间 AND、父筛选和时间条件的优先级；缓存、默认值或空
    #   规则均不得扩大可见范围。
    # - 验证方式：级联筛选单测覆盖 RLS 与缓存隔离。
    #   部署后以受限角色实际请求复核。
    def _format_rows(self, rows: list[Any]) -> dict[str, dict[str, Any]]:
        result = {
            column: {
                "colnames": [column],
                "coltypes": [GENERIC_STRING_TYPE],
                "data": [],
                "rowcount": 0,
            }
            for column in self._columns
        }
        for row in rows:
            column = row["__column"]
            if column not in result:
                continue
            result[column]["data"].append({column: row["__value"]})
        for column_result in result.values():
            column_result["rowcount"] = len(column_result["data"])
        return result

    def _schedule_swr_refresh(
        self,
        cache_key: str,
        since: datetime | None,
        until: datetime | None,
        rls_clauses: list[str],
        version: str | None,
    ) -> None:
        shared = _get_shared_cache()
        if shared is None or not has_app_context():
            return
        lock_key = f"{_redis_cache_key(cache_key)}:refresh"
        try:
            if hasattr(shared, "add") and not shared.add(lock_key, "1", timeout=30):
                return
        except Exception:
            return

        app = current_app._get_current_object()
        # Capture only immutable scalars + pre-compiled constant RLS strings
        # so the background thread never touches request context or ORM objects.
        refresh_command = GetCascadeFilterOptionsCommand(
            dashboard_id=self._dashboard_id,
            dataset_id=self._dataset_id,
            columns=list(self._columns),
            applied_filters=deepcopy(self._applied_filters),
            time_range=self._time_range,
            limit=self._limit,
            time_ranges=list(self._time_ranges) if self._time_ranges is not None else None,
            time_column=self._time_column,
            filter_operators=dict(self._filter_operators),
            search=dict(self._search) if self._search else None,
            comparison_time_ranges=(
                list(self._comparison_time_ranges)
                if self._comparison_time_ranges is not None
                else None
            ),
            time_offsets=list(self._time_offsets) if self._time_offsets is not None else None,
        )
        compiled_rls = list(rls_clauses)

        def _worker() -> None:
            try:
                with app.app_context():
                    dataset = refresh_command._get_dataset()
                    with dataset.database.get_sqla_engine(
                        catalog=dataset.catalog,
                        schema=dataset.schema,
                    ) as engine:
                        statement, params = refresh_command._build_statement(
                            dataset, since, until, compiled_rls, engine=engine
                        )
                        rows = engine.execute(statement, params).mappings().all()
                    fresh_result = refresh_command._format_rows(rows)
                    _write_cache(cache_key, refresh_command._dataset_id, fresh_result, version)
            except Exception:
                logger.warning(
                    "Background SWR refresh failed for cascade_filter_options "
                    "dashboard_id=%s dataset_id=%s",
                    refresh_command._dashboard_id,
                    refresh_command._dataset_id,
                    exc_info=True,
                )
            finally:
                try:
                    shared.delete(lock_key)
                except Exception:
                    pass
                with app.app_context():
                    db.session.remove()

        threading.Thread(target=_worker, daemon=True).start()

    def _log_if_slow(
        self,
        started_at: float,
        cache_status: str,
    ) -> None:
        duration_ms = (time.perf_counter() - started_at) * 1000.0
        if duration_ms >= CASCADE_FILTER_OPTIONS_SLOW_MS:
            logger.warning(
                "Slow cascade_filter_options: dashboard_id=%s dataset_id=%s "
                "columns=%s duration_ms=%.1f cache=%s compact=%s search=%s",
                self._dashboard_id,
                self._dataset_id,
                self._columns,
                duration_ms,
                cache_status,
                self._last_used_compact_source,
                bool(self._search),
            )

    def _run_with_singleflight(
        self,
        cache_key: str,
        dataset_id: int,
        version: str | None,
        loader: Any,
    ) -> tuple[dict[str, dict[str, Any]], str]:
        wait_event: threading.Event | None = None
        own_event: threading.Event | None = None
        with _cache_lock:
            existing = _inflight_events.get(cache_key)
            if existing is not None:
                wait_event = existing
            else:
                own_event = threading.Event()
                _inflight_events[cache_key] = own_event

        if wait_event is not None:
            wait_event.wait(timeout=15.0)
            cached, status, _ = _read_cache(cache_key, dataset_id)
            if cached is not None:
                return cached, f"singleflight_{status}"
            result = loader()
            _write_cache(cache_key, dataset_id, result, version)
            return result, "miss"

        try:
            result = loader()
            _write_cache(cache_key, dataset_id, result, version)
            return result, "miss"
        finally:
            with _cache_lock:
                if _inflight_events.get(cache_key) is own_event:
                    _inflight_events.pop(cache_key, None)
            if own_event is not None:
                own_event.set()

    def run(self) -> dict[str, dict[str, Any]]:
        started_at = time.perf_counter()
        self._last_used_compact_source = False
        self.validate()
        self._activate_request_identity()
        since, until = self._resolve_time_range()
        dataset = self._get_dataset()
        rls_filters = list(dataset.get_sqla_row_level_filters())
        cache_key = self._get_cache_key()
        cache_version: str | None = None
        if not rls_filters:
            cached_result, cache_status, cache_version = _read_cache(
                cache_key, self._dataset_id
            )
            if cached_result is not None:
                if cache_status == "redis_stale":
                    self._schedule_swr_refresh(
                        cache_key, since, until, [], cache_version
                    )
                self._log_if_slow(started_at, cache_status)
                return cached_result

            def _load_no_rls() -> dict[str, dict[str, Any]]:
                with dataset.database.get_sqla_engine(
                    catalog=dataset.catalog,
                    schema=dataset.schema,
                ) as engine:
                    statement, params = self._build_statement(
                        dataset, since, until, [], engine=engine
                    )
                    rows = engine.execute(statement, params).mappings().all()
                return self._format_rows(rows)

            result, final_status = self._run_with_singleflight(
                cache_key, self._dataset_id, cache_version, _load_no_rls
            )
            self._log_if_slow(started_at, final_status)
            return result

        with dataset.database.get_sqla_engine(
            catalog=dataset.catalog,
            schema=dataset.schema,
        ) as engine:
            rls_clauses = self._compile_rls_clauses(rls_filters, engine.dialect)
            if rls_clauses and all(_is_cacheable_bi_rls(rule) for rule in rls_clauses):
                cache_key = self._get_cache_key(rls_clauses)
                cached_result, cache_status, cache_version = _read_cache(
                    cache_key, self._dataset_id
                )
                if cached_result is not None:
                    if cache_status == "redis_stale":
                        self._schedule_swr_refresh(
                            cache_key, since, until, rls_clauses, cache_version
                        )
                    self._log_if_slow(started_at, cache_status)
                    return cached_result

                def _load_cacheable_rls() -> dict[str, dict[str, Any]]:
                    statement, params = self._build_statement(
                        dataset, since, until, rls_clauses, engine=engine
                    )
                    rows = engine.execute(statement, params).mappings().all()
                    return self._format_rows(rows)

                result, final_status = self._run_with_singleflight(
                    cache_key, self._dataset_id, cache_version, _load_cacheable_rls
                )
                self._log_if_slow(started_at, final_status)
                return result

            statement, params = self._build_statement(
                dataset, since, until, rls_clauses, engine=engine
            )
            rows = engine.execute(statement, params).mappings().all()

        result = self._format_rows(rows)
        self._log_if_slow(started_at, "bypass_rls")
        return result

    def _get_cache_key(self, rls_clauses: list[str] | None = None) -> str:
        payload: dict[str, Any] = {
            "dashboard_id": self._dashboard_id,
            "dataset_id": self._dataset_id,
            "columns": self._columns,
            "applied_filters": self._applied_filters,
            "filter_operators": self._filter_operators,
            "search": self._search,
            "time_range": self._time_range,
            "time_ranges": self._time_ranges,
            "time_column": self._time_column,
            "comparison_time_ranges": self._comparison_time_ranges,
            "time_offsets": self._time_offsets,
            "limit": self._limit,
        }
        if rls_clauses:
            payload["rls_sha256"] = hashlib.sha256(
                json.dumps(rls_clauses, ensure_ascii=False).encode("utf-8")
            ).hexdigest()
        return json.dumps(
            payload,
            sort_keys=True,
            default=str,
        )

    def _get_dataset(self) -> SqlaTable:
        return (
            db.session.query(SqlaTable).filter(SqlaTable.id == self._dataset_id).one()
        )

    @staticmethod
    def _compile_rls_clauses(
        rls_filters: list[Any],
        dialect: Any,
    ) -> list[str]:
        # RLS 可能是包含 OR 的 BooleanClauseList；必须以实际方言编译并整体加括号，
        # 才能安全地与原始 SQL 的父筛选和时间条件使用 AND 连接。嵌入新的
        # TextClause 前还原方言为 DBAPI 预转义的百分号，避免二次编译时重复转义。
        try:
            compiled_filters = [
                str(
                    rls_filter.compile(
                        dialect=dialect,
                        compile_kwargs={"literal_binds": True},
                    )
                )
                for rls_filter in rls_filters
            ]
        except Exception as ex:
            raise ValueError("Unable to compile row level security filters") from ex
        if dialect.identifier_preparer._double_percents:
            compiled_filters = [
                predicate.replace("%%", "%") for predicate in compiled_filters
            ]
        return [f"({predicate})" for predicate in compiled_filters]

    def _get_filter_metadata(self) -> dict[str, Any]:
        if self._filter_metadata is None:
            self._filter_metadata = self._get_dashboard_filter_metadata()
        return self._filter_metadata

    def _get_dashboard_filter_metadata(self) -> dict[str, Any]:
        dashboard = (
            db.session.query(Dashboard).filter(Dashboard.id == self._dashboard_id).one()
        )
        dashboard_metadata = json.loads(dashboard.json_metadata or "{}")
        filter_configs = dashboard_metadata.get("native_filter_configuration") or []
        filters_by_id = {
            filter_config.get("id"): filter_config for filter_config in filter_configs
        }
        columns: list[str] = []
        parent_columns_by_column: dict[str, list[str]] = {}
        chart_datasources = {
            chart.id: chart.datasource_id for chart in (dashboard.slices or [])
        }
        applicable_time_filter_count = 0
        time_columns: set[str] = set()
        time_filter_scope_ambiguous = False

        for filter_config in filter_configs:
            if filter_config.get("filterType") == "filter_custom_time":
                targets = [
                    target
                    for target in filter_config.get("targets") or []
                    if target.get("datasetId") is not None
                ]
                if targets:
                    if any(
                        target.get("datasetId") == self._dataset_id
                        for target in targets
                    ):
                        applicable_time_filter_count += 1
                        time_columns.update(
                            target["column"]["name"]
                            for target in targets
                            if target.get("datasetId") == self._dataset_id
                            and isinstance(
                                (target.get("column") or {}).get("name"), str
                            )
                        )
                else:
                    chart_ids = filter_config.get("chartsInScope")
                    if chart_ids is None:
                        time_filter_scope_ambiguous = True
                        continue
                    if not chart_ids:
                        continue
                    scoped_datasources = [
                        chart_datasources.get(chart_id) for chart_id in chart_ids
                    ]
                    if any(
                        datasource_id is None for datasource_id in scoped_datasources
                    ):
                        time_filter_scope_ambiguous = True
                    elif self._dataset_id in scoped_datasources:
                        applicable_time_filter_count += 1
                continue
            if filter_config.get("filterType") != "filter_select":
                continue
            target = (filter_config.get("targets") or [{}])[0]
            if target.get("datasetId") != self._dataset_id:
                continue
            column = (target.get("column") or {}).get("name")
            if not column:
                continue

            columns.append(column)
            parent_columns: list[str] = []
            for parent_id in filter_config.get("cascadeParentIds") or []:
                parent_filter = filters_by_id.get(parent_id) or {}
                parent_target = (parent_filter.get("targets") or [{}])[0]
                if parent_target.get("datasetId") != self._dataset_id:
                    continue
                parent_column = (parent_target.get("column") or {}).get("name")
                if parent_column:
                    parent_columns.append(parent_column)
            parent_columns_by_column[column] = parent_columns

        return {
            "columns": columns,
            "parent_columns_by_column": parent_columns_by_column,
            "applicable_time_filter_count": applicable_time_filter_count,
            "time_filter_scope_ambiguous": time_filter_scope_ambiguous,
            "time_columns": time_columns,
        }

    def _get_compact_source_config(self, dataset: SqlaTable) -> dict[str, Any] | None:
        raw_extra = getattr(dataset, "extra", None)
        if isinstance(raw_extra, str) and raw_extra.strip():
            try:
                raw_extra = json.loads(raw_extra)
            except (TypeError, ValueError):
                raw_extra = None
        if isinstance(raw_extra, dict):
            cfg = raw_extra.get("cascade_source")
            if isinstance(cfg, dict) and isinstance(cfg.get("table"), str) and cfg["table"].strip():
                raw_calc = cfg.get("allow_calculated_columns")
                allowed_calc = (
                    frozenset(
                        col for col in raw_calc if isinstance(col, str) and col
                    )
                    if isinstance(raw_calc, list)
                    else frozenset()
                )
                return {
                    "table": cfg["table"].strip(),
                    "date_mode": cfg.get("date_mode") or "column",
                    "time_column": cfg.get("time_column") or getattr(dataset, "main_dttm_col", None),
                    "allow_calculated_columns": allowed_calc,
                }
        if (
            self._dataset_id == 184
            and dataset.table_name == "profit_dws_daily_v3_usd"
            and dataset.schema == "public"
        ):
            return {
                "table": "public.profit_v3_cascade_source",
                "date_mode": "active_days_daterange",
                "time_column": "biz_day",
                "allow_calculated_columns": frozenset(),
            }
        return None

    @staticmethod
    def _resolve_compact_source_columns(
        engine: Engine,
        dataset: SqlaTable,
        source_rel: str,
        base_rel: str,
    ) -> frozenset[str] | None:
        db_id = getattr(dataset, "database_id", None)
        cache_key = (db_id, source_rel, base_rel) if isinstance(db_id, int) else None
        if cache_key is not None:
            with _cache_lock:
                cached = _cascade_source_meta_cache.get(cache_key)
                if cached and time.monotonic() - cached[0] <= CASCADE_SOURCE_META_TTL_SECONDS:
                    return cached[1]

        raw = engine.execute(
            text(
                "SELECT CASE "
                "WHEN has_table_privilege(to_regclass(:source_rel), 'SELECT') "
                "AND NOT row_security_active(:base_rel) "
                "THEN COALESCE(("
                "SELECT string_agg(attname::text, ',') "
                "FROM pg_attribute "
                "WHERE attrelid = to_regclass(:source_rel) "
                "AND attnum > 0 AND NOT attisdropped"
                "), '') "
                "ELSE NULL END"
            ),
            {"source_rel": source_rel, "base_rel": base_rel},
        ).scalar()
        if raw is True:
            columns: frozenset[str] | None = PROFIT_OPTION_COLUMNS
        elif isinstance(raw, str) and raw:
            columns = frozenset(col for col in raw.split(",") if col)
        else:
            columns = None

        if cache_key is not None:
            with _cache_lock:
                _cascade_source_meta_cache[cache_key] = (time.monotonic(), columns)
        return columns

    def _build_statement(  # noqa: C901
        self,
        dataset: SqlaTable,
        since: datetime | None,
        until: datetime | None,
        rls_clauses: list[str],
        *,
        engine: Engine | None = None,
    ) -> tuple[Any, dict[str, Any]]:
        self._last_used_compact_source = False
        table_name = get_dataset_table_name(dataset)
        params: dict[str, Any] = {}
        bindparams = []
        metadata = self._get_filter_metadata()
        ranges = self._option_time_ranges(since, until)
        configured_columns = metadata.get("time_columns", set())
        time_column = self._time_column or (
            next(iter(configured_columns))
            if len(configured_columns) == 1
            else getattr(dataset, "main_dttm_col", None)
        )
        if self._time_column is not None and (
            self._time_column not in configured_columns
            if configured_columns
            else self._time_column != getattr(dataset, "main_dttm_col", None)
        ):
            raise ValueError("Time column must match the configured time filter")
        if ranges is not None and not time_column:
            raise ValueError("Comparison options require a bound time column")
        calculated_columns = {
            column.column_name: column
            for column in dataset.columns
            if column.expression
        }

        def column_sql(name: str) -> str:
            # Resolve only used expressions through the same path as chart queries.
            column = calculated_columns.get(name)
            if column is None:
                return quote_identifier(name)
            expression = column.get_sqla_col(
                template_processor=dataset.get_template_processor()
            )
            return f"({expression})"

        time_expression = column_sql(time_column) if time_column else None
        source_filters = list(rls_clauses)
        if ranges is not None:
            if not ranges or not time_column:
                raise ValueError(
                    "Point selection requires a time column and nonempty ranges"
                )
            clauses = []
            for index, (start, end) in enumerate(ranges):
                params[f"range_{index}_since"] = start
                params[f"range_{index}_until"] = end
                clauses.append(
                    f"({time_expression} >= :range_{index}_since "
                    f"AND {time_expression} < :range_{index}_until)"
                )
            source_filters.append("(" + " OR ".join(clauses) + ")")
        elif since is not None and time_column:
            source_filters.append(f"{time_expression} >= :since")
            params["since"] = since
        if ranges is None and until is not None and time_column:
            source_filters.append(f"{time_expression} < :until")
            params["until"] = until

        scope_columns = set(self._columns)
        scope_columns.update(
            parent
            for column in self._columns
            for parent in metadata["parent_columns_by_column"].get(column, [])
            if self._applied_filters.get(parent)
        )
        used_calculated = scope_columns & set(calculated_columns)
        physical_only = not used_calculated

        # Resolve optional compact/pre-aggregated option source (metadata-driven or
        # built-in profit_v3_cascade_source) for both multi-column batches and
        # single-column searches.
        compact_cfg = self._get_compact_source_config(dataset)
        if compact_cfg is not None:
            allowed_calc = compact_cfg.get("allow_calculated_columns") or frozenset()
            if not used_calculated.issubset(allowed_calc):
                compact_cfg = None
        if compact_cfg is not None and engine is not None:
            date_mode = compact_cfg["date_mode"]
            source_rel = compact_cfg["table"]
            base_rel = (
                f"{dataset.schema}.{dataset.table_name}"
                if dataset.schema
                else dataset.table_name
            )
            rls_allowed = all(_is_compact_profit_rls(rule) for rule in rls_clauses)
            selected = ranges
            if selected is None and since is not None and until is not None:
                selected = [(since, until)]
            has_time_filter = bool(
                ranges is not None or since is not None or until is not None
            )
            date_ok = True
            required_cols = set(scope_columns - used_calculated)
            if date_mode == "active_days_daterange":
                cfg_time_col = compact_cfg.get("time_column")
                date_ok = bool(
                    selected
                    and cfg_time_col
                    and time_expression == quote_identifier(cfg_time_col)
                    and all(
                        value.tzinfo is None and value.time() == datetime.min.time()
                        for interval in selected
                        for value in interval
                    )
                    and all(left < right for left, right in selected)
                )
            elif date_mode == "column" and has_time_filter:
                date_ok = bool(
                    time_column and time_expression == quote_identifier(time_column)
                )
                if date_ok and time_column:
                    required_cols.add(time_column)
            is_real_db = isinstance(getattr(dataset, "database_id", None), int)
            static_cols_ok = is_real_db or (
                date_mode != "active_days_daterange"
                or scope_columns <= PROFIT_OPTION_COLUMNS
            )
            if rls_allowed and date_ok and static_cols_ok:
                available_cols = self._resolve_compact_source_columns(
                    engine, dataset, source_rel, base_rel
                )
                if available_cols is not None and required_cols <= available_cols:
                    table_name = quote_table_name(source_rel)
                    self._last_used_compact_source = True
                    if date_mode == "active_days_daterange" and selected:
                        day_ranges = []
                        for index, _ in enumerate(selected):
                            start = (
                                f":range_{index}_since"
                                if ranges is not None
                                else ":since"
                            )
                            end = (
                                f":range_{index}_until"
                                if ranges is not None
                                else ":until"
                            )
                            day_ranges.append(
                                f"active_days && daterange(CAST({start} AS date), CAST({end} AS date), '[)')"
                            )
                        params["first_month"] = (
                            min(a for a, _ in selected).date().replace(day=1)
                        )
                        params["end_date"] = max(b for _, b in selected).date()
                        source_filters = [
                            *rls_clauses,
                            "month_start >= :first_month AND month_start < :end_date",
                            "(" + " OR ".join(day_ranges) + ")",
                        ]

        # Default-fast single scan for ALL multi-column datasets (tables & views):
        # scan and filter the underlying relation once, projecting only required columns.
        source_cte = ""
        cte_projected = False
        if len(self._columns) > 1 and (physical_only or self._last_used_compact_source):
            projection = ", ".join(
                f"{column_sql(col)} AS {quote_identifier(col)}"
                if col in calculated_columns
                else quote_identifier(col)
                for col in sorted(scope_columns)
            )
            where = " AND ".join(source_filters) or "TRUE"
            dialect_name = getattr(getattr(engine, "dialect", None), "name", "postgresql")
            materialized = "MATERIALIZED " if dialect_name == "postgresql" else ""
            source_cte = (
                f"WITH cascade_source AS {materialized}"
                f"(SELECT {projection} FROM {table_name} WHERE {where})"
            )
            table_name = "cascade_source"
            source_filters = []
            cte_projected = True

        def subquery_column_sql(name: str) -> str:
            return quote_identifier(name) if cte_projected else column_sql(name)

        subqueries = []
        for column_index, column in enumerate(self._columns):
            quoted_column = subquery_column_sql(column)
            where_clauses = [f"{quoted_column} IS NOT NULL", *source_filters]
            params[f"column_{column_index}"] = column
            params[f"limit_{column_index}"] = self._limit

            if self._search.get("column") == column:
                where_clauses.append(f"CAST({quoted_column} AS TEXT) ILIKE :search")
                keyword = self._search["value"]
                escaped = (
                    keyword.replace("\\", "\\\\")
                    .replace("%", "\\%")
                    .replace("_", "\\_")
                )
                params["search"] = f"%{escaped}%"

            parent_columns = metadata["parent_columns_by_column"].get(column, [])
            for parent_index, parent_column in enumerate(parent_columns):
                values = [
                    value
                    for value in self._applied_filters.get(parent_column, [])
                    if value is not None and value != ""
                ]
                if values:
                    param_name = f"column_{column_index}_parent_{parent_index}_values"
                    operator = self._filter_operators.get(parent_column, "IN")
                    is_pattern = operator in {"ILIKE", "NOT ILIKE"}
                    parent_expression = subquery_column_sql(parent_column)
                    parent_expression = (
                        f"CAST({parent_expression} AS TEXT)"
                        if is_pattern
                        else parent_expression
                    )
                    where_clauses.append(
                        f"{parent_expression} {operator} :{param_name}"
                    )
                    params[param_name] = values[0] if is_pattern else values
                    bindparams.append(bindparam(param_name, expanding=not is_pattern))

            subqueries.append(
                f"""
SELECT
  :column_{column_index} AS __column,
  to_jsonb({quoted_column}) AS __value,
  {quoted_column}::text AS __sort
FROM {table_name}
WHERE {" AND ".join(where_clauses)}
GROUP BY {quoted_column}
ORDER BY {quoted_column} ASC
LIMIT :limit_{column_index}
"""
            )

        sql = f"""{source_cte}
SELECT __column, __value
FROM (
  {" UNION ALL ".join(f"SELECT * FROM ({subquery}) AS cascade_options_{index}" for index, subquery in enumerate(subqueries))}
) AS cascade_options
ORDER BY __column ASC, __sort ASC
"""
        statement = text(sql)
        if bindparams:
            statement = statement.bindparams(*bindparams)
        return statement, params

    def _option_time_ranges(  # noqa: C901
        self, since: datetime | None, until: datetime | None
    ) -> list[tuple[datetime, datetime]] | None:
        """Union A/B candidates on one column; preserve other filters and RLS."""
        if self._time_column is not None and not isinstance(self._time_column, str):
            raise ValueError("Time column must be a string")
        if self._time_offsets is not None and (
            not isinstance(self._time_offsets, list)
            or len(self._time_offsets) > 16
            or any(
                not isinstance(offset, str) or not offset.strip() or len(offset) > 100
                for offset in self._time_offsets
            )
        ):
            raise ValueError("Invalid comparison offsets")
        if self._comparison_time_ranges is None and not self._time_offsets:
            return (
                parse_selected_time_ranges(self._time_ranges)
                if self._time_ranges is not None
                else None
            )
        if since is None or until is None:
            raise ValueError("Comparison options require finite current dates")
        ranges = (
            parse_selected_time_ranges(self._time_ranges)
            if self._time_ranges is not None
            else [(since, until)]
        )
        current_ranges = list(ranges)
        if self._comparison_time_ranges is not None:
            comparison = parse_selected_time_ranges(self._comparison_time_ranges)
            if not comparison:
                raise ValueError("Comparison ranges must not be empty")
            ranges.extend(comparison)
        if self._time_offsets is not None:
            for offset in self._time_offsets:
                if offset == PREVIOUS_SELECTED_PERIOD:
                    continue
                for start, end in current_ranges:
                    try:
                        left, right = get_since_until_from_time_range(
                            f"{start.isoformat()} : {end.isoformat()}",
                            time_shift=offset,
                        )
                    except (AttributeError, TypeError, ValueError, OverflowError) as ex:
                        raise ValueError("Invalid comparison offset") from ex
                    # The legacy parser treats unknown text as a zero shift.
                    if (
                        left is None
                        or right is None
                        or left >= right
                        or (left, right) == (start, end)
                    ):
                        raise ValueError(
                            "Comparison offsets require different finite dates"
                        )
                    ranges.append((left, right))
                    if len(ranges) > 10000:
                        raise ValueError("Comparison options exceed 10000 ranges")
        ranges = list(dict.fromkeys(ranges))
        if len(ranges) > 10000:
            raise ValueError("Comparison options exceed 10000 ranges")
        return ranges

    # Applicable time filters must resolve to a valid, scoped range. Point
    # selections retain gaps; their envelope is not an alternative query range.
    def _resolve_time_range(self) -> tuple[datetime | None, datetime | None]:
        metadata = self._get_filter_metadata()
        if metadata.get("time_filter_scope_ambiguous"):
            raise ValueError("Cannot resolve applicable dashboard time filter scope")

        if self._time_ranges is not None:
            ranges = parse_selected_time_ranges(self._time_ranges)
            if (
                not ranges
                or not isinstance(self._time_column, str)
                or self._time_column not in metadata.get("time_columns", set())
            ):
                raise ValueError(
                    "Point selection requires nonempty ranges "
                    "and the configured time column"
                )
            start, end = ranges[0][0], max(right for _, right in ranges)
            expected = f"{start:%Y-%m-%d} : {end:%Y-%m-%d}"
            if self._time_range != expected:
                raise ValueError("Point ranges and time_range envelope conflict")
            return start, end

        if self._time_range is None:
            if metadata.get("applicable_time_filter_count", 0):
                raise ValueError(
                    "time_range is required when a dashboard time filter applies"
                )
            return None, None

        if not isinstance(self._time_range, str) or not self._time_range.strip():
            raise ValueError("time_range must be a non-empty string")

        try:
            since, until = get_since_until_from_time_range(self._time_range)
        except (AttributeError, TypeError, ValueError, OverflowError) as ex:
            raise ValueError("time_range is invalid") from ex
        if since is None and until is None:
            raise ValueError("time_range has no valid since or until boundary")
        return since, until
