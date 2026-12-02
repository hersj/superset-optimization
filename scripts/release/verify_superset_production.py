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

"""One-click read-only production verification for Superset Web + MCP.

Runs non-destructive checks across containers, published dashboards, RBAC/RLS,
Web & MCP dual entrypoints (viewer + maker roles), audit logs, and error logs.
Exits with code 0 only when all required checks pass.
"""

from __future__ import annotations

import argparse
import json
import os
import shlex
import subprocess
import sys
from dataclasses import dataclass
from typing import Any


@dataclass
class CheckResult:
    name: str
    status: str  # PASS | WARN | FAIL
    detail: str


def run_ssh(
    ssh_host: str, remote_cmd: str, stdin_data: str | None = None, timeout: int = 90
) -> subprocess.CompletedProcess[str]:
    cmd = [
        "ssh",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=10",
        ssh_host,
        remote_cmd,
    ]
    return subprocess.run(
        cmd,
        input=stdin_data,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def check_containers(
    ssh_host: str, containers: list[str]
) -> tuple[list[CheckResult], dict[str, dict[str, str]]]:
    results: list[CheckResult] = []
    info_map: dict[str, dict[str, str]] = {}

    fmt = (
        '{{.Name}}\t{{.State.Status}}\t'
        '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}\t'
        '{{.Config.Image}}\t'
        '{{index .Config.Labels "org.opencontainers.image.revision"}}'
    )
    quoted = " ".join(shlex.quote(c) for c in containers)
    proc = run_ssh(ssh_host, f"docker inspect --format {shlex.quote(fmt)} {quoted}")
    if proc.returncode != 0:
        results.append(
            CheckResult(
                "containers.inspect",
                "FAIL",
                f"Failed to inspect containers: {proc.stderr.strip()}",
            )
        )
        return results, info_map

    revisions: dict[str, str] = {}
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        parts = line.split("\t")
        if len(parts) < 4:
            continue
        name = parts[0].lstrip("/")
        status, health, image = parts[1], parts[2], parts[3]
        rev = parts[4].strip() if len(parts) >= 5 else ""
        info_map[name] = {
            "status": status,
            "health": health,
            "image": image,
            "rev": rev,
        }
        healthy = status == "running" and health in ("healthy", "none")
        results.append(
            CheckResult(
                f"container.{name}",
                "PASS" if healthy else "FAIL",
                f"status={status}, health={health}, image={image}, rev={rev[:12] or 'n/a'}",
            )
        )
        if name in ("superset_app", "superset_mcp", "superset_worker") and rev:
            revisions[name] = rev[:12]

    if len(set(revisions.values())) > 1:
        summary = ", ".join(f"{k}={v}" for k, v in sorted(revisions.items()))
        results.append(
            CheckResult(
                "containers.revision_alignment",
                "WARN",
                f"Service revisions differ ({summary}); verify shared modules are synced.",
            )
        )
    elif revisions:
        results.append(
            CheckResult(
                "containers.revision_alignment",
                "PASS",
                f"All Superset services aligned on {next(iter(revisions.values()))}",
            )
        )

    return results, info_map


REMOTE_WEB_AND_METADATA_SCRIPT = r"""
import json
import sys
from flask import g
from superset.app import create_app

cfg = json.loads(sys.stdin.read())
viewer_name = cfg["viewer_user"]
maker_name = cfg["maker_user"]

app = create_app()
report = {"checks": [], "discovered": {}}

def add(name, status, detail):
    report["checks"].append({"name": name, "status": status, "detail": detail})

with app.app_context():
    from superset import db, security_manager
    from superset.connectors.sqla.models import SqlaTable
    from superset.models.dashboard import Dashboard
    from superset.models.slice import Slice
    ff = app.config.get("FEATURE_FLAGS") or {}
    add(
        "web.feature_flags.dashboard_rbac",
        "PASS" if ff.get("DASHBOARD_RBAC") else "FAIL",
        f"DASHBOARD_RBAC={ff.get('DASHBOARD_RBAC')}",
    )

    pub_dashboards = (
        db.session.query(Dashboard)
        .filter(Dashboard.published.is_(True))
        .order_by(Dashboard.id.asc())
        .all()
    )
    add(
        "metadata.published_dashboards",
        "PASS" if pub_dashboards else "FAIL",
        f"published_count={len(pub_dashboards)}",
    )

    missing_roles = [d.id for d in pub_dashboards if not d.roles]
    if missing_roles:
        add(
            "metadata.published_dashboard_roles",
            "WARN",
            f"Published dashboards without DASHBOARD_RBAC roles: {missing_roles}",
        )
    else:
        add(
            "metadata.published_dashboard_roles",
            "PASS",
            "All published dashboards have explicit roles assigned",
        )

    broken_charts = []
    missing_qc_charts = []
    all_pub_slice_ids = set()
    for d in pub_dashboards:
        for slc in d.slices:
            all_pub_slice_ids.add(slc.id)
            if slc.datasource_type == "table":
                ds = db.session.get(SqlaTable, slc.datasource_id) if slc.datasource_id else None
                if ds is None:
                    broken_charts.append((d.id, slc.id, slc.slice_name))
            if not slc.query_context:
                missing_qc_charts.append((d.id, slc.id, slc.slice_name))

    add(
        "metadata.published_chart_datasources",
        "PASS" if not broken_charts else "FAIL",
        f"checked_charts={len(all_pub_slice_ids)}, missing_datasource={broken_charts[:5]}",
    )
    if missing_qc_charts:
        add(
            "metadata.published_chart_query_context",
            "WARN",
            f"{len(missing_qc_charts)} published charts have empty query_context: {missing_qc_charts[:5]}",
        )
    else:
        add(
            "metadata.published_chart_query_context",
            "PASS",
            f"All {len(all_pub_slice_ids)} published charts have saved query_context",
        )

    # Viewer Web RBAC check
    viewer = security_manager.find_user(username=viewer_name)
    if viewer is None or not viewer.active:
        add("web.viewer_user", "FAIL", f"Viewer user '{viewer_name}' not found or inactive")
    else:
        g.user = viewer
        viewer_role_ids = {r.id for r in security_manager.get_user_roles(viewer)}
        expected_pub = [
            d for d in pub_dashboards
            if any(r.id in viewer_role_ids for r in d.roles)
        ]
        accessible = []
        denied = []
        for d in expected_pub:
            if security_manager.can_access_dashboard(d):
                accessible.append(d.id)
            else:
                denied.append(d.id)
        add(
            "web.viewer_published_dashboards",
            "PASS" if (accessible and not denied) else "FAIL",
            f"user={viewer_name}, accessible={len(accessible)}/{len(expected_pub)}, denied={denied}",
        )

        # Pick a sample published chart and an orphan chart for MCP verification
        preferred_chart_id = cfg.get("check_chart_id")
        sample_chart = None
        if preferred_chart_id:
            sample_chart = db.session.get(Slice, int(preferred_chart_id))
        if sample_chart is None:
            for d in expected_pub:
                for slc in sorted(d.slices, key=lambda s: s.id):
                    if slc.datasource_id and slc.query_context and slc.viz_type in ("pie", "big_number_total", "echarts_timeseries_line", "echarts_timeseries_bar", "table"):
                        sample_chart = slc
                        break
                if sample_chart is not None:
                    break
            if sample_chart is None:
                for d in expected_pub:
                    if d.slices:
                        sample_chart = d.slices[0]
                        break

        if sample_chart is not None:
            report["discovered"]["viewer_chart_id"] = sample_chart.id
            report["discovered"]["viewer_chart_name"] = sample_chart.slice_name
            report["discovered"]["viewer_dataset_id"] = sample_chart.datasource_id

        # Find an orphan chart not on any published dashboard accessible to viewer
        viewer_pub_slice_ids = {
            s.id for d in expected_pub for s in d.slices
        }
        orphan = (
            db.session.query(Slice)
            .filter(
                ~Slice.id.in_(viewer_pub_slice_ids) if viewer_pub_slice_ids else True,
                Slice.datasource_id.isnot(None),
            )
            .order_by(Slice.id.desc())
            .first()
        )
        if orphan is not None and not (
            orphan.datasource and security_manager.can_access_datasource(orphan.datasource)
        ):
            report["discovered"]["orphan_chart_id"] = orphan.id

        # Check draft dashboards remain blocked for viewer if not owner and no direct datasource access
        draft_dashboards = (
            db.session.query(Dashboard)
            .filter(Dashboard.published.is_(False))
            .order_by(Dashboard.id.asc())
            .all()
        )
        leaked_drafts = [
            d.id for d in draft_dashboards
            if d.roles and security_manager.can_access_dashboard(d)
            and not security_manager.is_owner(d)
        ]
        add(
            "web.viewer_draft_isolation",
            "PASS" if not leaked_drafts else "FAIL",
            f"checked_drafts={len(draft_dashboards)}, leaked={leaked_drafts[:5]}",
        )

    # Maker Web RBAC check
    maker = security_manager.find_user(username=maker_name)
    if maker is None or not maker.active:
        add("web.maker_user", "FAIL", f"Maker user '{maker_name}' not found or inactive")
    else:
        g.user = maker
        maker_pub = [d.id for d in pub_dashboards if security_manager.can_access_dashboard(d)]
        add(
            "web.maker_published_dashboards",
            "PASS" if maker_pub else "FAIL",
            f"user={maker_name}, accessible_published={len(maker_pub)}/{len(pub_dashboards)}",
        )
        if maker_pub:
            report["discovered"]["maker_dashboard_id"] = maker_pub[0]

print("<<<JSON_START>>>")
print(json.dumps(report, ensure_ascii=False))
print("<<<JSON_END>>>")
"""


REMOTE_MCP_SCRIPT = r"""
import json
import sys
import time
import urllib.request
from pathlib import Path
import jwt

cfg = json.loads(sys.stdin.read())
viewer_name = cfg["viewer_user"]
maker_name = cfg["maker_user"]
viewer_chart_id = cfg.get("viewer_chart_id")
viewer_dataset_id = cfg.get("viewer_dataset_id")
orphan_chart_id = cfg.get("orphan_chart_id")
maker_dashboard_id = cfg.get("maker_dashboard_id")
mcp_url = cfg.get("mcp_url", "http://127.0.0.1:5008/mcp")

report = {"checks": []}

def add(name, status, detail):
    report["checks"].append({"name": name, "status": status, "detail": detail})

# Read issuer/audience/algorithm from runtime config inside container
import runpy
runtime_cfg = runpy.run_path("/app/mcp_runtime_config.py")
issuer = runtime_cfg.get("MCP_JWT_ISSUER")
audience = runtime_cfg.get("MCP_JWT_AUDIENCE")
algorithm = runtime_cfg.get("MCP_JWT_ALGORITHM", "HS256")
secret = Path("/run/superset-mcp/jwt-signing-key").read_text().strip()

def make_token(sub):
    now = int(time.time())
    return jwt.encode(
        {"sub": sub, "iss": issuer, "aud": audience, "iat": now, "exp": now + 60},
        secret,
        algorithm=algorithm,
    )

def mcp_call(token, method, params, req_id):
    body = json.dumps({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params}).encode("utf-8")
    req = urllib.request.Request(
        mcp_url,
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read().decode("utf-8")
    last_obj = None
    for line in raw.splitlines():
        if line.startswith("data: "):
            obj = json.loads(line[6:])
            if obj.get("id") == req_id or "result" in obj or "error" in obj:
                last_obj = obj
    return last_obj if last_obj is not None else json.loads(raw)

def extract_text(res):
    content = res.get("result", {}).get("content", [])
    if content and isinstance(content[0], dict):
        return content[0].get("text", "")
    return json.dumps(res, ensure_ascii=False)

# 1. Viewer MCP verification
t_viewer = make_token(viewer_name)
tools_v = [t["name"] for t in mcp_call(t_viewer, "tools/list", {}, 1)["result"]["tools"]]
forbidden_for_viewer = [t for t in ("execute_sql", "generate_chart", "update_chart", "generate_dashboard") if t in tools_v]
add(
    "mcp.viewer.tools_list_rbac",
    "PASS" if (not forbidden_for_viewer and "get_chart_data" in tools_v) else "FAIL",
    f"visible={len(tools_v)}, leaked_privileged_tools={forbidden_for_viewer}",
)

# Flat-argument normalization check (list_databases + list_charts)
db_txt = extract_text(mcp_call(t_viewer, "tools/call", {"name": "list_databases", "arguments": {"page_size": 20}}, 2))
add(
    "mcp.viewer.list_databases_flat_args",
    "PASS" if ("databases" in db_txt and not db_txt.startswith("Error:")) else "FAIL",
    "ok" if ("databases" in db_txt and not db_txt.startswith("Error:")) else db_txt[:180],
)

lc_txt = extract_text(mcp_call(t_viewer, "tools/call", {"name": "list_charts", "arguments": {"page_size": 5}}, 3))
try:
    lc_obj = json.loads(lc_txt)
    total_charts = lc_obj.get("total_count", 0)
    add(
        "mcp.viewer.list_charts_rbac",
        "PASS" if total_charts > 0 else "FAIL",
        f"returned={lc_obj.get('count')}, total_accessible={total_charts}",
    )
except Exception as exc:
    add("mcp.viewer.list_charts_rbac", "FAIL", f"parse_error={exc}, raw={lc_txt[:160]}")

if viewer_chart_id:
    ci_txt = extract_text(mcp_call(t_viewer, "tools/call", {"name": "get_chart_info", "arguments": {"identifier": viewer_chart_id}}, 4))
    ci_obj = json.loads(ci_txt) if not ci_txt.startswith("Error:") else {"error": ci_txt}
    add(
        "mcp.viewer.get_chart_info_published",
        "PASS" if ci_obj.get("id") == viewer_chart_id and not ci_obj.get("error_type") else "FAIL",
        f"chart_id={viewer_chart_id}, name={ci_obj.get('slice_name')}, err={ci_obj.get('error_type') or ci_obj.get('error')}",
    )

    cd_txt = extract_text(mcp_call(t_viewer, "tools/call", {"name": "get_chart_data", "arguments": {"identifier": viewer_chart_id, "limit": 3}}, 5))
    cd_obj = json.loads(cd_txt) if not cd_txt.startswith("Error:") else {"error": cd_txt}
    ok_data = cd_obj.get("chart_id") == viewer_chart_id and not cd_obj.get("error_type")
    add(
        "mcp.viewer.get_chart_data_published",
        "PASS" if ok_data else "FAIL",
        f"chart_id={viewer_chart_id}, rows={cd_obj.get('row_count')}, err={cd_obj.get('error_type') or cd_obj.get('error')}",
    )

if orphan_chart_id:
    oc_txt = extract_text(mcp_call(t_viewer, "tools/call", {"name": "get_chart_info", "arguments": {"identifier": orphan_chart_id}}, 6))
    oc_obj = json.loads(oc_txt) if not oc_txt.startswith("Error:") else {"error": oc_txt}
    add(
        "mcp.viewer.orphan_chart_denied",
        "PASS" if oc_obj.get("error_type") == "not_found" else "FAIL",
        f"orphan_chart_id={orphan_chart_id}, error_type={oc_obj.get('error_type')}",
    )

if viewer_dataset_id:
    ds_txt = extract_text(mcp_call(t_viewer, "tools/call", {"name": "get_dataset_info", "arguments": {"identifier": viewer_dataset_id}}, 7))
    ds_obj = json.loads(ds_txt) if not ds_txt.startswith("Error:") else {"error": ds_txt}
    add(
        "mcp.viewer.get_dataset_info_published",
        "PASS" if ds_obj.get("id") == viewer_dataset_id and not ds_obj.get("error_type") else "FAIL",
        f"dataset_id={viewer_dataset_id}, table={ds_obj.get('table_name')}, err={ds_obj.get('error_type')}",
    )

# 2. Maker MCP verification
t_maker = make_token(maker_name)
tools_m = [t["name"] for t in mcp_call(t_maker, "tools/list", {}, 10)["result"]["tools"]]
add(
    "mcp.maker.tools_list",
    "PASS" if ("generate_chart" in tools_m and "get_chart_data" in tools_m) else "FAIL",
    f"visible={len(tools_m)}, has_generate_chart={'generate_chart' in tools_m}",
)

if maker_dashboard_id:
    d_txt = extract_text(mcp_call(t_maker, "tools/call", {"name": "get_dashboard_info", "arguments": {"identifier": maker_dashboard_id}}, 11))
    d_obj = json.loads(d_txt) if not d_txt.startswith("Error:") else {"error": d_txt}
    add(
        "mcp.maker.get_dashboard_info",
        "PASS" if d_obj.get("id") == maker_dashboard_id and not d_obj.get("error_type") else "FAIL",
        f"dashboard_id={maker_dashboard_id}, charts={len(d_obj.get('charts') or [])}",
    )

# 3. Filter operator normalization sanity check inside container
from superset.mcp_service.chart.schemas import FilterConfig
norm_op = FilterConfig(column="test_col", op="==", value="x").op
add(
    "mcp.schema.filter_op_alias",
    "PASS" if norm_op == "=" else "FAIL",
    f"'==' normalized to '{norm_op}'",
)

print("<<<JSON_START>>>")
print(json.dumps(report, ensure_ascii=False))
print("<<<JSON_END>>>")
"""


def parse_json_envelope(stdout: str) -> dict[str, Any]:
    start = stdout.find("<<<JSON_START>>>")
    end = stdout.find("<<<JSON_END>>>")
    if start == -1 or end == -1 or end <= start:
        raise ValueError(f"Missing JSON envelope in output: {stdout[-400:]}")
    payload = stdout[start + len("<<<JSON_START>>>") : end].strip()
    return json.loads(payload)


def check_audit_and_error_logs(
    ssh_host: str, db_container: str, db_name: str, db_user: str, log_since: str
) -> list[CheckResult]:
    results: list[CheckResult] = []

    # 1. Verify recent mcp_tool_call rows have non-null user_id
    sql = (
        "SELECT count(*) AS total, count(user_id) AS with_uid "
        "FROM logs "
        "WHERE action = 'mcp_tool_call' AND dttm >= NOW() - INTERVAL '5 minutes';"
    )
    proc = run_ssh(
        ssh_host,
        f"docker exec {shlex.quote(db_container)} psql -t -A -F ',' "
        f"-U {shlex.quote(db_user)} -d {shlex.quote(db_name)} -c {shlex.quote(sql)}",
    )
    if proc.returncode != 0:
        results.append(
            CheckResult("audit.mcp_tool_call_user_id", "FAIL", proc.stderr.strip())
        )
    else:
        line = proc.stdout.strip().splitlines()[-1] if proc.stdout.strip() else "0,0"
        total_s, with_uid_s = line.split(",")[:2]
        total, with_uid = int(total_s), int(with_uid_s)
        results.append(
            CheckResult(
                "audit.mcp_tool_call_user_id",
                "PASS" if (total > 0 and with_uid == total) else "FAIL",
                f"recent_5m_calls={total}, with_user_id={with_uid}",
            )
        )

    # 2. Scan superset_mcp and superset_app logs for critical errors
    for container in ("superset_mcp", "superset_app"):
        cmd = (
            f"docker logs --since {shlex.quote(log_since)} {shlex.quote(container)} 2>&1 "
            "| grep -E 'Traceback \\(most recent call last\\)|Failed to log|ImportError|AttributeError|500 Internal Server Error' "
            "| grep -v 'invalid_token' | tail -n 10 || true"
        )
        lp = run_ssh(ssh_host, cmd)
        hits = [ln for ln in lp.stdout.splitlines() if ln.strip()]
        if hits:
            results.append(
                CheckResult(
                    f"logs.{container}",
                    "FAIL",
                    f"{len(hits)} error line(s) in last {log_since}: {hits[0][:140]}",
                )
            )
        else:
            results.append(
                CheckResult(
                    f"logs.{container}",
                    "PASS",
                    f"0 critical errors in last {log_since}",
                )
            )

    return results


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Read-only production verification for Superset Web + MCP."
    )
    parser.add_argument(
        "--ssh-host",
        default=os.environ.get("SUPERSET_PROD_SSH"),
        required=not bool(os.environ.get("SUPERSET_PROD_SSH")),
        help="SSH target (e.g. root@<host>), or set SUPERSET_PROD_SSH",
    )
    parser.add_argument(
        "--viewer-user",
        default=os.environ.get("SUPERSET_VERIFY_VIEWER"),
        required=not bool(os.environ.get("SUPERSET_VERIFY_VIEWER")),
        help="Active viewer username for DASHBOARD_RBAC verification",
    )
    parser.add_argument(
        "--maker-user",
        default=os.environ.get("SUPERSET_VERIFY_MAKER"),
        required=not bool(os.environ.get("SUPERSET_VERIFY_MAKER")),
        help="Active chart-maker username for MCP/Web verification",
    )
    parser.add_argument(
        "--check-chart-id",
        type=int,
        default=None,
        help="Optional published chart ID to verify explicitly as viewer",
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
        "--log-since", default="10m", help="Docker log lookback window (default: 10m)"
    )
    parser.add_argument("--json", action="store_true", help="Output JSON summary")
    args = parser.parse_args()

    all_results: list[CheckResult] = []

    # Step 1: Containers & revision alignment
    c_results, _ = check_containers(
        args.ssh_host,
        [
            "superset_app",
            "superset_mcp",
            "superset_worker",
            "superset_worker_beat",
            "superset-db-1",
            "superset-redis-1",
        ],
    )
    all_results.extend(c_results)

    # Step 2: Web metadata + RBAC check inside superset_app
    web_payload = json.dumps(
        {
            "viewer_user": args.viewer_user,
            "maker_user": args.maker_user,
            "check_chart_id": args.check_chart_id,
        }
    )
    web_cmd = (
        "docker exec -i superset_app /app/.venv/bin/python -c "
        + shlex.quote(REMOTE_WEB_AND_METADATA_SCRIPT)
    )
    web_proc = run_ssh(args.ssh_host, web_cmd, stdin_data=web_payload, timeout=90)
    discovered: dict[str, Any] = {}
    if web_proc.returncode != 0:
        all_results.append(
            CheckResult(
                "web.probe",
                "FAIL",
                f"Remote Web check exited {web_proc.returncode}: {web_proc.stderr.strip()[-250:]}",
            )
        )
    else:
        parsed = parse_json_envelope(web_proc.stdout)
        discovered = parsed.get("discovered", {})
        for item in parsed.get("checks", []):
            all_results.append(CheckResult(**item))

    # Step 3: Live MCP verification through http://127.0.0.1:5008/mcp
    mcp_payload = json.dumps(
        {
            "viewer_user": args.viewer_user,
            "maker_user": args.maker_user,
            **discovered,
        }
    )
    mcp_cmd = (
        "docker exec -i superset_mcp /app/.venv/bin/python -c "
        + shlex.quote(REMOTE_MCP_SCRIPT)
    )
    mcp_proc = run_ssh(args.ssh_host, mcp_cmd, stdin_data=mcp_payload, timeout=90)
    if mcp_proc.returncode != 0:
        all_results.append(
            CheckResult(
                "mcp.probe",
                "FAIL",
                f"Remote MCP check exited {mcp_proc.returncode}: {mcp_proc.stderr.strip()[-250:]}",
            )
        )
    else:
        parsed = parse_json_envelope(mcp_proc.stdout)
        for item in parsed.get("checks", []):
            all_results.append(CheckResult(**item))

    # Step 4: Audit log user_id + error log redline scan
    all_results.extend(
        check_audit_and_error_logs(
            args.ssh_host,
            args.db_container,
            args.db_name,
            args.db_user,
            args.log_since,
        )
    )

    fail_cnt = sum(1 for r in all_results if r.status == "FAIL")
    warn_cnt = sum(1 for r in all_results if r.status == "WARN")
    pass_cnt = sum(1 for r in all_results if r.status == "PASS")

    if args.json:
        print(
            json.dumps(
                {
                    "summary": {
                        "pass": pass_cnt,
                        "warn": warn_cnt,
                        "fail": fail_cnt,
                    },
                    "checks": [r.__dict__ for r in all_results],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        print(f"=== Superset Production Verification ({pass_cnt} PASS / {warn_cnt} WARN / {fail_cnt} FAIL) ===")
        for r in all_results:
            tag = f"[{r.status:<4}]"
            print(f"{tag} {r.name:<38} {r.detail}")

    return 1 if fail_cnt > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
