#!/usr/bin/env bash
# Lyric Journey: pinned engine bootstrap (0.2.0-rc1).
# 1. Fetch archive + MANIFEST.json + SHA256SUMS from the public GitHub release (no login), or use
#    a bundled copy (--bundle DIR) when GitHub fails or --offline is set.
# 2. Verify bytes + SHA256 vs pins, vs SHA256SUMS, vs MANIFEST.json; MANIFEST/SUMS vs their pins.
# 3. Archive safety check (no absolute paths, "..", links, devices; one top folder; member count).
# 4. Extract to --dest, make a venv, install numpy + soundfile + Pillow, ffmpeg via apt only if missing,
#    optionally install pinned Chrome for Testing when no Chrome is on PATH.
# 5. lj doctor (must be 0 fail), lj selftest (unless --skip-selftest), BOOTSTRAP_RECEIPT.txt.
# Never posts, uploads or spends credits. Writes only under --dest (and apt if ffmpeg is missing).
set -euo pipefail
VER=0.2.0-rc1
NAME=lyric-journey-engine-$VER
ARCHIVE="$NAME.tar.gz"
BASE="https://github.com/AdemVessell/bot-video-engines/releases/download/lj-$VER"
PIN_ARCHIVE_SHA=cc2074f593c489bfaea2732732838f64af311d7695c7a46ceb5b5d52fe5852aa
PIN_ARCHIVE_BYTES=8316442
PIN_MANIFEST_SHA=e46d64a8ab237163c34af8f40d3c1416326c04d5b115c2179e953d4e2e71fda0
PIN_SUMS_SHA=1236ea1823d3408f7ee24b81558d5e171a88dcff4f4fdeeb23e4e5292710acd3
PIN_MEMBERS=708
MAX_UNPACKED_BYTES=26214400
PIN_CFT_SHA=9223832977a13db3646201b1341c1f9cf08afa3ceae92540116d7b0c062364fb
PIN_CFT_BYTES=203266906
PIN_CFT_URL="https://storage.googleapis.com/chrome-for-testing-public/157.0.8103.78/linux64/chrome-linux64.zip"

DEST="$HOME/lj-engine/$VER"; BUNDLED="${LJ_BUNDLE_DIR:-}"; OFFLINE=0; SELFTEST=1
while [ $# -gt 0 ]; do
  case "$1" in
    --dest) DEST="$2"; shift 2;; --bundle) BUNDLED="$2"; shift 2;; --offline) OFFLINE=1; shift;;
    --skip-selftest) SELFTEST=0; shift;; -h|--help) sed -n 2,11p "$0"; exit 0;;
    *) echo "unknown arg $1" >&2; exit 2;;
  esac
done
log() { printf '[lj-bootstrap] %s\n' "$*"; }
die() { printf '[lj-bootstrap] STOP: %s\n' "$*" >&2; exit 1; }
sha() { sha256sum "$1" | cut -d' ' -f1; }
DL="$DEST/download"; mkdir -p "$DL"; SOURCE=""

