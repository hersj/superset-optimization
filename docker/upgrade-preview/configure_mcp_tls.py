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

"""Install the versioned MCP TLS proxy after checking nginx configuration."""

import argparse
from pathlib import Path
import re
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("phase", choices=["challenge", "activate"])
parser.add_argument("--apply", action="store_true")
args = parser.parse_args()
webroot = Path("/superset/mcp-acme")
if args.phase == "challenge":
    target = Path("/www/server/panel/vhost/nginx/0.default.conf")
    previous = target.read_text()
    marker = "location ^~ /.well-known/acme-challenge/"
    if marker in previous:
        print("Challenge location already configured")
        raise SystemExit(0)
    pattern = r"server_name\s+superset\.kakanuo\.com\s*;"
    replacement, count = re.subn(
        pattern,
        "server_name superset.kakanuo.com;\n    "
        + marker
        + " { root /superset/mcp-acme; }",
        previous,
    )
    if count != 1:
        raise ValueError("Expected exactly one Superset domain server block")
else:
    target = Path("/www/server/panel/vhost/nginx/superset-mcp.conf")
    previous = target.read_text() if target.exists() else None
    replacement = Path(__file__).with_name("mcp.nginx.conf").read_text()
    if not Path(
        "/superset/upgrades/superset-6.1.0-20261112/mcp-private/tls/live/superset.kakanuo.com/fullchain.pem"
    ).is_file():
        raise FileNotFoundError("Issue the domain certificate before activation")
if not args.apply:
    print(f"Would configure {target} ({args.phase})")
    raise SystemExit(0)
webroot.mkdir(parents=True, exist_ok=True)
backup = Path("/superset/upgrades/superset-6.1.0-20261112/mcp-private/nginx-backup")
backup.mkdir(parents=True, exist_ok=True, mode=0o700)
if previous is not None:
    snapshot = backup / target.name
    if not snapshot.exists():
        snapshot.write_text(previous)
        snapshot.chmod(0o600)
try:
    target.write_text(replacement)
    subprocess.run(
        ["/www/server/nginx/sbin/nginx", "-t"], check=True, capture_output=True
    )
except Exception:
    if previous is None:
        target.unlink(missing_ok=True)
    else:
        target.write_text(previous)
    raise
subprocess.run(["/www/server/nginx/sbin/nginx", "-s", "reload"], check=True)
print(f"Configured {target} ({args.phase})")
