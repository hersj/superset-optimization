ARG BASE_IMAGE
FROM ${BASE_IMAGE}
USER root
ARG REVISION
LABEL org.opencontainers.image.revision="${REVISION}" sellerfox.frontend.source.revision="${REVISION}"
COPY docker/upgrade-preview/forecast-requirements.txt /tmp/forecast-requirements.txt
RUN uv pip freeze --exclude-editable > /tmp/installed-constraints.txt && \
    uv pip install --no-cache --only-binary :all: --constraint /tmp/installed-constraints.txt -r /tmp/forecast-requirements.txt && \
    mkdir -p /app/extensions && \
    rm /tmp/installed-constraints.txt /tmp/forecast-requirements.txt
COPY superset /app/superset
COPY docker/pythonpath_dev/superset_config.py /app/docker/pythonpath_dev/superset_config.py
RUN REVISION="$REVISION" python -c 'import json,os; from pathlib import Path; Path("/app/superset/static/version_info.json").write_text(json.dumps({"version":"6.1.0","GIT_SHA":os.environ["REVISION"]}))'
