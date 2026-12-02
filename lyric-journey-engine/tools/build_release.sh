#!/usr/bin/env bash
# Deterministic release build for the Lyric Journey engine. Writes $OUT (default ../release/$VER) only. Uploads nothing.
# After the tarball is hashed, this script fills pins in PINS.json, bootstrap_engine.sh,
# and $SKILLS/lj-engine/ (default ../skills-draft; the skill must embed a byte-identical copy of the bootstrap).
# The PINS.json inside the archive cannot carry the archive's own hash: its archive field is
# replaced by a note before packing, so rebuilding from the same tree is byte-identical.
set -euo pipefail
VER=0.2.0-rc1; NAME=lyric-journey-engine-$VER
SRC="$(cd "$(dirname "$0")/.." && pwd)"; OUT="${OUT:-$SRC/../release/$VER}"; STAGE=$(mktemp -d)
SKILLS="${SKILLS:-$(cd "$SRC/.." && pwd)/skills-draft}"
mkdir -p "$OUT" "$STAGE/$NAME"

# Stage the engine tree. Do not vendor Chrome (~203 MB) or private song examples.
cp -a "$SRC/scripts" "$SRC/template" "$SRC/vendor" "$SRC/toolkit" \
  "$SRC/README.md" "$SRC/LICENSE" "$SRC/NOTICES.md" "$SRC/FONTS.md" \
  "$SRC/requirements.txt" "$SRC/PINS.json" "$STAGE/$NAME/"
# Bootstrap lives in skills/lj-engine and engine/tools; do not pack it with FILL pins.
# Drop caches and junk; keep font licences and vendored playwright/three.
find "$STAGE" -name '__pycache__' -prune -exec rm -rf {} +
find "$STAGE" -name '.DS_Store' -delete
find "$STAGE" -name '._*' -delete
find "$STAGE" -type d -exec chmod 755 {} +; find "$STAGE" -type f -exec chmod 644 {} +
chmod 755 "$STAGE/$NAME/scripts/lj"
python3 - "$STAGE/$NAME/PINS.json" << 'PY'
import json, sys
p = sys.argv[1]; d = json.load(open(p))
d["archive"] = {"name": d["archive"]["name"], "note": "the archive's own sha256/bytes live in the release SHA256SUMS, MANIFEST.json and the lj-engine bootstrap pins"}
json.dump(d, open(p, "w"), indent=2); open(p, "a").write("\n")
PY

( cd "$STAGE" && tar --sort=name --mtime='2026-12-02 00:00:00Z' --owner=0 --group=0 --numeric-owner -cf - "$NAME" | gzip -n -9 > "$OUT/$NAME.tar.gz" )
MEMBERS=$(tar -tzf "$OUT/$NAME.tar.gz" | wc -l)
# unpack cap for the bootstrap: unpacked total + 5%, rounded up to the next MiB
MAXU=$(python3 -c "import tarfile,sys; t=sum(m.size for m in tarfile.open(sys.argv[1]).getmembers()); print(((t*105//100)//1048576+1)*1048576)" "$OUT/$NAME.tar.gz")
python3 - "$STAGE/$NAME" "$OUT/$NAME.tar.gz" "$VER" "$MEMBERS" > "$OUT/MANIFEST.json" << 'PY'
import hashlib, json, os, sys
root, arc, ver, members = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
h = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
files = []
for d, _, fs in os.walk(root):
    for f in sorted(fs):
        p = os.path.join(d, f); files.append({'path': os.path.relpath(p, root), 'sha256': h(p), 'bytes': os.path.getsize(p)})
files.sort(key=lambda x: x['path'])
print(json.dumps({'name': 'lyric-journey-engine', 'version': ver, 'members': members,
                  'assets': [{'name': os.path.basename(arc), 'sha256': h(arc), 'bytes': os.path.getsize(arc)}],
                  'files': files}, indent=1))
PY
( cd "$OUT" && sha256sum "$NAME.tar.gz" MANIFEST.json > SHA256SUMS )
ARC_SHA=$(sha256sum "$OUT/$NAME.tar.gz" | cut -d' ' -f1)
ARC_BYTES=$(stat -c %s "$OUT/$NAME.tar.gz")
MAN_SHA=$(sha256sum "$OUT/MANIFEST.json" | cut -d' ' -f1)
SUM_SHA=$(sha256sum "$OUT/SHA256SUMS" | cut -d' ' -f1)
rm -rf "$STAGE"

