ARG BASE_IMAGE
FROM ${BASE_IMAGE}
USER root
RUN uv venv /opt/certbot && uv pip install --no-cache --python /opt/certbot/bin/python certbot==5.8.0
ENTRYPOINT ["/opt/certbot/bin/certbot"]
HEALTHCHECK NONE
