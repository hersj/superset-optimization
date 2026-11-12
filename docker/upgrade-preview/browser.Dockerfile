FROM superset-upgrade:6.1.0-a3d37898181f
USER root
RUN /app/docker/apt-install.sh chromium chromium-driver fonts-noto-cjk
USER superset