# Fill pins now that the bytes are known.
python3 - "$SRC/PINS.json" "$ARC_SHA" "$ARC_BYTES" "$MEMBERS" << 'PY'
import json, sys
p, sha, raw, members = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
d = json.load(open(p))
d["archive"] = {"name": d["archive"]["name"], "sha256": sha, "bytes": raw, "members": members}
json.dump(d, open(p, "w"), indent=2)
open(p, "a").write("\n")
PY
# Patch bootstrap pins (engine copy and later the skill copy).
patch_boot() {
  local f="$1"
  python3 - "$f" "$ARC_SHA" "$ARC_BYTES" "$MAN_SHA" "$SUM_SHA" "$MEMBERS" "$MAXU" << 'PY'
import sys, re
path, a, b, m, s, n, mx = sys.argv[1:8]
t = open(path).read()
def sub(key, val):
    global t
    t, c = re.subn(r'^' + key + r'=.*$', key + '=' + val, t, count=1, flags=re.M)
    if c != 1:
        raise SystemExit('failed to patch %s in %s' % (key, path))
sub('PIN_ARCHIVE_SHA', a)
sub('PIN_ARCHIVE_BYTES', b)
sub('PIN_MANIFEST_SHA', m)
sub('PIN_SUMS_SHA', s)
sub('PIN_MEMBERS', n)
sub('MAX_UNPACKED_BYTES', mx)
open(path, 'w').write(t)
PY
}
patch_boot "$SRC/tools/bootstrap_engine.sh"
mkdir -p "$SKILLS/lj-engine"
cp -a "$SRC/tools/bootstrap_engine.sh" "$SKILLS/lj-engine/bootstrap_engine.sh"
# Embed the bootstrap, byte-identical, in the skill if a fence is present.
SKILL="$SKILLS/lj-engine/SKILL.md"
if [ -f "$SKILL" ]; then
  python3 - "$SKILL" "$SRC/tools/bootstrap_engine.sh" << 'PY'
import sys, re
skill, boot = sys.argv[1], open(sys.argv[2]).read()
if not boot.endswith('\n'): boot += '\n'
text = open(skill).read()
pat = re.compile(r'```bash bootstrap_engine.sh\n.*?```', re.S)
repl = '```bash bootstrap_engine.sh\n' + boot + '```'
if pat.search(text):
    text = pat.sub(lambda _m: repl, text, count=1)
else:
    text = text.rstrip() + '\n\n## bootstrap_engine.sh (byte-identical to tools/bootstrap_engine.sh)\n\n' + repl + '\n'
open(skill, 'w').write(text)
PY
  python3 - "$SKILL" "$ARC_SHA" "$ARC_BYTES" "$MAN_SHA" "$SUM_SHA" "$MEMBERS" "$MAXU" << 'PY'
import sys, re
skill, a, b, m, s, n, mx = sys.argv[1:8]
text = open(skill).read()
block = ('<!-- pins:start (written by tools/build_release.sh) -->\n'
  '- Archive: `lyric-journey-engine-0.2.0-rc1.tar.gz`, ' + b + ' bytes, SHA-256 `' + a + '`, ' + n + ' members\n'
  '- Archive URL: https://github.com/AdemVessell/bot-video-engines/releases/download/lj-0.2.0-rc1/lyric-journey-engine-0.2.0-rc1.tar.gz\n'
  '- `MANIFEST.json` SHA-256 `' + m + '`; `SHA256SUMS` (release asset `SHA256SUMS.TXT`) SHA-256 `' + s + '`\n'
  '- `MAX_UNPACKED_BYTES` = ' + mx + ' (the bootstrap refuses an archive that unpacks larger)\n'
  '<!-- pins:end -->')
pat = re.compile(r'<!-- pins:start.*?<!-- pins:end -->', re.S)
if pat.search(text):
    text = pat.sub(lambda _m: block, text, count=1)
    open(skill, 'w').write(text)
PY
fi

echo "archive  $ARC_SHA  $ARC_BYTES bytes  $MEMBERS members"
echo "manifest $MAN_SHA"
echo "sums     $SUM_SHA"
echo "max unpacked $MAXU bytes"
