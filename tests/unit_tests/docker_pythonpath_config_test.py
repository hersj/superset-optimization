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

from pathlib import Path
from runpy import run_path

import pytest
from pytest_mock import MockerFixture


@pytest.fixture(autouse=True)
def config_cache(mocker: MockerFixture) -> None:
    mocker.patch("flask_caching.backends.filesystemcache.FileSystemCache")


def test_dashboard_defer_data_is_enabled_in_final_feature_flags() -> None:
    config_path = (
        Path(__file__).resolve().parents[2]
        / "docker"
        / "pythonpath_dev"
        / "superset_config.py"
    )

    config = run_path(str(config_path))
    feature_flags = config["FEATURE_FLAGS"]

    assert feature_flags["DASHBOARD_VIRTUALIZATION_DEFER_DATA"] is True
    assert feature_flags["ENABLE_EXTENSIONS"] is True
    assert config["EXTENSIONS_PATH"] == "/app/extensions"


def test_fiscal_year_time_grain_is_configured_for_postgresql() -> None:
    config_path = (
        Path(__file__).resolve().parents[2]
        / "docker"
        / "pythonpath_dev"
        / "superset_config.py"
    )

    config = run_path(str(config_path))

    assert config["TIME_GRAIN_ADDONS"]["P1Y_FISCAL"] == "Fiscal Year (Apr start)"
    assert (
        config["TIME_GRAIN_ADDON_EXPRESSIONS"]["postgresql"]["P1Y_FISCAL"]
        == "DATE_TRUNC('year', {col} - INTERVAL '3 months') + INTERVAL '3 months'"
    )
