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

"""Diff-driven safe release tool for superset_mcp.

Eliminates manual file-picking mistakes by deriving the exact file list from
`git diff <live_revision>..<target_revision> -- superset/`, checking cross-service
impact (superset_app / superset_worker / superset_mcp), building an immutable
tagged image with `py_compile` verification, and optionally running the
post-release verification suite.

Defaults to dry-run mode unless `--execute` is explicitly supplied.
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import shlex
import subprocess
import sys
from pathlib import Path

SHARED_BACKEND_PREFIXES = (
    "superset/charts/",
    "superset/dashboards/",
    "superset/daos/",
    "superset/models/",
    "superset/security/",
    "superset/utils/",
    "superset/views/",
)


def run_local(
    cmd: list[str], cwd: Path, check: bool = True
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd, cwd=str(cwd), capture_output=True, text=True, check=check
    )


def run_ssh(
    ssh_host: str, remote_cmd: str, stdin_bytes: bytes | None = None
) -> subprocess.CompletedProcess[bytes]:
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
        cmd, input=stdin_bytes, capture_output=True, check=False
    )


def get_live_mcp_info(ssh_host: str) -> tuple[str, str]:
    fmt = '{{.Config.Image}}\t{{index .Config.Labels "org.opencontainers.image.revision"}}'
    proc = run_ssh(
        ssh_host, f"docker inspect --format {shlex.quote(fmt)} superset_mcp"
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"Failed to inspect live superset_mcp: {proc.stderr.decode(errors='replace').strip()}"
        )
    parts = proc.stdout.decode().strip().split("\t")
    if len(parts) != 2 or not parts[0] or not parts[1]:
        raise RuntimeError(f"Unexpected live superset_mcp metadata: {parts!r}")
    return parts[0], parts[1]


def compute_backend_diff(
    repo: Path, from_rev: str, target_rev: str
) -> tuple[list[str], list[str]]:
    proc = run_local(
        [
            "git",
            "diff",
            "--name-status",
            f"{from_rev}..{target_rev}",
            "--",
            "superset/",
        ],
        cwd=repo,
    )
    changed_files: list[str] = []
    deleted_files: list[str] = []
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        parts = line.split("\t")
        status = parts[0]
        if status.startswith("D"):
            deleted_files.append(parts[1])
        elif status.startswith("R"):
            deleted_files.append(parts[1])
            changed_files.append(parts[2])
        else:
            changed_files.append(parts[1])
    return sorted(set(changed_files)), sorted(set(deleted_files))


def analyze_impact(files: list[str]) -> dict[str, list[str]]:
    impact: dict[str, list[str]] = {
        "superset_mcp": [],
        "superset_app_and_worker": [],
    }
    for f in files:
        impact["superset_mcp"].append(f)
        if f.startswith(SHARED_BACKEND_PREFIXES):
            impact["superset_app_and_worker"].append(f)
    return impact


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Safe git-diff driven release tool for superset_mcp."
    )
    parser.add_argument(
        "--ssh-host",
        default=os.environ.get("SUPERSET_PROD_SSH"),
        required=not bool(os.environ.get("SUPERSET_PROD_SSH")),
        help="SSH target (e.g. root@<host>), or set SUPERSET_PROD_SSH",
    )
    parser.add_argument(
        "--repo",
        default=".",
        help="Path to Superset git repository/worktree (default: current directory)",
    )
    parser.add_argument(
        "--target-rev",
        default="HEAD",
        help="Git commit/branch to release (default: HEAD)",
    )
    parser.add_argument(
        "--from-rev",
        default=None,
        help="Override base revision (defaults to live superset_mcp image revision)",
    )
    parser.add_argument(
        "--release-slug",
        default=None,
        help="Release folder slug under /superset/upgrades/ (default: superset-mcp-release-YYYYMMDD)",
    )
    parser.add_argument(
        "--compose-dir",
        default="/superset/upgrades/superset-mcp-tls-20261121/release",
        help="Compose working directory on server",
    )
    parser.add_argument(
        "--health-compose",
        default="/superset/upgrades/superset-mcp-self-service-20261121/release-c3d9fecc66f5/mcp-health.compose.yml",
        help="Healthcheck compose overlay path on server",
    )
    parser.add_argument(
        "--execute",
        action="store_true",
        help="Actually build and cut over superset_mcp (without this flag, dry-run only)",
    )
    parser.add_argument(
        "--viewer-user",
        default=os.environ.get("SUPERSET_VERIFY_VIEWER"),
        help="Viewer username for automatic post-release verification",
    )
    parser.add_argument(
        "--maker-user",
        default=os.environ.get("SUPERSET_VERIFY_MAKER"),
        help="Maker username for automatic post-release verification",
    )
    args = parser.parse_args()

    repo = Path(args.repo).resolve()

    # 1. Refuse dirty worktree when releasing HEAD
    if args.target_rev == "HEAD":
        st = run_local(["git", "status", "--porcelain"], cwd=repo).stdout.strip()
        if st:
            print("ERROR: Worktree has uncommitted changes. Commit or specify an explicit --target-rev.", file=sys.stderr)
            return 2

    target_rev = run_local(["git", "rev-parse", args.target_rev], cwd=repo).stdout.strip()
    short_rev = target_rev[:10]

    # 2. Inspect live server baseline
    base_image, live_rev = get_live_mcp_info(args.ssh_host)
    from_rev = args.from_rev or live_rev

    # Ensure from_rev is reachable in local git history
    verify_from = run_local(["git", "cat-file", "-e", f"{from_rev}^{{commit}}"], cwd=repo, check=False)
    if verify_from.returncode != 0:
        print(
            f"ERROR: Live base revision {from_rev} is not present in local git objects. "
            "Run `git fetch origin` first.",
            file=sys.stderr,
        )
        return 2

    changed_files, deleted_files = compute_backend_diff(repo, from_rev, target_rev)
    if deleted_files:
        print(
            "ERROR: Overlay release cannot safely handle deleted/renamed files:\n  - "
            + "\n  - ".join(deleted_files)
            + "\nBuild a full image instead of an overlay.",
            file=sys.stderr,
        )
        return 2

    if not changed_files:
        print(f"No changes under superset/ between {from_rev[:10]} and {short_rev}. Nothing to release.")
        return 0

    impact = analyze_impact(changed_files)
    today = dt.datetime.now().strftime("%Y%m%d")
    slug = args.release_slug or f"superset-mcp-release-{today}"
    rel_dir = f"/superset/upgrades/{slug}/release-{short_rev}"
    target_image = f"superset-self-service-mcp:6.1.0-{short_rev}"

    print("=== Superset MCP Release Plan ===")
    print(f"Mode          : {'EXECUTE' if args.execute else 'DRY-RUN (pass --execute to deploy)'}")
    print(f"SSH Host      : {args.ssh_host}")
    print(f"Live Image    : {base_image}")
    print(f"Base Revision : {from_rev}")
    print(f"Target Rev    : {target_rev}")
    print(f"Target Image  : {target_image}")
    print(f"Release Dir   : {rel_dir}")
    print(f"\nBackend files auto-selected from git diff ({len(changed_files)}):")
    for f in changed_files:
        print(f"  + {f}")

    if impact["superset_app_and_worker"]:
        print(
            "\n[CROSS-SERVICE IMPACT WARNING] The following shared backend files also affect "
            "superset_app / superset_worker:"
        )
        for f in impact["superset_app_and_worker"]:
            print(f"  ! {f}")
        print(
            "Verify whether superset_app / superset_worker need a matching release or are "
            "intentionally gated (e.g. via g.is_mcp_request)."
        )

    rollback_cmd = (
        f"cd {args.compose_dir} && MCP_RELEASE_IMAGE={base_image} "
        f"docker compose -f {args.compose_dir}/compose.yaml -f {args.health_compose} "
        "up -d --wait mcp"
    )
    print(f"\nRollback command:\n  {rollback_cmd}")

    if not args.execute:
        return 0

    # 3. Export exact archive from target_rev and deploy on server
    tar_proc = subprocess.run(
        ["git", "archive", "--format=tar", target_rev, *changed_files],
        cwd=str(repo),
        capture_output=True,
        check=True,
    )
    py_files = [f"/app/{f}" for f in changed_files if f.endswith(".py")]
    py_compile_step = (
        "RUN /app/.venv/bin/python -m py_compile " + " ".join(shlex.quote(p) for p in py_files)
        if py_files
        else ""
    )

    remote_script = f"""
