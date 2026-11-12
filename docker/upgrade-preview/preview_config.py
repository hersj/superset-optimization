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

import os
import runpy
from pathlib import Path

# Private registration code and credentials stay on the server's read-only mounts.
globals().update(
    {
        key: value
        for key, value in runpy.run_path(
            "/app/operator-registration/operator_registration_config.py"
        ).items()
        if not key.startswith("__")
    }
)

assert os.environ["DATABASE_DB"] == "superset_upgrade_610_20261112"
assert os.environ["REDIS_HOST"] == "superset-upgrade-610-cache"
SESSION_COOKIE_NAME = "superset_upgrade_610_session"
SESSION_TYPE = "filesystem"
SESSION_FILE_DIR = str(Path(os.environ["SUPERSET_HOME"]) / "sessions")
SESSION_KEY_PREFIX = "superset_upgrade_610:"
APP_NAME = "Superset 6.1.0 升级预览"
WEBDRIVER_BASEURL = "http://web:8088/"
SQLLAB_ASYNC_TIME_LIMIT_SEC = 120
