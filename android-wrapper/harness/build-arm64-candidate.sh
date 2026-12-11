#!/usr/bin/env bash
# Build the entire upstream distribution on a native ARM64 Linux host. No APK,
# credentials, Android permissions, signing material or host filesystem bind.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="${1:?absolute output directory required}"
[[ "$out" = /* ]] || exit 2
[[ "$(uname -m)" = aarch64 ]] || { echo 'ARM64 host required'; exit 2; }
mkdir -p "$out"
version="$(node -p "require('$here/upstream.json').version")"
node_version="$(node -p "require('$here/upstream.json').node")"
context="$(mktemp -d)"
image="chatdemo-harness-candidate:local"
cid=''
cleanup() { if [[ -n "$cid" ]]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi; rm -rf "$context"; }
trap cleanup EXIT
cp "$here/Dockerfile.candidate" "$context/Dockerfile"
docker pull --platform linux/arm64 ubuntu:24.04
base="$(docker image inspect ubuntu:24.04 --format '{{index .RepoDigests 0}}')"
[[ "$base" =~ ^[^[:space:]]+@sha256:[a-f0-9]{64}$ ]] || exit 2
printf '%s\n' "$base" > "$out/base-image.txt"
docker build --platform linux/arm64 --build-arg BASE_IMAGE="$base" --build-arg NODE_VERSION="$node_version" --build-arg DSH_VERSION="$version" -t "$image" "$context"
cid="$(docker create --network none "$image")"
docker cp "$cid:/opt/chatdemo/harness/package-lock.json" "$out/package-lock.json"
docker cp "$cid:/opt/chatdemo/node.sha256" "$out/node.sha256"
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges "$image" sh -c 'node -v && pnpm -v && dsh --version && find /opt/chatdemo/harness/node_modules -name "*.node" -type f -exec file {} +' > "$out/native-dependencies.txt"
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges -v "$here:/fixture:ro" "$image" timeout --kill-after=10s 360s node /fixture/smoke.mjs /opt/chatdemo/harness --restricted
docker export "$cid" | gzip -1 > "$out/arm64-linux-rootfs.tar.gz"
(cd "$out" && sha256sum arm64-linux-rootfs.tar.gz package-lock.json node.sha256 base-image.txt native-dependencies.txt > SHA256SUMS)
printf '%s\n' 'Host candidate only. Android PRoot/loader and extraction not included. Do not install or redistribute.' > "$out/NOT-ANDROID-RUNTIME.txt"
