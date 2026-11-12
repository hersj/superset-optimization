FROM python:3.11.14-slim-trixie
ARG REVISION
LABEL org.opencontainers.image.version="6.1.0" \
      org.opencontainers.image.revision="${REVISION}" \
      sellerfox.frontend.source.revision="${REVISION}" \
      sellerfox.production.baseline="4bcedffa412e13f9fa47f94ed6ef9a6e5bc7bf18"
WORKDIR /app
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONPATH="/app/pythonpath:/app/docker/pythonpath_dev:/app/operator-registration" \
    SUPERSET_HOME="/app/superset_home" \
    SUPERSET_ENV="production" \
    FLASK_APP="superset.app:create_app()" \
    SUPERSET_PORT="8088" \
    PIP_INDEX_URL="https://mirrors.aliyun.com/pypi/simple/" \
    UV_INDEX_URL="https://mirrors.aliyun.com/pypi/simple/"
COPY --chmod=755 docker/apt-install.sh /app/docker/apt-install.sh
RUN /app/docker/apt-install.sh build-essential libpq-dev curl
RUN pip install --no-cache-dir uv && uv venv /app/.venv
COPY requirements/base.txt requirements/base.txt
COPY superset-core superset-core
COPY superset superset
COPY pyproject.toml setup.py MANIFEST.in README.md ./
COPY superset-frontend/package.json superset-frontend/package.json
COPY scripts/check-env.py scripts/check-env.py
COPY docker/entrypoints/run-server.sh docker/entrypoints/run-server.sh
COPY docker/pythonpath_dev/superset_config.py docker/pythonpath_dev/superset_config.py
COPY docker/upgrade-preview/preview_config.py docker/upgrade-preview/preview_config.py
RUN uv pip install --no-cache -r requirements/base.txt -e ./superset-core -e . psycopg2-binary==2.9.9 && \
    REVISION="$REVISION" python -c 'import json,os; from pathlib import Path; Path("superset/static/version_info.json").write_text(json.dumps({"version":"6.1.0","GIT_SHA":os.environ["REVISION"]}))' && \
    test -s superset/static/assets/manifest.json && \
    test -s superset/translations/zh/LC_MESSAGES/messages.json && \
    test -s superset/translations/zh/LC_MESSAGES/messages.mo && \
    useradd --create-home --uid 1000 superset && \
    mkdir -p /app/superset_home && chown superset:superset /app/superset_home
USER superset
EXPOSE 8088
HEALTHCHECK --interval=30s --timeout=5s CMD curl --fail --silent http://localhost:8088/health || exit 1
CMD ["bash", "/app/docker/entrypoints/run-server.sh"]
