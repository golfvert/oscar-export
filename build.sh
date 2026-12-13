#!/bin/sh
# Build the container image.
#
#   IMAGE=<registry/name> TAG=<tag> ./build.sh            local build for this machine
#   IMAGE=<registry/name> TAG=<tag> PUSH=1 ./build.sh     multi-platform build, pushed
#
# IMAGE and TAG are required. The image is also tagged :latest.
# With PUSH=1 (needs "docker login" to the registry):
#   PLATFORMS  platforms to build (default linux/amd64,linux/arm64)
#   BUILDER    buildx builder to use (default oscar-export-builder, created on
#              first use with the docker-container driver; your default builder
#              is not changed)
set -eu

: "${IMAGE:?set IMAGE, e.g. IMAGE=registry.example.org/oscar-export}"
: "${TAG:?set TAG, e.g. TAG=1.0.0}"
PUSH="${PUSH:-0}"
PLATFORMS="${PLATFORMS:-linux/amd64,linux/arm64}"
BUILDER="${BUILDER:-oscar-export-builder}"

cd "$(dirname "$0")"

if [ "$PUSH" = "1" ]; then
  if ! docker buildx inspect "$BUILDER" >/dev/null 2>&1; then
    echo "Creating buildx builder $BUILDER"
    docker buildx create --name "$BUILDER" --driver docker-container >/dev/null
  fi
  docker buildx build --builder "$BUILDER" --platform "$PLATFORMS" \
    -t "$IMAGE:$TAG" -t "$IMAGE:latest" --push .
  echo "Pushed $IMAGE:$TAG and $IMAGE:latest ($PLATFORMS)"
else
  docker build -t "$IMAGE:$TAG" -t "$IMAGE:latest" .
  echo "Built $IMAGE:$TAG and $IMAGE:latest (local only)"
fi