fetch_github() {
  local tmp="$DL/.gh"; rm -rf "$tmp"; mkdir -p "$tmp"
  for f in "$ARCHIVE" MANIFEST.json SHA256SUMS; do
    local remote="$f"; [ "$f" = SHA256SUMS ] && remote="SHA256SUMS.TXT"
    curl -fsSL --retry 2 --connect-timeout 15 -o "$tmp/$f" "$BASE/$remote" || return 1
  done
  mv "$tmp"/* "$DL/"; rmdir "$tmp"
}
use_bundled() {
  [ -n "$BUNDLED" ] && [ -f "$BUNDLED/$ARCHIVE" ] || die "no bundled copy (pass --bundle DIR holding $ARCHIVE, MANIFEST.json, SHA256SUMS)"
  cp -f "$BUNDLED/$ARCHIVE" "$BUNDLED/MANIFEST.json" "$BUNDLED/SHA256SUMS" "$DL/"
}
verify() {
  local a="$DL/$ARCHIVE" m="$DL/MANIFEST.json" s="$DL/SHA256SUMS"
  [ "$(stat -c %s "$a")" = "$PIN_ARCHIVE_BYTES" ] || { log "archive size mismatch"; return 1; }
  [ "$(sha "$a")" = "$PIN_ARCHIVE_SHA" ] || { log "archive SHA256 mismatch"; return 1; }
  [ "$(sha "$m")" = "$PIN_MANIFEST_SHA" ] || { log "MANIFEST.json SHA256 mismatch"; return 1; }
  [ "$(sha "$s")" = "$PIN_SUMS_SHA" ] || { log "SHA256SUMS SHA256 mismatch"; return 1; }
  grep -qx "$PIN_ARCHIVE_SHA  $ARCHIVE" "$s" || { log "SHA256SUMS line for archive missing"; return 1; }
  python3 - "$m" "$ARCHIVE" "$PIN_ARCHIVE_SHA" "$PIN_ARCHIVE_BYTES" << 'PY' || return 1
import json, sys
m, name, sha, size = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
a = [x for x in json.load(open(m))["assets"] if x["name"] == name]
assert a and a[0]["sha256"] == sha and a[0]["bytes"] == size, "MANIFEST.json entry does not match pins"
PY
}
if [ "$OFFLINE" = 0 ] && fetch_github && verify; then SOURCE="github $BASE"
else
  log "GitHub unavailable or failed verification; trying the bundled copy"
  use_bundled; verify || die "bundled copy failed verification; not installing"; SOURCE="bundled $BUNDLED"
fi
log "verified $ARCHIVE from $SOURCE"

python3 - "$DL/$ARCHIVE" "$NAME" "$PIN_MEMBERS" "$MAX_UNPACKED_BYTES" << 'PY'
import sys, tarfile
path, top, want, cap = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]); bad = []
with tarfile.open(path, "r:gz") as t:
    ms = t.getmembers()
    for m in ms:
        n = m.name
        if n.startswith("/") or ".." in n.split("/"): bad.append("unsafe path " + n)
        if n.split("/")[0] != top: bad.append("outside top folder " + n)
        if m.isdev() or m.isfifo() or m.issym() or m.islnk(): bad.append("link/device " + n)
if bad: sys.exit("archive safety FAIL:\n" + "\n".join(bad))
if len(ms) != want: sys.exit("archive safety FAIL: %d members, expected %d" % (len(ms), want))
total = sum(m.size for m in ms)
if total > cap: sys.exit("archive safety FAIL: unpacks to %d bytes, cap %d" % (total, cap))
print("[lj-bootstrap] archive safety PASS: %d members, %d bytes unpacked" % (len(ms), total))
PY
rm -rf "$DEST/$NAME" "$DEST/engine"
tar -xzf "$DL/$ARCHIVE" -C "$DEST" --no-same-owner && mv "$DEST/$NAME" "$DEST/engine"

SUDO=""; [ "$(id -u)" != 0 ] && command -v sudo >/dev/null && SUDO="sudo -n"
if ! command -v ffmpeg >/dev/null; then
  log "installing ffmpeg with apt"; $SUDO apt-get update -qq || true; $SUDO apt-get install -y -qq ffmpeg || die "ffmpeg install failed"
fi
if ! command -v node >/dev/null; then
  log "installing nodejs with apt"; $SUDO apt-get update -qq || true; $SUDO apt-get install -y -qq nodejs || die "nodejs install failed"
fi

log "creating venv at $DEST/venv"
python3 -m venv "$DEST/venv"
"$DEST/venv/bin/pip" install -q -U pip
"$DEST/venv/bin/pip" install -q -r "$DEST/engine/requirements.txt" || die "pip install failed (numpy, soundfile)"
export LJ_PYTHON="$DEST/venv/bin/python"
export LJ_PLAYWRIGHT="$DEST/engine/vendor/playwright-core"

find_chrome() {
  [ -n "${LJ_CHROME:-}" ] && [ -x "$LJ_CHROME" ] && { echo "$LJ_CHROME"; return 0; }
  [ -x "$DEST/chrome-linux64/chrome" ] && { echo "$DEST/chrome-linux64/chrome"; return 0; }
  for p in /opt/google/chrome/chrome /usr/bin/google-chrome /usr/bin/google-chrome-stable /usr/bin/chromium /usr/bin/chromium-browser; do
    [ -x "$p" ] && { echo "$p"; return 0; }
  done
  return 1
}
if ch="$(find_chrome)"; then
  export LJ_CHROME="$ch"
  log "chrome: $LJ_CHROME"
else
  log "no system Chrome; fetching pinned Chrome for Testing 157.0.8103.78"
  zip="$DL/chrome-linux64.zip"
  curl -fsSL --retry 2 -o "$zip" "$PIN_CFT_URL" || die "Chrome for Testing download failed"
  [ "$(stat -c %s "$zip")" = "$PIN_CFT_BYTES" ] || die "Chrome for Testing size mismatch"
  [ "$(sha "$zip")" = "$PIN_CFT_SHA" ] || die "Chrome for Testing SHA256 mismatch"
  rm -rf "$DEST/chrome-linux64"
  python3 - "$zip" "$DEST" << 'PY'
import sys, zipfile
z, dest = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(z) as zf:
    for n in zf.namelist():
        if n.startswith("/") or ".." in n.split("/"):
            raise SystemExit("unsafe chrome zip path " + n)
    zf.extractall(dest)
PY
  [ -x "$DEST/chrome-linux64/chrome" ] || die "chrome binary missing after unzip"
  export LJ_CHROME="$DEST/chrome-linux64/chrome"
  log "chrome: $LJ_CHROME (Chrome for Testing)"
fi

cd "$DEST/engine"
"$LJ_PYTHON" - << 'PY' >/dev/null
import numpy, soundfile
PY
scripts/lj doctor | tee "$DEST/doctor.log"
grep -q " 0 fail" "$DEST/doctor.log" || die "doctor reports failures; see $DEST/doctor.log"
ST="skipped"
DEMO=""
if [ "$SELFTEST" = 1 ]; then
  export LJ_SELFTEST_DIR="$DEST/selftest"
  mkdir -p "$LJ_SELFTEST_DIR"
  scripts/lj selftest > "$DEST/selftest.log" 2>&1 && ST="PASS" || ST="FAIL (see $DEST/selftest.log)"
  log "selftest $ST"
  # light copy lands inside the kept project folder
  DEMO=$(find "$DEST/selftest" -name '*_light.mp4' | head -1 || true)
fi
cat > "$DEST/BOOTSTRAP_RECEIPT.txt" << R
engine    $NAME
source    $SOURCE
sha256    $PIN_ARCHIVE_SHA ($PIN_ARCHIVE_BYTES bytes) verified vs pins, SHA256SUMS, MANIFEST.json
members   $PIN_MEMBERS, safety check passed
engine    $DEST/engine   (run: LJ_PYTHON=$DEST/venv/bin/python LJ_PLAYWRIGHT=$DEST/engine/vendor/playwright-core LJ_CHROME=$LJ_CHROME $DEST/engine/scripts/lj …)
doctor    $(tail -1 "$DEST/doctor.log")
selftest  $ST
demo      ${DEMO:-$DEST/selftest (0 credits, synthetic song, style contact sheet)}
date      $(date '+%Y-%m-%d %H:%M %Z')
status    release candidate, recipient-untested. PASS is evidence about this machine only.
R
[ "$ST" = "PASS" ] && [ -n "$DEMO" ] && log "demo video (show the user): $DEMO"
log "done: $DEST/BOOTSTRAP_RECEIPT.txt"
echo "export LJ_ENGINE=$DEST/engine"
echo "export LJ_PYTHON=$DEST/venv/bin/python"
echo "export LJ_PLAYWRIGHT=$DEST/engine/vendor/playwright-core"
echo "export LJ_TOOLS=$DEST/engine/toolkit"
echo "export LJ_CHROME=$LJ_CHROME"
