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

"""Reload the versioned proxy only after a certificate renewal succeeded."""

from pathlib import Path
import subprocess

marker = Path(
    "/superset/upgrades/superset-6.1.0-20261112/mcp-private/tls/.reload-nginx"
)
if marker.exists():
    subprocess.run(
        ["/www/server/nginx/sbin/nginx", "-t"], check=True, capture_output=True
    )
    subprocess.run(["/www/server/nginx/sbin/nginx", "-s", "reload"], check=True)
    marker.unlink()
