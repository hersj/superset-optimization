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
import numpy as np
import pandas as pd
import pytest

from superset.common.query_object import QueryObject
from superset.exceptions import InvalidPostProcessingError


def test_exec_post_processing_returns_empty_df_without_failing():
    qo = QueryObject(
        post_processing=[
            {
                "operation": "pivot",
                "options": {
                    "index": ["biz_day"],
                    "columns": ["lt"],
                    "drop_missing_columns": False,
                    "aggregates": {
                        "sales": {"operator": "mean"},
                        "sales__2026-01-01 : 2026-06-01": {"operator": "mean"},
                    },
                },
            },
            {
                "operation": "rename",
                "options": {
                    "columns": {
                        "sales__2026-01-01 : 2026-06-01": "sales, 2026-01-01 : 2026-06-01"
                    },
                    "level": 0,
                    "inplace": True,
                },
            },
            {"operation": "flatten"},
        ]
    )
    empty = pd.DataFrame(
        columns=["biz_day", "lt", "sales", "sales__2026-01-01 : 2026-06-01"]
    )
    result = qo.exec_post_processing(empty)
    assert result.empty


def test_exec_post_processing_skips_rename_of_all_nan_comparison_dropped_by_pivot():
    qo = QueryObject(
        post_processing=[
            {
                "operation": "pivot",
                "options": {
                    "index": ["snapshot_month"],
                    "columns": [],
                    "drop_missing_columns": True,
                    "aggregates": {
                        "profit": {"operator": "mean"},
                        "profit__2022-01-01 : 2025-01-01": {"operator": "mean"},
                    },
                },
            },
            {
                "operation": "rename",
                "options": {
                    "columns": {
                        "profit__2022-01-01 : 2025-01-01": "profit, 2022-01-01 : 2025-01-01"
                    },
                    "level": 0,
                    "inplace": True,
                },
            },
            {"operation": "flatten"},
        ]
    )
    df = pd.DataFrame(
        {
            "snapshot_month": pd.to_datetime(["2026-01-01", "2027-01-01"]),
            "profit": [178535.17, np.nan],
            "profit__2022-01-01 : 2025-01-01": [np.nan, None],
        }
    )
    result = qo.exec_post_processing(df)
    assert len(result) == 1
    assert "profit" in result.columns
    assert float(result["profit"].iloc[0]) == pytest.approx(178535.17)


def test_exec_post_processing_handles_compare_after_pivot_drops_all_nan_offset():
    qo = QueryObject(
        post_processing=[
            {
                "operation": "pivot",
                "options": {
                    "index": ["biz_day"],
                    "columns": ["lt"],
                    "drop_missing_columns": True,
                    "aggregates": {
                        "sales": {"operator": "mean"},
                        "sales__2026-01-01 : 2026-06-01": {"operator": "mean"},
                    },
                },
            },
            {
                "operation": "compare",
                "options": {
                    "source_columns": ["sales"],
                    "compare_columns": ["sales__2026-01-01 : 2026-06-01"],
                    "compare_type": "percentage",
                    "drop_original_columns": True,
                },
            },
            {
                "operation": "rename",
                "options": {
                    "columns": {
                        "percentage__sales__sales__2026-01-01 : 2026-06-01": "2026-01-01 : 2026-06-01"
                    },
                    "level": 0,
                    "inplace": True,
                },
            },
            {"operation": "flatten"},
        ]
    )
    df = pd.DataFrame(
        {
            "biz_day": pd.to_datetime(["2026-07-01"]),
            "lt": ["LT1"],
            "sales": [100.0],
            "sales__2026-01-01 : 2026-06-01": [np.nan],
        }
    )
    result = qo.exec_post_processing(df)
    assert len(result) == 1
    assert "2026-01-01 : 2026-06-01, LT1" in result.columns
    assert pd.isna(result["2026-01-01 : 2026-06-01, LT1"].iloc[0])


def test_exec_post_processing_still_rejects_unknown_rename_column():
    qo = QueryObject(
        post_processing=[
            {
                "operation": "pivot",
                "options": {
                    "index": ["snapshot_month"],
                    "columns": [],
                    "drop_missing_columns": True,
                    "aggregates": {"profit": {"operator": "mean"}},
                },
            },
            {
                "operation": "rename",
                "options": {
                    "columns": {"nonexistent_col": "renamed"},
                    "level": 0,
                    "inplace": True,
                },
            },
        ]
    )
    df = pd.DataFrame(
        {
            "snapshot_month": pd.to_datetime(["2026-01-01"]),
            "profit": [100.0],
        }
    )
    with pytest.raises(InvalidPostProcessingError):
        qo.exec_post_processing(df)
