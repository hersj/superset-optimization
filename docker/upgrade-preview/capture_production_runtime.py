"""Capture server-only environment files and the original Compose rollback."""

import argparse
import json
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--apply", action="store_true")
args = parser.parse_args()
root = Path("/superset/upgrades/superset-6.1.0-20261112/production-private")
names = ("superset_app", "superset_worker", "superset_worker_beat")
services = {}
volumes = {}
baseline = []
image_environment = {
    "PATH", "HOME", "LANG", "GPG_KEY", "PYTHON_VERSION", "PYTHON_SHA256",
    "PYTHON_PIP_VERSION", "PYTHON_GET_PIP_URL", "PYTHON_GET_PIP_SHA256",
    "PIP_INDEX_URL", "UV_INDEX_URL",
}
if args.apply:
    assert not root.exists()
    root.mkdir(mode=0o700)

for name, label in zip(names, ("web", "worker", "beat")):
    item = json.loads(subprocess.check_output(["docker", "inspect", name]))[0]
    config = item["Config"]
    environment = dict(value.split("=", 1) for value in config["Env"])
    assert environment["DATABASE_DB"] == "superset"
    assert all("\n" not in value and "\r" not in value for value in environment.values())
    assert item["State"]["Running"]
    original = root / f"{label}-original.env"
    candidate = root / f"{label}.env"
    if args.apply:
        original.write_text("".join(f"{key}={value}\n" for key, value in environment.items()))
        candidate.write_text("".join(
            f"{key}={'superset_610_20261112' if key == 'DATABASE_DB' else value}\n"
            for key, value in environment.items() if key not in image_environment
        ))
        original.chmod(0o600)
        candidate.chmod(0o600)
    mounts = []
    for mount in item["Mounts"]:
        source = mount["Name"] if mount["Type"] == "volume" else mount["Source"]
        mounts.append({"type": mount["Type"], "source": source,
                       "target": mount["Destination"], "read_only": not mount["RW"]})
        if mount["Type"] == "volume":
            volumes[source] = {"external": True, "name": source}
    service = {
        "image": config["Image"], "container_name": name,
        "user": config["User"],
        "command": config["Cmd"], "restart": item["HostConfig"]["RestartPolicy"]["Name"],
        "env_file": [{"path": str(original), "format": "raw"}], "volumes": mounts,
        "networks": {"superset": {"ipv4_address": item["NetworkSettings"]["Networks"]["superset_default"]["IPAddress"]}},
    }
    health = config.get("Healthcheck", {})
    if health.get("Test") == ["NONE"]:
        service["healthcheck"] = {"disable": True}
    elif health.get("Test"):
        service["healthcheck"] = {
            "test": [argument.replace("$", "$$") for argument in health["Test"]]
        }
        for old, new in (("Interval", "interval"), ("Timeout", "timeout"), ("StartPeriod", "start_period")):
            if health.get(old):
                service["healthcheck"][new] = f"{health[old]}ns"
        if health.get("Retries"):
            service["healthcheck"]["retries"] = health["Retries"]
    if item["HostConfig"]["Memory"]:
        service["mem_limit"] = item["HostConfig"]["Memory"]
    bindings = item["HostConfig"].get("PortBindings") or {}
    if bindings:
        assert name == "superset_app" and set(bindings) == {"8081/tcp", "8088/tcp"}
        assert all(
            value["HostPort"] == port.split("/")[0]
            and value["HostIp"] in ("", "0.0.0.0", "::")
            for port, values in bindings.items() for value in values
        )
        service["ports"] = ["8081:8081", "8088:8088"]
    services[config["Labels"]["com.docker.compose.service"]] = service
    baseline.append({"name": name, "pid": item["State"]["Pid"], "image_id": item["Image"],
                     "image": config["Image"], "started_at": item["State"]["StartedAt"]})

if args.apply:
    rollback = {"services": services, "volumes": volumes,
                "networks": {"superset": {"external": True, "name": "superset_default"}}}
    (root / "rollback.compose.json").write_text(json.dumps(rollback, indent=2))
    (root / "rollback.compose.json").chmod(0o600)
    (root / "runtime-before.json").write_text(json.dumps(baseline, indent=2))
print(json.dumps({"apply": args.apply, "service_count": len(services), "target_database": "superset_610_20261112"}))
