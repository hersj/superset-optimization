# Superset Production Change & Release Guardrails

Standard scripts under `scripts/release/` prevent common production regressions (missed files in overlay builds, Web/MCP RBAC drift, broken published charts, and unrecoverable UI edits).

## Environment Variables (Optional)

```bash
export SUPERSET_PROD_SSH="root@<prod-host>"
export SUPERSET_META_DB="superset_610_20261112"
export SUPERSET_VERIFY_VIEWER="<active-viewer-username>"
export SUPERSET_VERIFY_MAKER="<active-maker-username>"
```

## Standard Workflow

### 1. Snapshot Before UI / RBAC / Dashboard Changes

```bash
python3 scripts/release/snapshot_superset_metadata.py --reason rbac-adjust
```

Creates a read-only gzipped dump of dashboards, charts, datasets, roles, permissions, and RLS rules on the server before editing production metadata.

### 2. Diff-Driven MCP Release (Never Hand-Pick Files)

Preview exact `git diff` file list, cross-service impact (`superset_app` / `superset_worker`), and rollback command:

```bash
python3 scripts/release/release_superset_mcp.py --repo . --target-rev HEAD
```

Execute release and run automatic post-release verification:

```bash
python3 scripts/release/release_superset_mcp.py --repo . --target-rev HEAD --execute
```

### 3. Mandatory Post-Change Verification (Web + MCP)

Run after **any** dashboard edit, role/RBAC change, dataset/view update, or image release:

```bash
python3 scripts/release/verify_superset_production.py
```

Exit code is `0` only when all checks pass (container health, published dashboard/chart integrity, Web + MCP viewer & maker RBAC/RLS checks, audit log `user_id` check, and recent error log redline scan).
