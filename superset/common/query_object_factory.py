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

from typing import Any, cast, TYPE_CHECKING

from superset.common.chart_data import ChartDataResultType
from superset.common.query_object import QueryObject
from superset.common.utils.time_range_utils import get_since_until_from_query_object
from superset.constants import NO_TIME_RANGE
from superset.exceptions import QueryObjectValidationError
from superset.superset_typing import Column
from superset.utils.core import (
    apply_max_row_limit,
    DatasourceDict,
    DatasourceType,
    FilterOperator,
    get_x_axis_label,
    QueryObjectFilterClause,
)
from superset.utils.selected_time_ranges import parse_selected_time_ranges

if TYPE_CHECKING:
    from superset.connectors.sqla.models import BaseDatasource
    from superset.daos.datasource import DatasourceDAO


class QueryObjectFactory:  # pylint: disable=too-few-public-methods
    _config: dict[str, Any]
    _datasource_dao: DatasourceDAO

    def __init__(
        self,
        app_configurations: dict[str, Any],
        _datasource_dao: DatasourceDAO,
    ):
        self._config = app_configurations
        self._datasource_dao = _datasource_dao

    def create(  # pylint: disable=too-many-arguments
        self,
        parent_result_type: ChartDataResultType,
        datasource: DatasourceDict | None = None,
        extras: dict[str, Any] | None = None,
        row_limit: int | None = None,
        time_range: str | None = None,
        time_shift: str | None = None,
        server_pagination: bool | None = None,
        **kwargs: Any,
    ) -> QueryObject:
        datasource_model_instance = None
        if datasource:
            datasource_model_instance = self._convert_to_model(datasource)
        processed_extras = self._process_extras(extras)
        result_type = kwargs.setdefault("result_type", parent_result_type)

        # Process row limit taking server pagination into account
        row_limit = self._process_row_limit(
            row_limit, result_type, server_pagination=server_pagination
        )

        point_columns = {
            flt.get("col")
            for flt in kwargs.get("filters") or []
            if flt.get("op") == FilterOperator.TEMPORAL_RANGE
            and isinstance(flt.get("val"), list)
            and isinstance(flt.get("col"), str)
        }
        if point_columns:
            # A placeholder must not become an envelope that clips comparison history.
            kwargs["filters"] = [
                flt
                for flt in kwargs["filters"]
                if not (
                    flt.get("op") == FilterOperator.TEMPORAL_RANGE
                    and flt.get("val") == NO_TIME_RANGE
                    and isinstance(flt.get("col"), str)
                    and flt["col"] in point_columns
                )
            ]

        processed_time_range = self._process_time_range(
            time_range, kwargs.get("filters"), kwargs.get("columns")
        )
        # 无顶层包络的点选请求仍须支持比较；实际区间数组留给 SQL 精确过滤。
        if time_range is None and any(
            flt.get("op") == FilterOperator.TEMPORAL_RANGE
            and isinstance(flt.get("val"), list)
            for flt in kwargs.get("filters") or []
        ):
            time_range = processed_time_range
        query_object = QueryObject(
            datasource=datasource_model_instance,
            extras=processed_extras,
            row_limit=row_limit,
            time_range=time_range,
            time_shift=time_shift,
            **kwargs,
        )
        query_object.from_dttm, query_object.to_dttm = (
            get_since_until_from_query_object(query_object)
        )
        return query_object

    def _convert_to_model(self, datasource: DatasourceDict) -> BaseDatasource:
        return self._datasource_dao.get_datasource(
            datasource_type=DatasourceType(datasource["type"]),
            database_id_or_uuid=datasource["id"],
        )

    def _process_extras(
        self,
        extras: dict[str, Any] | None,
    ) -> dict[str, Any]:
        extras = extras or {}
        return extras

    def _process_row_limit(
        self,
        row_limit: int | None,
        result_type: ChartDataResultType,
        server_pagination: bool | None = None,
    ) -> int:
        """Process row limit taking into account server pagination.

        :param row_limit: The requested row limit
        :param result_type: The type of result being processed
        :param server_pagination: Whether server-side pagination is enabled
        :return: The processed row limit
        """
        default_row_limit = (
            self._config["SAMPLES_ROW_LIMIT"]
            if result_type == ChartDataResultType.SAMPLES
            else self._config["ROW_LIMIT"]
        )
        return apply_max_row_limit(
            row_limit or default_row_limit,
            server_pagination=server_pagination,
        )

    @staticmethod
    def _process_time_range(
        time_range: str | None,
        filters: list[QueryObjectFilterClause] | None = None,
        columns: list[Column] | None = None,
    ) -> str:
        if time_range is None:
            time_range = NO_TIME_RANGE
            temporal_flt = [
                flt
                for flt in filters or []
                if flt.get("op") == FilterOperator.TEMPORAL_RANGE
            ]
            if temporal_flt:
                # Use the temporal filter as the time range.
                # if the temporal filters uses x-axis as the temporal filter
                # then use it or use the first temporal filter
                x_axis_label = get_x_axis_label(columns)
                match_flt = [
                    flt for flt in temporal_flt if flt.get("col") == x_axis_label
                ]
                if match_flt:
                    time_range = cast(str, match_flt[0].get("val"))
                else:
                    time_range = cast(str, temporal_flt[0].get("val"))
        if isinstance(time_range, list):
            try:
                ranges = parse_selected_time_ranges(time_range)
            except ValueError as ex:
                raise QueryObjectValidationError(str(ex)) from ex
            # 仅用于时间轴/比较边界；不可替换 filters 中的精确并集，空集保留恒假条件。
            return (
                f"{ranges[0][0]:%Y-%m-%d} : {ranges[-1][1]:%Y-%m-%d}"
                if ranges
                else NO_TIME_RANGE
            )
        return time_range

    # light version of the view.utils.core
    # import view.utils require application context
    # Todo: move it and the view.utils.core to utils package