set -euo pipefail
mkdir -p {shlex.quote(rel_dir)}/context
tar -xf - -C {shlex.quote(rel_dir)}/context
echo {shlex.quote(target_rev)} > {shlex.quote(rel_dir)}/revision.txt
cat > {shlex.quote(rel_dir)}/Dockerfile.mcp <<'EOF'
ARG BASE_IMAGE
FROM ${{BASE_IMAGE}}
ARG REVISION
USER root
COPY context/superset/ /app/superset/
{py_compile_step}
LABEL org.opencontainers.image.revision=${{REVISION}} sellerfox.backend.source.revision=${{REVISION}} sellerfox.release.revision=${{REVISION}}
EOF

docker inspect --format 'Image={{{{.Config.Image}}}} ImageID={{{{.Image}}}} Started={{{{.State.StartedAt}}}}' superset_mcp > {shlex.quote(rel_dir)}/mcp-before.txt
docker build \
  --build-arg BASE_IMAGE={shlex.quote(base_image)} \
  --build-arg REVISION={shlex.quote(target_rev)} \
  -f {shlex.quote(rel_dir)}/Dockerfile.mcp \
  -t {shlex.quote(target_image)} \
  {shlex.quote(rel_dir)} 2>&1 | tee {shlex.quote(rel_dir)}/build.log

cd {shlex.quote(args.compose_dir)}
MCP_RELEASE_IMAGE={shlex.quote(target_image)} \
  docker compose -f {shlex.quote(args.compose_dir)}/compose.yaml -f {shlex.quote(args.health_compose)} \
  up -d --wait mcp 2>&1 | tee {shlex.quote(rel_dir)}/cutover.log

docker inspect --format 'Image={{{{.Config.Image}}}} ImageID={{{{.Image}}}} Health={{{{.State.Health.Status}}}} Rev={{{{index .Config.Labels "org.opencontainers.image.revision"}}}}' superset_mcp | tee {shlex.quote(rel_dir)}/mcp-after.txt
"""
    res = run_ssh(args.ssh_host, remote_script, stdin_bytes=tar_proc.stdout)
    sys.stdout.write(res.stdout.decode(errors="replace"))
    if res.returncode != 0:
        sys.stderr.write(res.stderr.decode(errors="replace"))
        return res.returncode

    # 4. Run automatic post-release verification if viewer & maker users are provided
    if args.viewer_user and args.maker_user:
        verify_script = Path(__file__).with_name("verify_superset_production.py")
        print("\n=== Running automatic post-release production verification ===")
        v_proc = subprocess.run(
            [
                sys.executable,
                str(verify_script),
                "--ssh-host",
                args.ssh_host,
                "--viewer-user",
                args.viewer_user,
                "--maker-user",
                args.maker_user,
            ],
            check=False,
        )
        return v_proc.returncode

    print(
        "\nRelease healthy. Next step (required): run verify_superset_production.py "
        "with --viewer-user and --maker-user."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
