# OSCAR/Surface -> zip -> WIS2 WNM
FROM python:3.12-alpine

# tini: PID 1 (signal handling)
# tzdata: honour TZ in logs and HARVEST_TIME
# nodejs: runs gen_wigos_yml.js / verify_wigos_yml.js
RUN apk add --no-cache ca-certificates tini tzdata nodejs

WORKDIR /app
COPY pyproject.toml ./
COPY oscar_export ./oscar_export
# git is only needed to fetch pyoscar at build time (pinned in pyproject.toml
# to the 0.10.0 release commit 85504f8)
RUN apk add --no-cache --virtual .build-deps git \
 && pip install --no-cache-dir . \
 && apk del .build-deps \
 && adduser -D -H -u 1000 oscar \
 && mkdir -p /log/wsi_mapping && chown -R oscar /log

# Defaults. CENTRE_ID and BASE_URL have none: set them in docker-compose.yml
ENV OSCAR_ENV=prod \
    DATA_DIR=/log \
    HARVEST_TIME=02:00 \
    RUN_ON_START=true \
    KEEP_FILES=7 \
    LOG_LEVEL=INFO \
    PYTHONUNBUFFERED=1

USER oscar
VOLUME /log

ENTRYPOINT ["/sbin/tini", "--", "oscar-export-service"]
