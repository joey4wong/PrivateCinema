#!/usr/bin/env python3
"""Local OneDrive subtitle generation. See scripts/autosub.md for setup."""
import argparse, fcntl, json, os, re, shutil, subprocess, sys, tempfile, threading, time, uuid
import urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

HOME = os.path.abspath(os.path.expanduser(os.environ.get('AUTOSUB_HOME', '~/.local/share/privatecinema-autosub')))
RCLONE = os.environ.get('AUTOSUB_RCLONE', 'rclone')
FFMPEG = shutil.which('ffmpeg') or '/opt/homebrew/bin/ffmpeg'
REMOTE = os.environ.get('AUTOSUB_REMOTE', '').rstrip('/')
LEDGER = os.path.join(HOME, 'ledger.json')
LOGDIR = os.path.join(HOME, 'logs')
LOCK = os.path.join(HOME, '.lock')
API = 'https://cn-beijing.maas.qianwenaiapi.com'
VIDEO_RE = re.compile(r'\.(mp4|m4v|mkv|mov|webm|avi)$', re.I)
PART_SEC = 1200          # target part length (20 min)
OVERLAP = 15             # each part also gets 15 s of the next one, so no line is cut in half
UPLOAD_THREADS = 4       # uploads to Beijing are slow (~70 KB/s per stream), so run several

# Speech models, in order of preference. unit 'sec' = billed audio seconds.
ASR_MODELS = [
    {'id': 'qwen3-asr-flash-filetrans',          'unit': 'sec', 'free': 36000,   'style': 'qwen3',    'rate': 1},
    {'id': 'qwen-audio-3.1-asr-flash-filetrans', 'unit': 'tok', 'free': 1000000, 'style': 'audio31',  'rate': 30},
    {'id': 'fun-asr',                            'unit': 'sec', 'free': 36000,   'style': 'fun',      'rate': 1},
    {'id': 'fun-asr-flash-2026-06-15',           'unit': 'sec', 'free': 36000,   'style': 'funflash', 'full': True},
]
ASR_RESERVE = 1500


class QuotaExhausted(Exception):
    pass


def log(msg):
    line = datetime.now().strftime('%H:%M:%S ') + msg
    print(line, flush=True)
    os.makedirs(LOGDIR, exist_ok=True)
    with open(os.path.join(LOGDIR, datetime.now().strftime('%Y-%m-%d') + '.log'), 'a') as f:
        f.write(line + '\n')


# ---------------------------------------------------------------- key + ledger
def api_key():
    k = os.environ.get('QWEN_API_KEY')
    if not k:
        try:
            k = subprocess.run(['security', 'find-generic-password', '-a', 'autosub', '-s', 'qwen-autosub', '-w'],
                               capture_output=True, text=True).stdout.strip()
        except Exception:
            k = ''
    if not k:
        sys.exit('Set QWEN_API_KEY or configure the qwen-autosub Keychain item.')
    return k


_ledger_lock = threading.Lock()


def load_ledger():
    if os.path.exists(LEDGER):
        return json.load(open(LEDGER))
    return {'used': {}, 'exhausted': [], 'videos': {}}


def save_ledger(L):
    with _ledger_lock:
        tmp = LEDGER + '.tmp'
        json.dump(L, open(tmp, 'w'), ensure_ascii=False, indent=1)
        os.replace(tmp, LEDGER)


def add_use(L, model, amount):
    with _ledger_lock:
        L['used'][model] = L['used'].get(model, 0) + int(amount or 0)
    save_ledger(L)


def left(L, m):
    return m['free'] - L['used'].get(m['id'], 0)


def pick(L, models, need, reserve):
    for m in models:
        if m['id'] in L['exhausted']:
            continue
        if left(L, m) - reserve >= need:
            return m
    return None


