#!/usr/bin/env bash
set -euo pipefail
umask 077
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
python3 - "$temp" <<'PY'
import os, json, base64, pathlib, sys
p=pathlib.Path(sys.argv[1])
bundle=json.loads(os.environ['ANDROID_SIGNING_BUNDLE'])
(p/'key.p12').write_bytes(base64.b64decode(bundle['keystore'], validate=True))
(p/'store-password').write_text(bundle['password']+'\n')
(p/'key-password').write_text(bundle['password']+'\n')
PY
unset ANDROID_SIGNING_BUNDLE
tools="$ANDROID_HOME/build-tools/35.0.0"
"$tools/zipalign" -P 16 -f 4 "$1" "$temp/aligned.apk"
"$tools/apksigner" sign --ks "$temp/key.p12" --ks-type PKCS12 --ks-key-alias chatdemo --ks-pass "file:$temp/store-password" --key-pass "file:$temp/key-password" --out "$2" "$temp/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$2"
