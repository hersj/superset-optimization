"""Switch the three app services to a verified fresh metadata copy."""

import argparse
import datetime
import json
from pathlib import Path
import subprocess
import sys
import time
import urllib.request

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--apply", action="store_true")
args = parser.parse_args()
root = Path("/superset/upgrades/superset-6.1.0-20261112")
folder = root / "source/docker/upgrade-preview"
private = root / "production-private"
image_id = "sha256:d982d3f44b8cf37bbacaa055fce7404968130eb3e9f70bf8eb57f9392e1c6dc6"
revision = subprocess.check_output(["git", "-C", str(root / "source"), "rev-parse", "HEAD"], text=True).strip()
release_env = dict(line.split("=", 1) for line in (private / "release.env").read_text().splitlines())
assert release_env["RELEASE_REVISION"] == revision
assert json.loads(subprocess.check_output(["docker", "image", "inspect", release_env["UPGRADE_IMAGE"]]))[0]["Id"] == image_id
parity = json.loads((root / "rehearsal-all-metadata-parity.json").read_text())
assert parity["all_non_generated_metadata_exact"] and parity["all_original_grants_preserved"]
background = json.loads((root / "background-acceptance.json").read_text())
assert background["async_query_success"] and background["async_result_http"] == 200
assert background["beat_tick_published_one_task"] and background["scheduled_task_completed"]
subprocess.run(["git", "-C", str(root / "source"), "diff", "--exit-code", "a3d37898181f41c141981f20e836b6c266bce000", "HEAD", "--", "superset", "superset-core", "superset-frontend", "requirements"], check=True, stdout=subprocess.DEVNULL)
before = json.loads((private / "runtime-before.json").read_text())
for item in before:
    live = json.loads(subprocess.check_output(["docker", "inspect", item["name"]]))[0]
    assert live["State"]["Running"] and live["Image"] == item["image_id"]
    assert live["State"]["Pid"] == item["pid"]