# ---------------------------------------------------------------- HTTP
def http(url, data=None, headers=None, method=None, timeout=300, key=None):
    h = {'Authorization': 'Bearer ' + key} if key else {}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as f:
            body = f.read()
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as e:
        body = e.read()[:1000].decode('utf-8', 'replace')
        if e.code in (402, 403) or re.search(r'Quota|FreeTier|Arrearage|insufficient', body, re.I):
            raise QuotaExhausted('HTTP %s %s' % (e.code, body))
        raise RuntimeError('HTTP %s %s' % (e.code, body))


def is_quota_text(s):
    return bool(re.search(r'Quota|FreeTier|Arrearage|insufficient', s or '', re.I))


# ---------------------------------------------------------------- OneDrive
def rclone(*args, capture=True):
    r = subprocess.run([RCLONE] + list(args), capture_output=capture, text=True)
    if r.returncode != 0:
        raise RuntimeError('rclone %s failed: %s' % (args[0], (r.stderr or '')[-500:]))
    return r.stdout


def parse_time(s):
    m = re.match(r'(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?(Z|[+-]\d\d:\d\d)?', s or '')
    if not m:
        return 0
    tz = m.group(2) or 'Z'
    tz = '+00:00' if tz == 'Z' else tz
    return datetime.fromisoformat(m.group(1) + tz).timestamp()


def japanese_names():
    """Vixen AutoNamer lists every Japanese video in .cinema-meta.json."""
    try:
        d = json.loads(rclone('cat', REMOTE + '/.cinema-meta.json'))
        return set(os.path.basename(v.get('name', '')) for v in d.get('items', {}).values())
    except Exception:
        return set()


def list_videos(force=False, only=None):
    items = json.loads(rclone('lsjson', REMOTE, '-R', '--files-only', '--no-mimetype'))
    names = set(i['Path'] for i in items)
    out = []
    now = time.time()
    for i in items:
        p = i['Path']
        if not VIDEO_RE.search(p) or i.get('Size', 0) <= 0:
            continue
        if '/.' in '/' + p:  # hidden folders (.covers etc.)
            continue
        base = VIDEO_RE.sub('', p)
        has_srt = any(n.startswith(base + '.') and n.lower().endswith('.srt') for n in names)
        mod = parse_time(i.get('ModTime', ''))
        if now - mod < 30 * 60:   # still uploading / just renamed
            continue
        if only and only.lower() not in p.lower():
            continue
        if has_srt and not force:
            continue
        if not force and os.path.exists(os.path.join(TODO, stem_of(p) + '.ja.txt')):
            continue
        out.append({'path': p, 'size': i['Size']})
    out.sort(key=lambda x: x['path'])
    return out


