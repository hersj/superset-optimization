ARG BASE_IMAGE
FROM ${BASE_IMAGE}
USER root
RUN uv pip install --no-cache -r requirements/base.txt fastmcp==3.1.0
