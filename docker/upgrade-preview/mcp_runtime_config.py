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

"""MCP process configuration; reuse Superset login tokens and existing RBAC."""

import runpy

globals().update(
    runpy.run_path("/app/operator-registration/operator_registration_config.py")
)
MCP_AUTH_ENABLED = True
MCP_DEV_USERNAME = None
MCP_RBAC_ENABLED = True
MCP_JWT_ALGORITHM = "HS256"
MCP_JWT_SECRET = globals().get("JWT_SECRET_KEY") or SECRET_KEY  # noqa: F821
MCP_JWT_ISSUER = globals().get("JWT_DECODE_ISSUER")
MCP_JWT_AUDIENCE = globals().get("JWT_DECODE_AUDIENCE")
MCP_SERVICE_URL = "https://superset.kakanuo.com"
SUPERSET_WEBSERVER_ADDRESS = "http://superset_app:8088"
WEBDRIVER_BASEURL_USER_FRIENDLY = MCP_SERVICE_URL
MCP_CACHE_CONFIG = {"enabled": False}