subprocess.run([sys.executable, str(folder / "snapshot_metadata.py"), "--phase", "production"],
               check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

base = ["docker", "compose", "--env-file", str(private / "release.env")]
production = base + ["-p", "superset", "-f", str(folder / "production.compose.yml")]
rollback = ["docker", "compose", "-p", "superset", "-f", str(private / "rollback.compose.json")]
verification = base + ["-p", "superset-upgrade610-verify", "-f", str(folder / "verification.compose.yml")]
preview = base + ["-p", "superset-upgrade610", "-f", str(folder / "compose.yml")]
for command in (production, rollback, verification):
    subprocess.run(command + ["config", "--quiet"], check=True, capture_output=True)
drain = b'''import json,socket,time
from superset.tasks.celery_app import app
node='celery@'+socket.gethostname()
inspector=app.control.inspect(destination=[node],timeout=3)
for attempt in range(1 if CHECK_ONLY else 30):
 active=inspector.active();reserved=inspector.reserved();scheduled=inspector.scheduled()
 assert active is not None and node in active and reserved is not None and node in reserved and scheduled is not None and node in scheduled
 with app.connection_for_read() as connection:
  assert connection.transport.driver_type=='redis'
  channel=connection.channel()
  # Redis removes empty list keys; passive declarations reject an empty queue.
  queued=channel._size('celery')
 counts={'active':len(active[node]),'reserved':len(reserved[node]),'scheduled':len(scheduled[node]),'queued':queued}
 if CHECK_ONLY or not any(counts.values()):
  print('DRAIN_STATE='+json.dumps(counts),flush=True);break
 time.sleep(2)
else:raise RuntimeError('Original worker did not drain; retain its running tasks')
'''
if not args.apply:
    subprocess.run(["docker", "exec", "-i", "superset_worker", "python", "-"],
                   input=b"CHECK_ONLY=True\n" + drain, check=True)
    print(json.dumps({"apply": False, "release": revision, "verified_image": image_id,
                      "source_database_retained": "superset", "new_database": "superset_610_20261112",
                      "historical_logs_copied": False, "rehearsal_compared_tables": parity["compared_tables"]}))
    raise SystemExit(0)

report = {"release": revision, "image_id": image_id, "phases": [], "status": "starting"}
frozen = False
worker_stopped = False
new_started = False

def step(name, command, data=None):
    event = {"stage": name, "started_at": datetime.datetime.now(datetime.timezone.utc).isoformat()}
    print(json.dumps(event), flush=True)
    path = root / ("cutover-" + name + ".log")
    with path.open("w") as log:
        path.chmod(0o600)
        result = subprocess.run(command, input=data, stdout=log, stderr=log)
    event.update({"exit_code": result.returncode, "finished_at": datetime.datetime.now(datetime.timezone.utc).isoformat()})
    report["phases"].append(event)
    print(json.dumps(event), flush=True)
    result.check_returncode()
    return path

try:
    step("stop-qa-worker", verification + ["stop", "--timeout", "60", "worker"])
    frozen = True
    step("stop-old-beat", rollback + ["stop", "--timeout", "60", "superset-worker-beat"])
    report["access_interruption_started_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    step("stop-old-web", rollback + ["stop", "--timeout", "60", "superset"])
    step("drain-old-worker", ["docker", "exec", "-i", "superset_worker", "python", "-"], b"CHECK_ONLY=False\n" + drain)
    worker_stopped = True
    step("stop-old-worker", rollback + ["stop", "--timeout", "30", "superset-worker"])
    step("final-snapshot", [sys.executable, str(folder / "snapshot_metadata.py"), "--phase", "production", "--apply"])
    check = verification + ["run", "--rm", "--no-deps", "-T", "-e", "DATABASE_DB=superset_610_20261112", "metadata-check"]
    step("metadata-upgrade", check + ["superset", "db", "upgrade"])
    step("metadata-init", check + ["superset", "init"])
    permissions = (folder / "restore_legacy_role_permissions.py").read_bytes()
    step("preserve-permissions", check + ["python", "-", "--database", "superset_610_20261112", "--apply"], permissions)
    step("metadata-parity", [sys.executable, str(folder / "verify_metadata_parity.py"), "--phase", "production"])
    final = json.loads((root / "production-all-metadata-parity.json").read_text())
    assert final["all_non_generated_metadata_exact"] and final["all_original_grants_preserved"]
    step("stop-preview", preview + ["stop", "--timeout", "60", "web", "cache"])
    new_started = True
    step("start-new-services", production + ["up", "-d", "--no-deps", "--force-recreate", "superset", "superset-worker", "superset-worker-beat"])
    deadline = time.monotonic() + 180
    while time.monotonic() < deadline:
        states = [json.loads(subprocess.check_output(["docker", "inspect", name]))[0]
                  for name in ("superset_app", "superset_worker", "superset_worker_beat")]
        if all(item["State"]["Running"] for item in states) and all(
            item["State"].get("Health", {}).get("Status") == "healthy" for item in states[:2]
        ):
            break
        time.sleep(3)
    else:
        raise RuntimeError("New services failed readiness")
    assert all(item["Image"] == image_id for item in states)
    assert all(not Path(f"/proc/{item['pid']}").exists() for item in before)
    with urllib.request.urlopen("http://127.0.0.1:8088/health", timeout=10) as response:
        assert response.status == 200
    report["access_restored_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    report["services"] = [{"name": item["Name"].strip("/"), "pid": item["State"]["Pid"],
                           "image_id": item["Image"], "started_at": item["State"]["StartedAt"]} for item in states]
    report["status"] = "switched_pending_business_acceptance"
except Exception as error:
    report["error_type"] = type(error).__name__
    report["status"] = "failed"
    if frozen:
        if new_started:
            step("stop-failed-new-services", production + ["stop", "--timeout", "60", "superset-worker-beat", "superset", "superset-worker"])
        restore = ["superset", "superset-worker-beat"]
        if worker_stopped:
            restore.append("superset-worker")
        step("rollback-old-services", rollback + ["up", "-d", "--no-deps", "--force-recreate", *restore])
        report["status"] = "old_services_restored_pending_acceptance"
    raise
finally:
    (root / "cutover-receipt.json").write_text(json.dumps(report, indent=2))
    print("CUTOVER_RESULT=" + json.dumps(report), flush=True)
