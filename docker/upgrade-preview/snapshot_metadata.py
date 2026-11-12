"""Restore a fresh metadata copy without historical logs; leave the source intact."""

import argparse
import datetime
import hashlib
import json
from pathlib import Path
import re
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--phase", choices=("rehearsal", "production"), required=True)
parser.add_argument("--apply", action="store_true")
args = parser.parse_args()
target = "superset_610_rehearsal_20261112" if args.phase == "rehearsal" else "superset_610_20261112"
container = "superset-db-1"
database = json.loads(subprocess.check_output(["docker", "inspect", container]))[0]
environment = dict(value.split("=", 1) for value in database["Config"]["Env"])
user = environment["POSTGRES_USER"]
assert re.fullmatch(r"[a-zA-Z_][a-zA-Z_0-9]*", user)
assert environment["POSTGRES_DB"] == "superset"
exists = subprocess.check_output(["docker", "exec", container, "psql", "-X", "-U", user, "-d", "postgres", "-tAc",
                                  f"SELECT count(*) FROM pg_database WHERE datname='{target}'"], text=True).strip()
assert exists == "0", "Target database already exists; inspect it before continuing"
if args.phase == "production" and args.apply:
    for name in ("superset_app", "superset_worker", "superset_worker_beat"):
        state = json.loads(subprocess.check_output(["docker", "inspect", name]))[0]["State"]
        assert not state["Running"], "Freeze all original app services before the final snapshot"
if not args.apply:
    print(json.dumps({"apply": False, "phase": args.phase, "target": target,
                      "freeze_required": args.phase == "production", "historical_logs": False}))
    raise SystemExit(0)

root = Path("/data/backups/superset-upgrade-6.1.0-20261112")
root.mkdir(mode=0o700, parents=True, exist_ok=True)
stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
archive = root / f"{args.phase}-{stamp}-without-historical-logs.dump"
log = root / f"{args.phase}-{stamp}.log"
with archive.open("xb") as output, log.open("x") as errors:
    archive.chmod(0o600)
    log.chmod(0o600)
    subprocess.run(["docker", "exec", container, "pg_dump", "-U", user, "-d", "superset", "-Fc", "-Z1",
                    "--exclude-table-data=public.logs"], stdout=output, stderr=errors, check=True)
    subprocess.run(["docker", "exec", container, "createdb", "-U", user, "-O", user, target], stdout=errors, stderr=errors, check=True)
    with archive.open("rb") as data:
        subprocess.run(["docker", "exec", "-i", container, "pg_restore", "--exit-on-error", "--no-owner", "-U", user, "-d", target],
                       stdin=data, stdout=errors, stderr=errors, check=True)
with archive.open("rb") as data:
    digest = hashlib.sha256(data.read()).hexdigest()
receipt = {"phase": args.phase, "target": target, "historical_logs": False,
           "source_database_unchanged": True, "archive": str(archive),
           "archive_bytes": archive.stat().st_size, "sha256": digest}
(root / f"{args.phase}-receipt.json").write_text(json.dumps(receipt, indent=2))
print(json.dumps(receipt))
