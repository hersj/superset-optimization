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

from datetime import datetime
from typing import Any

from flask import current_app

from superset.common.query_object import QueryObject
from superset.constants import NO_TIME_RANGE
from superset.utils.core import FilterOperator, get_x_axis_label
from superset.utils.date_parser import get_since_until
from superset.utils.selected_time_ranges import parse_selected_time_ranges


def get_since_until_from_time_range(
    time_range: str | None = None,
    time_shift: str | None = None,
    extras: dict[str, Any] | None = None,
) -> tuple[datetime | None, datetime | None]:
    return get_since_until(
        relative_start=(extras or {}).get(
            "relative_start", current_app.config["DEFAULT_RELATIVE_START_TIME"]
        ),
        relative_end=(extras or {}).get(
            "relative_end", current_app.config["DEFAULT_RELATIVE_END_TIME"]
        ),
        time_range=time_range,
        time_shift=time_shift,
        instant_time_comparison_range=(extras or {}).get(
            "instant_time_comparison_range"
        ),
    )


# pylint: disable=invalid-name
def get_since_until_from_query_object(
    query_object: QueryObject,
) -> tuple[datetime | None, datetime | None]:
    """Resolve the comparison period without replacing independent date filters."""
    if query_object.time_range and query_object.time_range != NO_TIME_RANGE:
        return get_since_until_from_time_range(
            time_range=query_object.time_range,
            time_shift=query_object.time_shift,
            extras=query_object.extras,
        )

    if query_object.from_dttm is not None or query_object.to_dttm is not None:
        # These bounds were resolved before legacy granularity consumed its filter.
        return query_object.from_dttm, query_object.to_dttm

    filters = [
        flt
        for flt in query_object.filter
        if flt.get("op") == FilterOperator.TEMPORAL_RANGE
        and flt.get("val") not in (None, "", NO_TIME_RANGE)
    ]
    columns = {flt["col"] for flt in filters}
    bound_column = next(
        (
            column
            for column in (
                query_object.granularity,
                get_x_axis_label(query_object.columns),
                getattr(query_object.datasource, "main_dttm_col", None),
            )
            if column in columns
        ),
        next(iter(columns)) if len(columns) == 1 else None,
    )
    if bound_column is None:
        return None, None

    starts: list[datetime] = []
    ends: list[datetime] = []
    for flt in filters:
        if flt["col"] != bound_column:
            continue
        time_range = flt["val"]
        if isinstance(time_range, list):
            ranges = parse_selected_time_ranges(time_range)
            if not ranges:
                return None, None
            time_range = f"{ranges[0][0]:%Y-%m-%d} : {ranges[-1][1]:%Y-%m-%d}"
        start, end = get_since_until_from_time_range(
            time_range=time_range,
            time_shift=query_object.time_shift,
            extras=query_object.extras,
        )
        if start is not None:
            starts.append(start)
        if end is not None:
            ends.append(end)
    # Same-column SQL predicates are ANDed; comparison uses their intersection.
    return max(starts, default=None), min(ends, default=None)
