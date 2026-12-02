#!/usr/bin/env python3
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

"""Take a fast read-only metadata snapshot before Superset UI/RBAC changes.

Dumps core dashboard, chart, dataset, role, permission, and RLS tables from the
Superset metadata Postgres container to a timestamped gzipped SQL file on the
server without modifying any database state.
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import re
import shlex
import subprocess
import sys

METADATA_TABLES = [
    "dashboards",
    "slices",
    "dashboard_slices",
    "dashboard_roles",
    "dashboard_user",
    "slice_user",
    "tables",
    "table_columns",
    "sql_metrics",
    "ab_role",
    "ab_user_role",
    "ab_permission",
    "ab_view_menu",
    "ab_permission_view",
    "ab_permission_view_role",
    "row_level_security_filters",
    "rls_filter_roles",
    "rls_filter_tables",
]


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Read-only Superset metadata & RBAC pre-change snapshot."
    )
    parser.add_argument(
        "--ssh-host",
        default=os.environ.get("SUPERSET_PROD_SSH"),
        required=not bool(os.environ.get("SUPERSET_PROD_SSH")),
        help="SSH target (e.g. root@<host>), or set SUPERSET_PROD_SSH",
    )
    parser.add_argument(
        "--reason",
        required=True,
        help="Short ASCII/alphanumeric change reason slug (e.g. rbac-adjust, lt-dashboard-edit)",
    )
    parser.add_argument(
        "--db-container", default="superset-db-1", help="Metadata Postgres container"
    )
    parser.add_argument("--db-user", default="superset", help="Metadata DB user")
    parser.add_argument(
        "--db-name",
        default=os.environ.get("SUPERSET_META_DB", "superset_610_20261112"),
        help="Metadata DB name",
    )
    parser.add_argument(
        "--backup-dir",
        default="/superset/backups/metadata",
        help="Remote directory to store gzipped snapshots",
    )
    args = parser.parse_args()

    safe_reason = re.sub(r"[^a-zA-Z0-9._-]+", "-", args.reason.strip()).strip("-")
    if not safe_reason:
        print("ERROR: --reason must contain alphanumeric characters.", file=sys.stderr)
        return 2

    ts = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    out_file = f"{args.backup_dir}/superset-meta-{ts}-{safe_reason}.sql.gz"
    table_flags = " ".join(f"-t {shlex.quote(t)}" for t in METADATA_TABLES)

    count_sql = (
        "SELECT "
        "(SELECT count(*) FROM dashboards WHERE published) AS pub_dashboards, "
        "(SELECT count(*) FROM dashboards) AS all_dashboards, "
        "(SELECT count(*) FROM slices) AS charts, "
        "(SELECT count(*) FROM tables) AS datasets, "
        "(SELECT count(*) FROM ab_permission_view_role) AS role_perms, "
        "(SELECT count(*) FROM row_level_security_filters) AS rls_rules;"
    )

    remote_cmd = f"""
set -euo pipefail
mkdir -p {shlex.quote(args.backup_dir)}
docker exec {shlex.quote(args.db_container)} pg_dump \
  -U {shlex.quote(args.db_user)} \
  -d {shlex.quote(args.db_name)} \
  --data-only --column-inserts {table_flags} | gzip -c > {shlex.quote(out_file)}
ls -lh {shlex.quote(out_file)}
docker exec {shlex.quote(args.db_container)} psql -U {shlex.quote(args.db_user)} -d {shlex.quote(args.db_name)} -c {shlex.quote(count_sql)}
"""
    proc = subprocess.run(
        [
            "ssh",
            "-o",
            "BatchMode=yes",
            "-o",
            "ConnectTimeout=10",
            args.ssh_host,
            remote_cmd,
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr)
        return proc.returncode

    print("=== Superset Pre-Change Metadata Snapshot Created ===")
    print(proc.stdout.strip())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
