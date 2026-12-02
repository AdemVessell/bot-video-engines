"""lj selftest: a synthetic song through every step, in a temporary folder.

 1. lj doctor must be ready.
 2. Offline test of the Forced Alignment request builder: the multipart body
    has file and text parts (audio bytes untouched, text exact), the auth
    header is xi-api-key, a non-200 writes elevenlabs_error.json and exits
    non-zero, and no API key is written to any file. No network.
 3. A 24 s synthetic song (ffmpeg) and a sheet with section labels, a note,
    parentheses, a curly apostrophe and an accent. lj new.
 4. A fake ElevenLabs reply built from known word times, with quirks a real one may
    have: spaces as words, parentheses and the curly apostrophe dropped, one sheet
    word split in three, two sheet words merged into one, and one word missing.
    lj align --response: every aligned word must land on its known onset; the
    merged and the missing words must be flagged, and the missing one placed in
    its gap. This step must never touch the network.
 5. lj timing-check passes, and fails with --final while words await review.
    lj earcheck makes its cut with a prompt per flagged passage.
 6. Corrections (two confirmed, one moved), lj fix, and --final passes, with every
    correction on record.
 7. lj check passes on the default journey / vertical look: every word, with its
    ’ and é, legible at its onset. A still at 7.16 s (the first line settled)
    shows a seeded aurora/nebula placeholder as a lower-half card (not behind
    the type). Other styles use a soft backdrop (0 credits, no Imagine call).
 8. For each style in styles.json (journey plus the nine stage styles) lj check
    must pass with a 0-credit placeholder clip graded by that style, and one settled
    still is kept (7.16 s). paper is also checked in 4:5, 1:1, 3:4 and 16:9 and
    journey in 4:5. A contact sheet is assembled from the stills.
 9. lj render, 2 s from 7.2 s in the default journey / vertical look, plus a
    short-side-720 light copy (720x1280); lj verify --partial: clean decode,
    the sound in sync with the master.

The folder is kept when a step fails, or always with LJ_KEEP=1.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
LJ = os.path.join(HERE, 'lj')
SHEET = """# selftest sheet: labels, a note, parentheses, a curly apostrophe and an accent
[Verse]
the river keeps its own time
we were made of (salt and light)

