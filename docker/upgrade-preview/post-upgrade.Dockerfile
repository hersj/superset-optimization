ARG BASE_IMAGE
FROM ${BASE_IMAGE}
USER root
ARG REVISION
LABEL org.opencontainers.image.revision="${REVISION}" sellerfox.frontend.source.revision="${REVISION}"
COPY superset /app/superset
COPY docker/upgrade-preview/mcp_runtime_config.py /app/docker/upgrade-preview/mcp_runtime_config.py
RUN REVISION="$REVISION" python -c 'import json,os; from pathlib import Path; Path("/app/superset/static/version_info.json").write_text(json.dumps({"version":"6.1.0","GIT_SHA":os.environ["REVISION"]}))'