# ---------------------------------------------------------------- audio
def ffmpeg(*args):
    r = subprocess.run([FFMPEG, '-hide_banner', '-loglevel', 'error', '-y'] + list(args), capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError('ffmpeg failed: ' + r.stderr[-500:])


def duration(path):
    r = subprocess.run([FFMPEG, '-hide_banner', '-i', path], capture_output=True, text=True)
    m = re.search(r'Duration: (\d+):(\d+):([\d.]+)', r.stderr)
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else 0


def cut_points(wav, total):
    """Cut near every PART_SEC at the longest silence found in [t-90s, t+30s]."""
    r = subprocess.run([FFMPEG, '-hide_banner', '-i', wav, '-af', 'silencedetect=noise=-30dB:d=0.4', '-f', 'null', '-'],
                       capture_output=True, text=True)
    sil = []
    start = None
    for line in r.stderr.splitlines():
        m = re.search(r'silence_start: ([\d.]+)', line)
        if m:
            start = float(m.group(1))
        m = re.search(r'silence_end: ([\d.]+)', line)
        if m and start is not None:
            sil.append((start, float(m.group(1))))
            start = None
    cuts = [0.0]
    t = PART_SEC
    while t < total - 120:
        best = None
        for a, b in sil:
            mid = (a + b) / 2
            if t - 90 <= mid <= t + 30 and (best is None or (b - a) > best[1]):
                best = (mid, b - a)
        cuts.append(best[0] if best else float(t))
        t = cuts[-1] + PART_SEC
    cuts.append(total)
    return cuts


# ---------------------------------------------------------------- speech recognition
def upload_part(path, model_id, key):
    pol = http('%s/api/v1/uploads?action=getPolicy&model=%s' % (API, model_id), key=key)['data']
    name = uuid.uuid4().hex[:12] + '.mp3'
    okey = '%s/%s' % (pol['upload_dir'], name)
    fields = {'OSSAccessKeyId': pol['oss_access_key_id'], 'Signature': pol['signature'], 'policy': pol['policy'],
              'x-oss-object-acl': pol['x_oss_object_acl'], 'x-oss-forbid-overwrite': pol['x_oss_forbid_overwrite'],
              'key': okey, 'success_action_status': '200'}
    b = '----' + uuid.uuid4().hex
    body = b''
    for k, v in fields.items():
        body += ('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (b, k, v)).encode()
    body += ('--%s\r\nContent-Disposition: form-data; name="file"; filename="%s"\r\nContent-Type: audio/mpeg\r\n\r\n' % (b, name)).encode()
    body += open(path, 'rb').read() + ('\r\n--%s--\r\n' % b).encode()
    req = urllib.request.Request(pol['upload_host'], data=body, headers={'Content-Type': 'multipart/form-data; boundary=' + b}, method='POST')
    with urllib.request.urlopen(req, timeout=1800) as f:
        if f.status != 200:
            raise RuntimeError('upload status %s' % f.status)
    return 'oss://' + okey


def used_of(model, task, sents):
    """Free-quota units this call used. fun-asr reports nothing, so estimate it from the speech found."""
    u = task.get('usage') or {}
    if model['style'] == 'audio31':
        return int(u.get('total_tokens') or 0)
    n = int(u.get('seconds') or u.get('duration') or 0)
    if not n and sents:
        n = int(sum(x['e'] - x['b'] for x in sents) / 1000)
    return n


def funflash(url, lang, key):
    """fun-asr-flash: one synchronous call that returns the whole part as one long sentence with word
    times. Split it into subtitle lines at sentence punctuation and at pauses over 1.5 s."""
    payload = {'model': 'fun-asr-flash-2026-06-15',
               'input': {'messages': [{'role': 'user', 'content': [{'type': 'input_audio', 'input_audio': {'data': url}}]}]},
               'parameters': {'format': 'mp3', 'sample_rate': '16000'}}
    if lang:
        payload['parameters']['language_hints'] = [lang]
    r = http(API + '/api/v1/services/aigc/multimodal-generation/generation', json.dumps(payload).encode(),
             {'Content-Type': 'application/json', 'X-DashScope-SSE': 'disable', 'X-DashScope-OssResourceResolve': 'enable'},
             timeout=900, key=key)
    words = ((r.get('output') or {}).get('sentence') or {}).get('words')
    if words is None:
        msg = json.dumps(r, ensure_ascii=False)[:500]
        if is_quota_text(msg):
            raise QuotaExhausted(msg)
        raise RuntimeError('fun-asr-flash: no words in response: ' + msg)
    sents, cur = [], []
    for w in words:
        if cur and w['begin_time'] - cur[-1]['end_time'] > 1500:
            sents.append(cur)
            cur = []
        cur.append(w)
        if (w.get('punctuation') or '') in ('。', '！', '？', '!', '?'):
            sents.append(cur)
            cur = []
    if cur:
        sents.append(cur)
    out = []
    for g in sents:
        txt = ''.join(w['text'] + (w.get('punctuation') or '') for w in g).strip()
        if txt:
            out.append({'b': g[0]['begin_time'], 'e': g[-1]['end_time'], 't': txt})
    return out, int((r.get('usage') or {}).get('duration') or 0)


def transcribe_part(path, model, lang, key):
    for attempt in range(3):
        try:
            url = upload_part(path, model['id'], key)
            break
        except QuotaExhausted:
            raise
        except Exception as e:
            log('  upload retry %d (%s)' % (attempt + 1, str(e)[:120]))
            time.sleep(10)
    else:
        raise RuntimeError('upload failed 3 times: ' + path)
    if model['style'] == 'funflash':
        return funflash(url, lang, key)
    if model['style'] == 'qwen3':
        params = {'channel_id': [0], 'enable_words': True}
        if lang:
            params['language'] = lang
        payload = {'model': model['id'], 'input': {'file_url': url}, 'parameters': params}
    elif model['style'] == 'audio31':
        params = {'language_hints': [lang]} if lang else {}
        payload = {'model': model['id'], 'input': {'file_urls': [url]}, 'parameters': params}
    else:
        params = {'special_word_filter': json.dumps({'system_reserved_filter': False})}
        if lang:
            params['language_hints'] = [lang]
        payload = {'model': model['id'], 'input': {'file_urls': [url]}, 'parameters': params}
    t = http(API + '/api/v1/services/audio/asr/transcription', json.dumps(payload).encode(),
             {'Content-Type': 'application/json', 'X-DashScope-Async': 'enable', 'X-DashScope-OssResourceResolve': 'enable'}, key=key)
    tid = t['output']['task_id']
    while True:
        time.sleep(10)
        s = http('%s/api/v1/tasks/%s' % (API, tid), key=key)
        st = s['output'].get('task_status')
        if st in ('SUCCEEDED', 'FAILED', 'CANCELED', 'UNKNOWN'):
            break
    out = s['output']
    if st != 'SUCCEEDED':
        msg = json.dumps(out, ensure_ascii=False)[:600]
        if is_quota_text(msg):
            raise QuotaExhausted(msg)
        raise RuntimeError('ASR %s: %s' % (st, msg))
    res = out.get('result') or (out.get('results') or [{}])[0]
    if res.get('subtask_status') == 'FAILED' or not res.get('transcription_url'):
        msg = json.dumps(res, ensure_ascii=False)[:600]
        if is_quota_text(msg):
            raise QuotaExhausted(msg)
        if 'SUCCESS_WITH_NO_VALID_FRAGMENT' in msg:   # no speech in this part
            return [], used_of(model, s, [])
        raise RuntimeError('ASR result: ' + msg)
    with urllib.request.urlopen(res['transcription_url'], timeout=120) as f:
        tr = json.loads(f.read())
    sents = []
    for ch in tr.get('transcripts', [])[:1]:
        for x in ch.get('sentences', []):
            if x.get('text', '').strip():
                sents.append({'b': x['begin_time'], 'e': x['end_time'], 't': x['text'].strip()})
    return sents, used_of(model, s, sents)


def recognise(parts, total_sec, lang, key, L):
    """parts: [(offset_sec, mp3_path, own_end_sec)]. Returns sentences with absolute ms times.
    A sentence belongs to the part in which it starts before own_end; the overlap tail of the
    previous part keeps sentences that cross the cut."""
    est = max(300, int(total_sec * 0.15))          # speech is usually ~10% of runtime
    while True:
        model = None
        for m in ASR_MODELS:
            if m['id'] in L['exhausted']:
                continue
            rate = m.get('rate', 1)
            need = total_sec if m.get('full') else est * rate
            if left(L, m) - ASR_RESERVE * rate >= need:
                model = m
                break
        if not model:
            raise QuotaExhausted('all speech models are out of free quota')
        log('  speech model %s (about %d %s free left)' % (model['id'], left(L, model), model['unit']))
        results = {}
        billed = [0]
        lock = threading.Lock()

        def job(item):
            off, p, own_end = item
            sents, sec = transcribe_part(p, model, lang, key)
            with lock:
                billed[0] += sec
            res = [{'b': s['b'] + int(off * 1000), 'e': s['e'] + int(off * 1000), 't': s['t']} for s in sents]
            # keep a line only if it starts inside this part's own span [off, own_end)
            results[off] = [s for s in res if s['b'] < own_end * 1000 and (off == 0 or s['b'] >= off * 1000)]
            log('  part @%dm: %d lines, %d %s billed' % (off // 60, len(sents), sec, model['unit']))
        try:
            with ThreadPoolExecutor(UPLOAD_THREADS) as ex:
                list(ex.map(job, parts))
        except QuotaExhausted as e:
            add_use(L, model['id'], billed[0])
            log('  %s is out of free quota (%s); switching model' % (model['id'], str(e)[:160]))
            L['exhausted'].append(model['id'])
            save_ledger(L)
            continue
        add_use(L, model['id'], billed[0])
        allS = []
        for off in sorted(results):
            for s in results[off]:
                # the next part may start mid-line (that line was already kept whole from the overlap)
                if allS and s['b'] < allS[-1]['e'] - 200:
                    continue
                allS.append(s)
        return allS, model['id'], billed[0]


# ---------------------------------------------------------------- SRT
def srt_time(ms):
    ms = max(0, int(ms))
    return '%02d:%02d:%02d,%03d' % (ms // 3600000, ms // 60000 % 60, ms // 1000 % 60, ms % 1000)


def write_srt(sents, texts, path):
    cues = []
    for j, s in enumerate(sents):
        t = (texts[j] or '').strip()
        if not t:
            continue
        b, e = s['b'], s['e']
        nxt = sents[j + 1]['b'] if j + 1 < len(sents) else e + 3000
        e = max(e, min(b + 1200, nxt - 50))      # short lines stay on screen ~1.2 s
        e = max(e, b + 300)
        e = min(e, b + 8000) if e - b > 8000 and s['e'] - b <= 8000 else e
        cues.append((b, e, t))
    with open(path, 'w', encoding='utf-8') as f:
        for n, (b, e, t) in enumerate(cues, 1):
            f.write('%d\n%s --> %s\n%s\n\n' % (n, srt_time(b), srt_time(e), t))
    return len(cues)


def japanese_ratio(sents):
    txt = ''.join(s['t'] for s in sents)
    if not txt:
        return 0.0
    jp = len(re.findall(r'[\u3040-\u30ff\u4e00-\u9fff]', txt))
    letters = len(re.findall(r'[A-Za-z\u3040-\u30ff\u4e00-\u9fff]', txt)) or 1
    return jp / letters



# ---------------------------------------------------------------- Aside translation hand-off
# Japanese videos: recognition only. The lines go to todo/<stem>.ja.txt as "N<TAB>Japanese".
# Aside writes todo/<stem>.en.txt as "N<TAB>English"; `./autosub.py --apply` builds the .srt
# from the saved timings, uploads it next to the video and moves both files to todo/done/.
TODO = os.path.join(HOME, 'todo')


def now_iso():
    return datetime.now(timezone.utc).isoformat()[:19]


def stem_of(path):
    return os.path.basename(VIDEO_RE.sub('', path))


def cache_path(path):
    return os.path.join(HOME, 'cache', re.sub(r'[/\\]', '_', path) + '.json')


def write_todo(path, sents):
    os.makedirs(TODO, exist_ok=True)
    with open(os.path.join(TODO, stem_of(path) + '.ja.txt'), 'w', encoding='utf-8') as f:
        f.write('# %s\n' % path)
        for n, x in enumerate(sents):
            f.write('%d\t%s\n' % (n, x['t'].replace('\t', ' ').replace('\n', ' ')))


def publish(path, sents, texts):
    work = tempfile.mkdtemp(prefix='autosub-srt-')
    try:
        srt = os.path.join(work, 'out.en.srt')
        n = write_srt(sents, texts, srt)
        dest = VIDEO_RE.sub('', path) + '.en.srt'
        rclone('copyto', srt, '%s/%s' % (REMOTE, dest))
        keep = os.path.join(HOME, 'subs', os.path.basename(dest))
        os.makedirs(os.path.dirname(keep), exist_ok=True)
        shutil.copy(srt, keep)
        log('  uploaded %s (%d cues)' % (dest, n))
        return n
    finally:
        shutil.rmtree(work, ignore_errors=True)


def apply_translations(L):
    done = 0
    for fn in sorted(os.listdir(TODO)) if os.path.isdir(TODO) else []:
        if not fn.endswith('.en.txt'):
            continue
        stem = fn[:-7]
        ja = os.path.join(TODO, stem + '.ja.txt')
        if not os.path.exists(ja):
            continue
        path = open(ja, encoding='utf-8').readline()[2:].strip()
        sents = json.load(open(cache_path(path)))['sents']
        en = {}
        for line in open(os.path.join(TODO, fn), encoding='utf-8'):
            m = re.match(r'^(\d+)\t(.*)$', line.rstrip('\n'))
            if not m or int(m.group(1)) in en:
                en.clear()
                break
            en[int(m.group(1))] = m.group(2).strip()
        if set(en) != set(range(len(sents))) or not all(en.values()):
            log('SKIP %s: expected exactly one nonempty translation per ID' % stem)
            continue
        texts = ['' if en[i] == '-' else en[i] for i in range(len(sents))]
        log('== apply %s' % stem)
        n = publish(path, sents, texts)
        v = L['videos'].setdefault(path, {})
        v.update({'done': now_iso(), 'cues': n, 'translator': 'aside', 'untranslated': 0, 'status': 'done'})
        save_ledger(L)
        os.makedirs(os.path.join(TODO, 'done'), exist_ok=True)
        for f in (ja, os.path.join(TODO, fn)):
            os.replace(f, os.path.join(TODO, 'done', os.path.basename(f)))
        done += 1
    log('applied %d translation(s)' % done)


# ---------------------------------------------------------------- one video
def process(v, key, L, lang=None):
    path = v['path']
    log('== %s (%.2f GB)' % (path, v['size'] / 1e9))
    work = tempfile.mkdtemp(prefix='autosub-')
    try:
        cache = cache_path(path)
        if os.path.exists(cache):
            c = json.load(open(cache))
            sents, asr_model, billed, total = c['sents'], c['model'], 0, c['total']
            log('  using saved recognition (%d lines), nothing billed' % len(sents))
        else:
            local = os.path.join(work, 'video' + os.path.splitext(path)[1])
            t0 = time.time()
            rclone('copyto', '%s/%s' % (REMOTE, path), local)
            log('  downloaded in %ds' % (time.time() - t0))
            wav = os.path.join(work, 'a.wav')
            ffmpeg('-i', local, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav)
            os.remove(local)
            total = duration(wav)
            cuts = cut_points(wav, total)
            parts = []
            for n in range(len(cuts) - 1):
                p = os.path.join(work, 'p%02d.mp3' % n)
                length = min(cuts[n + 1] + OVERLAP, total) - cuts[n]
                ffmpeg('-ss', '%.3f' % cuts[n], '-t', '%.3f' % length, '-i', wav, '-c:a', 'libmp3lame', '-b:a', '32k', p)
                parts.append((cuts[n], p, cuts[n + 1]))
            log('  audio %dm, %d parts (cuts at %s)' % (total // 60, len(parts), ', '.join('%dm%02ds' % (c // 60, c % 60) for c in cuts[1:-1])))
            sents, asr_model, billed = recognise(parts, total, lang, key, L)
            os.makedirs(os.path.dirname(cache), exist_ok=True)
            json.dump({'sents': sents, 'model': asr_model, 'total': total}, open(cache, 'w'), ensure_ascii=False)
        log('  recognised %d lines, %d s billed on %s' % (len(sents), billed, asr_model))
        if not sents:
            raise RuntimeError('no speech recognised')
        detected = lang or ('ja' if japanese_ratio(sents) > 0.3 else 'en')
        if detected == 'ja':
            write_todo(path, sents)
            L['videos'][path] = {'recognised': now_iso(), 'lang': 'ja', 'lines': len(sents), 'asr_model': asr_model,
                                 'asr_seconds': billed, 'minutes': int(total // 60), 'status': 'awaiting_translation'}
            save_ledger(L)
            log('  Japanese: %d lines saved to todo/ for Aside to translate' % len(sents))
            return True
        n = publish(path, sents, [s['t'] for s in sents])
        L['videos'][path] = {'done': now_iso(), 'lang': detected, 'cues': n, 'asr_model': asr_model, 'asr_seconds': billed,
                             'minutes': int(total // 60), 'status': 'done'}
        save_ledger(L)
        return True
    finally:
        shutil.rmtree(work, ignore_errors=True)


def status(L, pending):
    print('Estimated remaining speech quota (local ledger only; verify in Qwen console):')
    for m in ASR_MODELS:
        flag = ' [used up]' if m['id'] in L['exhausted'] else ''
        print('  speech  %-36s %8d / %d %s%s' % (m['id'], left(L, m), m['free'], m['unit'], flag))
    asr_left = sum(max(0, left(L, m)) / m.get('rate', 1) for m in ASR_MODELS if m['id'] not in L['exhausted'] and not m.get('full'))
    done = [v for v in L['videos'].values() if v.get('asr_seconds')]
    avg = (sum(v['asr_seconds'] for v in done) / len(done)) if done else 760
    print('Done so far: %d videos. Average speech billed per video: %d s -> roughly %d more videos fit.'
          % (len(L['videos']), avg, asr_left // max(avg, 1)))
    waiting = [f for f in os.listdir(TODO) if f.endswith('.ja.txt')] if os.path.isdir(TODO) else []
    print('Recognised, waiting for Aside to translate: %d' % len(waiting))
    for f in waiting:
        print('  ' + f[:-7])
    print('Videos without subtitles: %d' % len(pending))
    for v in pending[:30]:
        print('  ' + v['path'])
    if len(pending) > 30:
        print('  ... and %d more' % (len(pending) - 30))


def main():
    ap = argparse.ArgumentParser(description='English subtitles for a configured OneDrive folder')
    ap.add_argument('--status', action='store_true')
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--only')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--lang', choices=['ja', 'en'])
    ap.add_argument('--apply', action='store_true', help='upload translations Aside wrote in todo/')
    ap.add_argument('--verified-free-quota', action='store_true', help='confirm account-side billing protection before recognition')
    a = ap.parse_args()
    os.umask(0o077)
    if ':' not in REMOTE:
        ap.error('set AUTOSUB_REMOTE to your rclone remote and folder')
    if a.status:
        status(load_ledger(), list_videos(a.force, a.only))
        return
    if not a.apply and not a.verified_free_quota:
        ap.error('verify free quota and enable stop-on-exhaustion in Qwen, then pass --verified-free-quota')
    os.makedirs(HOME, mode=0o700, exist_ok=True)
    with open(LOCK, 'a') as lock_fd:
        try:
            fcntl.flock(lock_fd.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit('Another AutoSub process is running.')
        L = load_ledger()
        if a.apply:
            apply_translations(L)
            return
        pending = list_videos(a.force, a.only)
        key = api_key()
        todo = pending[:a.limit] if a.limit else pending
        log('AutoSub: %d video(s) to do' % len(todo))
        ok = fail = streak = 0
        jp = japanese_names()
        for v in todo:
            try:
                hint = a.lang or ('ja' if os.path.basename(v['path']) in jp else None)
                process(v, key, L, hint)
                ok += 1
                streak = 0
            except QuotaExhausted as e:
                log('STOP: free quota used up (%s). Check actual usage in the Qwen console.' % e)
                break
            except Exception as e:
                fail += 1
                streak += 1
                log('  FAILED: %s' % str(e)[:300])
                if streak >= 3:   # each failure costs a full video download, so stop instead of looping
                    log('STOP: 3 videos failed in a row; check quota/network before restarting.')
                    break
        log('AutoSub finished: %d done, %d failed' % (ok, fail))


if __name__ == '__main__':
    main()