[Chorus]
don’t let the evening go
café lights on the water
(oh-oh-oh)
"""
LINE_STARTS = [5.0, 8.6, 12.4, 15.8, 19.4]
STEP, LEN = 0.42, 0.32
# After "time" has arrived (7.10) and before the portrait exit at ~7.22.
STILL_T = '7.16'
def _backdrop(tint=None):
    d = {
        'id': 'A0', 'path': 'assets/imagine/placeholder.mp4', 'kind': 'video',
        't0': 5.0, 't1': 8.8, 'mode': 'backdrop', 'opacity': 0.6,
        'dist': 240, 'dy': 0.0, 'fill': 0.92, 'yaw': 0,
        'source': 'procedural seeded aurora, 0 credits',
    }
    if tint:
        d['tint'] = tint
    return d
STYLE_ASSETS = {
    # Journey: lower-half card, not parked behind the type. Warm tint is allowed here.
    'journey': {
        'id': 'A0', 'path': 'assets/imagine/placeholder.mp4', 'kind': 'video',
        't0': 5.0, 't1': 8.8, 'mode': 'card', 'opacity': 0.85,
        'dist': 130, 'dy': -0.42, 'fill': 0.32, 'yaw': 0,
        'tint': '#e8b87a', 'lip': '#c9b79a',
        'source': 'procedural seeded aurora, 0 credits',
    },
    'kinetic': _backdrop('#d8dee8'),
    'neon': _backdrop('#c07cff'),
    'minimal': _backdrop('#d4d4d4'),
    'zine': _backdrop('#e0c49a'),
    'dreamy': _backdrop('#f0c0d8'),
}



def truth():
    """Known times for every sheet word: [(text, start, end)]."""
    out = []
    lines = [l for l in SHEET.splitlines() if l.strip() and not l.startswith(('#', '['))]
    for t0, line in zip(LINE_STARTS, lines):
        for k, w in enumerate(line.split()):
            s = t0 + k * STEP
            out.append((w, round(s, 3), round(s + (1.2 if w == '(oh-oh-oh)' else LEN), 3)))
    return out


def fake_reply(words):
    """What a forced-alignment reply could look like for this sheet."""
    out, chars = [], []
    i = 0
    while i < len(words):
        w, s, e = words[i]
        if w == 'own':                       # missing from the reply
            i += 1
            continue
        if w == 'café':                 # merged with the next word
            nxt = words[i + 1]
            pieces = [('café lights', s, nxt[2])]
            i += 1
        elif w == '(oh-oh-oh)':              # split in three
            third = (e - s) / 3
            pieces = [('oh', s + k * third, s + (k + 1) * third) for k in range(3)]
        else:                                # punctuation dropped, the apostrophe straightened
            pieces = [(w.strip('()').replace('’', "'"), s, e)]
        for text, a, b in pieces:
            if out:
                out.append({'text': ' ', 'start': out[-1]['end'], 'end': a, 'loss': 0.0})
            out.append({'text': text, 'start': round(a, 3), 'end': round(b, 3), 'loss': round(0.1 + 0.03 * (len(out) % 7), 3)})
            span = (b - a) / max(1, len(text))
            chars += [{'text': c, 'start': round(a + k * span, 3), 'end': round(a + (k + 1) * span, 3)} for k, c in enumerate(text)]
        i += 1
    return {'characters': chars, 'words': out, 'loss': 0.21}


def run(args, env=None, expect=0):
    t = time.time()
    r = subprocess.run([LJ] + args, capture_output=True, text=True, env={**os.environ, **(env or {})})
    if r.returncode != expect:
        raise AssertionError(f'lj {" ".join(args)} exited {r.returncode}, expected {expect}\n{r.stdout[-3000:]}\n{r.stderr[-3000:]}')
    return r.stdout, time.time() - t


def main():
    if os.environ.get('LJ_SELFTEST_DIR'):
        tmp = os.path.abspath(os.environ['LJ_SELFTEST_DIR'])
        os.makedirs(tmp, exist_ok=True)
    else:
        tmp = tempfile.mkdtemp(prefix='lj-selftest-')
    proj = os.path.join(tmp, 'selftest-song')
    steps, ok = [], False
    def step(name, fn):
        t = time.time()
        detail = fn()
        steps.append((name, time.time() - t, detail or ''))
        print(f'  PASS  {name}  ({time.time() - t:.1f} s){"  · " + detail if detail else ""}', flush=True)
    try:
        step('doctor', lambda: run(['doctor'])[0].strip().splitlines()[-1])

        def request_builder():
            sys.path.insert(0, HERE)
            import align_elevenlabs as al
            wav = os.path.join(tmp, 'builder-song.wav')
            marker = b'LJWAVE-MARKER-UNTOUCHED'
            with open(wav, 'wb') as f:
                f.write(marker)
            text = "we were made of (salt and light)\ndon't let the café"
            secret = 'sk_test_do_not_write_this_key'
            body, ctype, boundary = al.build_alignment_multipart(wav, text, boundary='lj-test-boundary')
            assert ctype == 'multipart/form-data; boundary=lj-test-boundary'
            parts = body.split(b'--lj-test-boundary')
            # leading empty, file part, text part, closing '--\r\n'
            assert len(parts) == 4, len(parts)
            file_part, text_part = parts[1], parts[2]
            assert b'name="file"' in file_part
            assert b'filename="builder-song.wav"' in file_part
            assert file_part.split(b'\r\n\r\n', 1)[1] == marker + b'\r\n'
            assert b'name="text"' in text_part
            assert text_part.split(b'\r\n\r\n', 1)[1] == text.encode('utf-8') + b'\r\n'
            assert secret.encode() not in body
            assert b'xi-api-key' not in body
            headers = al.alignment_request_headers(secret, ctype)
            assert list(headers) == ['xi-api-key', 'Content-Type']
            assert headers['xi-api-key'] == secret
            out_dir = os.path.join(tmp, 'builder-align')
            os.makedirs(out_dir, exist_ok=True)
            out_path = os.path.join(out_dir, 'elevenlabs_response.json')
            err_body = b'{"detail": [{"loc": ["body", "file"], "msg": "file too large", "type": "value_error"}]}'
            try:
                al.save_alignment_failure(422, err_body, out_path)
            except SystemExit as e:
                msg = str(e)
                assert '422' in msg and 'file too large' in msg
                assert secret not in msg
            else:
                raise AssertionError('save_alignment_failure should exit non-zero')
            err_path = os.path.join(out_dir, 'elevenlabs_error.json')
            assert open(err_path, 'rb').read() == err_body
            assert not os.path.exists(out_path)
            return 'multipart file+text exact; xi-api-key header; error file on 422'
        step('request builder (offline)', request_builder)

        def make():
            song, sheet = os.path.join(tmp, 'song.wav'), os.path.join(tmp, 'sheet.txt')
            expr = '0.22*sin(2*PI*220*t)*(0.55+0.45*sin(2*PI*2*t))+0.1*sin(2*PI*331*t)+0.06*(random(0)-0.5)'
            subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', f'aevalsrc={expr}:s=48000:d=24',
                            '-ac', '2', '-c:a', 'pcm_s24le', song], check=True)
            with open(sheet, 'w', encoding='utf-8') as f:
                f.write(SHEET)
            run(['new', proj, '--song', song, '--lyrics', sheet, '--title', 'Selftest Song', '--style', 'journey', '--format', 'vertical'])
            for p in ('assets/song.wav', 'assets/drive.json', 'lyrics.txt', 'project.json', 'journey/index.html', 'journey/preset.json', 'assets.json'):
                assert os.path.exists(os.path.join(proj, p)), p
            assert open(os.path.join(proj, 'lyrics.txt'), encoding='utf-8').read() == SHEET, 'the sheet was not copied untouched'
            assert 'Selftest Song' in open(os.path.join(proj, 'journey/index.html'), encoding='utf-8').read()
            preset = json.load(open(os.path.join(proj, 'journey/preset.json')))
            assert preset['style'] == 'journey' and preset['format'] == 'vertical' and preset.get('world') == 'plain', preset
            # 0-credit Imagine stand-in: a seeded aurora/nebula, never an API call
            clip_dir = os.path.join(proj, 'assets', 'imagine')
            os.makedirs(clip_dir, exist_ok=True)
            clip = os.path.join(clip_dir, 'placeholder.mp4')
            subprocess.run([sys.executable, os.path.join(HERE, 'make_placeholder.py'), clip], check=True)
            assets = {
                'schema': 'arkhe.lyric_journey.assets/v1',
                'assets': [STYLE_ASSETS['journey']],
            }
            with open(os.path.join(proj, 'assets.json'), 'w', encoding='utf-8') as f:
                json.dump(assets, f, indent=1)
            return 'project made, sheet untouched, placeholder clip'
        step('new', make)

        T = truth()
        def align():
            reply = os.path.join(tmp, 'reply.json')
            with open(reply, 'w', encoding='utf-8') as f:
                json.dump(fake_reply(T), f)
            run(['align', proj, '--response', reply])
            t = json.load(open(os.path.join(proj, 'timing.json'), encoding='utf-8'))
            assert [w['text'] for w in t['words']] == [w for w, _, _ in T], 'timing words are not the sheet words'
            flagged = {n['text'] for n in t['needs_review']}
            assert flagged == {'own', 'café', 'lights'}, f'flagged {flagged}'
            by = {w['text']: w for w in t['words']}
            exact = 0
            for (w, s, e), got in zip(T, t['words']):
                if w in ('own', 'lights'):
                    continue
                assert abs(got['start'] - s) < 0.002, f'{w}: {got["start"]} against {s}'
                exact += 1
            own, its, time_ = by['own'], by['its'], by['time']
            assert its['end'] <= own['start'] < own['end'] <= time_['start'], 'the missing word is not in its gap'
            assert by['(oh-oh-oh)']['source'] == 'aligned' and abs(by['(oh-oh-oh)']['end'] - T[-1][2]) < 0.002
            assert t['source']['aligner'] == 'elevenlabs/forced-alignment' and t['source']['reply_sha256']
            return f'{len(t["words"])} words; {exact} on their known onsets; flagged: {", ".join(sorted(flagged))}'
        step('align (fake ElevenLabs reply)', align)

        def tcheck():
            out, _ = run(['timing-check', proj])
            assert 'PASS' in out
            run(['timing-check', proj, '--final'], expect=1)
            out, _ = run(['earcheck', proj])
            assert os.path.exists(os.path.join(proj, 'selftest-song-timing-check.mp4'))
            return out.strip().split(' · ')[-1] + '; --final refuses the open review'
        step('timing-check + earcheck', tcheck)

        def fix():
            ids = {w['text']: w['id'] for w in json.load(open(os.path.join(proj, 'timing.json'), encoding='utf-8'))['words']}
            k = [w for w, _, _ in T].index('lights')
            corr = [
                {'word_id': ids['own'], 'text': 'own', 'confirm': True, 'evidence': 'selftest: placed in its gap, accepted'},
                {'word_id': ids['café'], 'text': 'café', 'confirm': True, 'evidence': 'selftest: onset exact'},
                {'word_id': ids['lights'], 'text': 'lights', 'start': T[k][1], 'evidence': 'selftest: the known onset'},
            ]
            with open(os.path.join(proj, 'alignment', 'corrections.json'), 'w', encoding='utf-8') as f:
                json.dump(corr, f, ensure_ascii=False, indent=1)
            run(['fix', proj])
            run(['timing-check', proj, '--final'])
            t = json.load(open(os.path.join(proj, 'timing.json'), encoding='utf-8'))
            kinds = sorted(c['kind'] for c in t['manual_corrections'])
            assert kinds == ['confirmed', 'confirmed', 'moved'], kinds
            assert abs(t['words'][k]['start'] - T[k][1]) < 1e-6
            return 'two confirmed, one moved, all on record; --final passes'
        step('corrections + fix', fix)

        def check():
            out, _ = run(['check', proj, '--json'])
            r = json.loads(out[out.index('{'):])
            bad = [x for x in r['out'] if x['fails']]
            assert len(r['out']) == len(T) and not bad and not r['coverage'] and not r['pageErrors'], (bad, r['coverage'], r['pageErrors'])
            caps = sorted(x['cap'] for x in r['out'])
            run(['stills', proj, STILL_T])
            stills = os.listdir(os.path.join(proj, 'journey', 'stills'))
            assert 't7.16.png' in stills, stills
            return f'{len(r["out"])}/{len(T)} words legible at onset, min cap {caps[0]} px; asset still t7.16.png'
        step('check (journey / vertical) + asset still', check)

        STYLES = tuple(json.load(open(os.path.join(os.path.dirname(HERE), 'template', 'journey', 'styles.json')))['styles'])

        def stage_bed(style):
            # 0-credit placeholder footage, graded by each stage style in its own way
            return {'id': 'A0', 'path': 'assets/imagine/placeholder.mp4', 'kind': 'video', 't0': 5.0, 't1': 8.8,
                    'role': 'plate' if style == 'plate' else 'bed', 'fade': 0.3, 'source': 'procedural seeded aurora, 0 credits'}

        def stage_check(style, fmt):
            run(['restyle', proj, '--style', style, '--format', fmt])
            out, _ = run(['check', proj, '--json'])
            r = json.loads(out[out.index('{'):])
            bad = [x for x in r['words'] if x['fails']]
            assert r['pass'] and len(r['words']) == len(T) and not bad and not r['pageErrors'], (style, fmt, bad[:3], r['pageErrors'])
            return min(x['box']['h'] for x in r['words'])

        def styles():
            sheet_dir = os.path.join(proj, 'journey', 'stills', 'styles')
            os.makedirs(sheet_dir, exist_ok=True)
            notes = []
            for style in STYLES:
                if style == 'journey':
                    run(['restyle', proj, '--style', 'journey', '--format', 'vertical', '--world', 'plain'])
                    with open(os.path.join(proj, 'assets.json'), 'w', encoding='utf-8') as f:
                        json.dump({'schema': 'arkhe.lyric_journey.assets/v1', 'assets': [STYLE_ASSETS['journey']]}, f, indent=1)
                    still = os.path.join(proj, 'journey', 'stills', 't7.16.png')
                    if not os.path.exists(still):
                        run(['stills', proj, STILL_T])
                    notes.append('journey (already checked)')
                else:
                    with open(os.path.join(proj, 'assets.json'), 'w', encoding='utf-8') as f:
                        json.dump({'schema': 'arkhe.lyric_journey.assets/v2', 'assets': [stage_bed(style)]}, f, indent=1)
                    h = stage_check(style, 'vertical')
                    run(['stills', proj, STILL_T])
                    still = os.path.join(proj, 'stage', 'stills', 'still-7.16.png')
                    notes.append(f"{style} min word box {h:.0f} px")
                assert os.path.exists(still), still
                shutil.copy2(still, os.path.join(sheet_dir, f'{style}.png'))
            # every format, on one stage style and on journey
            for fmt in ('portrait', 'square', 'classic', 'widescreen'):
                stage_check('paper', fmt)
            run(['restyle', proj, '--style', 'journey', '--format', 'portrait', '--world', 'plain'])
            out, _ = run(['check', proj, '--json'])
            r = json.loads(out[out.index('{'):])
            assert not [x for x in r['out'] if x['fails']] and not r['pageErrors'], 'journey portrait'
            notes.append('paper in 4:5, 1:1, 3:4, 16:9 and journey in 4:5 pass')
            # reset default look before the demo render
            run(['restyle', proj, '--style', 'journey', '--format', 'vertical', '--world', 'plain'])
            with open(os.path.join(proj, 'assets.json'), 'w', encoding='utf-8') as f:
                json.dump({'schema': 'arkhe.lyric_journey.assets/v1', 'assets': [STYLE_ASSETS['journey']]}, f, indent=1)
            contact = os.path.join(proj, 'journey', 'stills', 'styles-contact.png')
            inputs, filt = [], []
            for i, style in enumerate(STYLES):
                inputs += ['-i', os.path.join(sheet_dir, f'{style}.png')]
                filt.append(
                    f"[{i}:v]scale=360:640:force_original_aspect_ratio=decrease,"
                    f"pad=360:640:(ow-iw)/2:(oh-ih)/2,drawtext=text='{style}':x=16:y=16:"
                    f"fontsize=28:fontcolor=white:borderw=2:bordercolor=black@0.7[s{i}]"
                )
            half = (len(STYLES) + 1) // 2
            filt.append(''.join(f'[s{i}]' for i in range(half)) + f'hstack={half}[r0]')
            rest = len(STYLES) - half
            filt.append(''.join(f'[s{i}]' for i in range(half, len(STYLES))) + (f'hstack={rest}' if rest > 1 else 'null') + f',pad={360 * half}:640[r1]')
            filt.append('[r0][r1]vstack=2[out]')
            subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', *inputs,
                            '-filter_complex', ';'.join(filt), '-map', '[out]', contact], check=True)
            assert os.path.exists(contact)
            return 'checked ' + '; '.join(notes) + f'; contact {contact}'
        step('check every style + contact sheet', styles)

        def render():
            run(['render', proj], env={'START': '7.2', 'FRAME_LIMIT': '60', 'FLAGS': '', 'LIGHT': '1'})
            master = os.path.join(proj, 'selftest-song-journey.mp4')
            light = os.path.join(proj, 'selftest-song-journey_light.mp4')
            if not os.path.exists(light):
                run(['light', proj, master])
            assert os.path.exists(master) and os.path.exists(light), (master, light)
            out, _ = run(['verify', proj, '--partial'], env={'START': '7.2'})
            v = json.load(open(os.path.join(proj, 'journey', 'evidence', 'verify.json')))
            assert v['result'] == 'PASS' and v['decode'] == 'clean'
            return f'2 s clip + light 720x1280; decode clean; audio lag {v["sync"]["lag_ms"]} ms, r {v["sync"]["r"]}'
        step('render + light + verify', render)
        ok = True
    except Exception as e:  # noqa: BLE001
        print(f'  FAIL  {e}', file=sys.stderr)
    finally:
        keep = not ok or os.environ.get('LJ_KEEP') == '1' or bool(os.environ.get('LJ_SELFTEST_DIR'))
        if keep:
            print(f'  kept: {tmp}')
        else:
            shutil.rmtree(tmp, ignore_errors=True)
    print('selftest: PASS' if ok else 'selftest: FAIL')
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
