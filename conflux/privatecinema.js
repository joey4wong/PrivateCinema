// PrivateCinema for Conflux (https://docs.conflux.one)
// Reads one shared OneDrive folder (anonymous, read-only share link, entered in the package Settings) and shows it
// with landscape artwork: Name-fanart.jpg next to each video, written by Vixen AutoNamer.
// Titles, cast, label, date and description come from .conflux.json (AutoNamer), then .cinema-meta.json and the
// video's .nfo, then the file name (Label.YYYY.MM.DD.Title.ext). Play URLs come from the share listing, as on the
// website: the library's own download URL first, and a fresh listing of the share when the player asks again.
// Performer photos: ".person.<Name>.jpg" in the shared folder root becomes that performer's Cast avatar.
// .cast.json in the root lists performers to hide everywhere ({ "hide": [names] }).
// Subtitles: Name.srt / Name.<lang>.srt (also .vtt .ass .ssa) next to a video are offered through the "subtitle"
// extension (Conflux playback sources cannot carry subtitles; the player asks subtitle extensions separately).
// No account sign-in and no file changes: everything goes through the share link.

var API = "https://my.microsoftpersonalcontent.com/_api/v2.0";
var BADGER = "https://api-badgerp.svc.ms/v1.0/token";
var BADGER_APP = "5cbed6ac-a083-4e14-b191-b4ba07653de2";
var VERSION = "1.0.21";
var TOKEN_FILE = "https://joey4wong.github.io/PrivateCinema/conflux/token.json";
var VIDEO_RE = /\.(mp4|m4v|mkv|mov|webm|avi|wmv|ts|m2ts|mts|flv)$/i;
var FIELDS = "id,name,size,createdDateTime,lastModifiedDateTime,file,folder,parentReference,video,@content.downloadUrl";
var LIB_TTL = 1500;   // seconds. Artwork URLs from OneDrive last a few hours, file download URLs about one hour.
var URL_MAX_AGE = 2700000; // ms. A saved download URL older than this is not handed out (they last about one hour).
var REPLAY_MS = 600000;    // ms. The same title asked for again within this time: the player is recovering, so fetch afresh.
var PAGE = 40;
var SOURCE = "custom";
var SUB_RE = /\.(srt|vtt|ass|ssa)$/i;

// ---------- small helpers (JavaScriptCore has no btoa / TextEncoder) ----------
function fail(code, message, retryable) {
  var info = { code: code, message: message, retryable: !!retryable };
  if (typeof ExtensionError === "function") {
    try { return new ExtensionError(info); } catch (e) {}
    try { return ExtensionError(info); } catch (e2) {}
  }
  var err = new Error(message); err.code = code; err.retryable = !!retryable; return err;
}
function utf8(str) {
  var out = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { c = 0x10000 + ((c - 0xd800) << 10) + (str.charCodeAt(++i) - 0xdc00); }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
function base64url(bytes) {
  var abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_", s = "";
  for (var i = 0; i < bytes.length; i += 3) {
    var n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    s += abc[(n >> 18) & 63] + abc[(n >> 12) & 63];
    if (i + 1 < bytes.length) s += abc[(n >> 6) & 63];
    if (i + 2 < bytes.length) s += abc[n & 63];
  }
  return s;
}
function shareId(link) { return "u!" + base64url(utf8(String(link).trim())); }
function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
function bytesToText(b) {
  var out = "", i = 0;
  while (i < b.length) { // UTF-8 decode (JSON here is ASCII in practice)
    var c = b[i++];
    if (c < 0x80) out += String.fromCharCode(c);
    else if (c < 0xe0) out += String.fromCharCode(((c & 31) << 6) | (b[i++] & 63));
    else if (c < 0xf0) out += String.fromCharCode(((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63));
    else { var cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63); cp -= 0x10000; out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023)); }
  }
  return out;
}
function asJson(data) {
  if (data == null) return null;
  if (typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer) data = bytesToText(new Uint8Array(data));
  else if (typeof Uint8Array !== "undefined" && data instanceof Uint8Array) data = bytesToText(data);
  else if (data && data.type === "Buffer" && Array.isArray(data.data)) data = bytesToText(data.data);
  else if (Array.isArray(data) && data.length && typeof data[0] === "number") data = bytesToText(data);
  if (typeof data === "string") { try { return JSON.parse(data); } catch (e) { return null; } }
  return data;
}
function asText(data) { return data == null ? "" : typeof data === "string" ? data : JSON.stringify(data); }
function fold(s) {
  s = String(s || "").toLowerCase();
  if (s.normalize) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return s.replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, " ").trim();
}
function xmlText(s) {
  return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); }).replace(/&amp;/g, "&").trim();
}
function sizeText(bytes) {
  if (!(bytes > 0)) return "";
  return bytes >= 1073741824 ? (bytes / 1073741824).toFixed(1) + " GB" : Math.round(bytes / 1048576) + " MB";
}
function shareLink(ctx) {
  var link = ctx && ctx.settings && typeof ctx.settings.shareLink === "string" ? ctx.settings.shareLink.trim() : "";
  if (!link) throw fail("invalid_params", "Add the OneDrive share link in this package's Settings.");
  if (!/^https:\/\/(1drv\.ms|onedrive\.live\.com)\//i.test(link)) throw fail("invalid_params", "The share link should start with https://1drv.ms/ or https://onedrive.live.com/.");
  return link;
}
async function sget(ctx, key) { try { return await ctx.storage.get(key); } catch (e) { return null; } }
async function sset(ctx, key, value, ttl) { try { await ctx.storage.set(key, value, ttl ? { ttlSeconds: ttl } : undefined); } catch (e) {} }

// ---------- OneDrive share access ----------
async function badger(ctx, force) {
  if (!force) {
    var saved = await sget(ctx, "badger");
    if (saved && saved.token && saved.expires - Date.now() > 600000) return saved.token;
  }
  var fileNote = "";
  // 1) Published token file (refreshed by a GitHub Action): Conflux's ctx.http.post does not send bodies.
  try {
    var pub = await ctx.http.get(TOKEN_FILE + "?h=" + Math.floor(Date.now() / 3600000), { timeoutMs: 15000, headers: { Accept: "application/json" } });
    var pj = asJson(pub && pub.data), pexp = pj && Date.parse(pj.expiryTimeUtc);
    if (pj && pj.token && pexp - Date.now() > 600000) {
      await sset(ctx, "badger", { token: pj.token, expires: pexp }, Math.max(60, Math.floor((pexp - Date.now()) / 1000)));
      return pj.token;
    }
    var raw = pub && pub.data;
    fileNote = "token file: HTTP " + (pub && pub.status) + ", data " + (raw == null ? "none" : typeof raw === "string" ? "text " + raw.slice(0, 40) : Object.prototype.toString.call(raw)) + (pj && pj.expiryTimeUtc ? ", expires " + pj.expiryTimeUtc : "");
    console.log(fileNote);
  } catch (e) { fileNote = "token file: " + (e && e.message); console.log(fileNote); }
  // 2) Fallback: ask OneDrive directly. Conflux's ctx.http.post body encoding is not documented, so try the shapes OneDrive accepts in turn
  // (form string, JSON object, JSON string, options-style). The first one that returns a token wins and is remembered.
  var FORM = "application/x-www-form-urlencoded", JSONT = "application/json";
  var tries = [
    { name: "form", body: "appId=" + BADGER_APP, type: FORM },
    { name: "object", body: { appId: BADGER_APP }, type: JSONT },
    { name: "json-string", body: JSON.stringify({ appId: BADGER_APP }), type: JSONT },
    { name: "object-no-header", body: { appId: BADGER_APP } },
    { name: "options-body", body: null, opts: { body: JSON.stringify({ appId: BADGER_APP }), headers: { "Content-Type": JSONT } } },
  ];
  var preferred = await sget(ctx, "badgerShape");
  if (preferred) tries.sort(function (a, b) { return (b.name === preferred) - (a.name === preferred); });
  var body = null, notes = [];
  for (var i = 0; i < tries.length && !body; i++) {
    var t = tries[i], res = null;
    try {
      var opts = t.opts || { headers: t.type ? { "Content-Type": t.type, Accept: JSONT } : { Accept: JSONT }, timeoutMs: 15000 };
      res = t.opts ? await ctx.http.post(BADGER, t.opts) : await ctx.http.post(BADGER, t.body, opts);
    } catch (e) { notes.push(t.name + ": " + (e && e.message)); continue; }
    var data = asJson(res && res.data);
    if (data && data.token) { body = data; await sset(ctx, "badgerShape", t.name); break; }
    var msg = data && data.Message ? data.Message : asText(res && res.data).slice(0, 80);
    notes.push(t.name + ": HTTP " + (res && res.status) + (msg ? " " + msg : ""));
    console.log("token " + notes[notes.length - 1]);
  }
  if (!body) throw fail("unavailable", "v" + VERSION + ": OneDrive did not hand out an access token. " + fileNote + ". Direct request: " + notes.join("; "), true);
  var expires = Date.parse(body.expiryTimeUtc) || Date.now() + 1800000;
  await sset(ctx, "badger", { token: body.token, expires: expires }, Math.max(60, Math.floor((expires - Date.now()) / 1000)));
  return body.token;
}
// ---------- Microsoft sign-in (Ponflux) ----------
// The Ponflux TV app signs in with the owner's Microsoft account and passes ctx.auth.token(): the library folder is then
// read through Microsoft Graph and no share link is used. Conflux has no ctx.auth and keeps using the share link.
var GRAPH = "https://graph.microsoft.com/v1.0";
var LIBRARY = { drive: "7425753D42513F15", id: "7425753D42513F15!sffd6a19270b64e5a8f9dd0686ece6095" }; // the "Vixen" folder
var GQUERY = "?$top=500&$expand=thumbnails($select=c1920x1080,c480x300)"; // no $select: Graph then leaves out the download URL
function graphMode(ctx) { return !!(ctx && ctx.auth && typeof ctx.auth.token === "function"); }
async function gGet(ctx, url, retried) {
  var token = await ctx.auth.token(!!retried);
  var res = await ctx.http.get(url, { headers: { Authorization: "Bearer " + token, Accept: "application/json" }, timeoutMs: 20000 });
  if (res.status === 401 && !retried) return gGet(ctx, url, true);
  if (res.status === 404) return null;
  if (res.status === 401) throw fail("sign_in", "Microsoft sign-in expired. Sign in again in Settings.");
  if (res.status === 429) throw fail("rate_limited", "OneDrive is busy. Try again in a minute.", true);
  if (res.status < 200 || res.status >= 300) throw fail("unavailable", "OneDrive answered HTTP " + res.status + ".", true);
  var data = asJson(res.data);
  // Graph names the preauthenticated link @microsoft.graph.downloadUrl; the rest of the script reads @content.downloadUrl.
  ((data && data.value) || [data]).forEach(function (f) { if (f && f["@microsoft.graph.downloadUrl"]) f["@content.downloadUrl"] = f["@microsoft.graph.downloadUrl"]; });
  return data;
}
function libraryKey(ctx) { return graphMode(ctx) ? "lib:graph" : "lib:" + hash(shareLink(ctx)); }

async function odGet(ctx, url, retried) {
  if (graphMode(ctx)) return gGet(ctx, url);
  var token = await badger(ctx, !!retried);
  var res = await ctx.http.get(url, { headers: { Authorization: "Badger " + token, Prefer: "autoredeem", Accept: "application/json" }, timeoutMs: 20000 });
  if (res.status === 401 && !retried) return odGet(ctx, url, true);
  if (res.status === 404) return null;
  if (res.status === 429) throw fail("rate_limited", "OneDrive is rate limiting this share link. Try again in a few minutes.", true);
  if (res.status === 403) throw fail("invalid_params", "OneDrive refused the share link (HTTP 403). Check that the link still works.");
  if (res.status < 200 || res.status >= 300) throw fail("unavailable", "OneDrive answered HTTP " + res.status + ".", true);
  return asJson(res.data);
}
async function download(ctx, url, wantJson) {
  if (!url) return null;
  try {
    var res = await ctx.http.get(url, { timeoutMs: 15000 });
    if (res.status < 200 || res.status >= 300) return null;
    return wantJson ? asJson(res.data) : asText(res.data);
  } catch (e) { return null; }
}
function thumb(item, small) {
  var t = item && item.thumbnails && item.thumbnails[0];
  if (!t) return "";
  // Cards use a small copy (480 px wide); the detail page and Spotlight use the large one.
  var pick = small ? t.c480x300 || t.medium || t.c1920x1080 || t.large : t.c1920x1080 || t.large || t.medium;
  return (pick && pick.url) || "";
}

// ---------- library ----------
var QUALITY_RE = /(?:[ ._-](?:2160p|1080p|720p|480p|4k|uhd|hevc|x265|x264|h265|h264|web[- ]?dl|webrip|bluray|xxx))+$/i;
function parseName(name) {
  var stem = String(name).replace(/\.[^.]+$/, "");
  var m = stem.match(/^([A-Za-z0-9]+)\.(\d{4})\.(\d{2})\.(\d{2})\.(.+)$/);
  if (!m) return { title: stem.replace(QUALITY_RE, "").replace(/[._]+/g, " ").trim(), label: "", date: "" };
  return { label: m[1], date: m[2] + "-" + m[3] + "-" + m[4], title: m[5].replace(QUALITY_RE, "").replace(/\./g, " ").trim() };
}
function quality(video, name) {
  var h = video && video.height, w = video && video.width;
  if (h >= 2000 || w >= 3800) return "4K";
  if (h >= 1000 || w >= 1900) return "1080p";
  if (h >= 700 || w >= 1260) return "720p";
  if (h > 0) return h + "p";
  var m = String(name).match(/(2160p|4k|1080p|720p)/i);
  return m ? (/2160|4k/i.test(m[1]) ? "4K" : m[1]) : "";
}

async function listFolder(ctx, first) {
  var files = [], folders = [], data = first, guard = 0;
  while (data && guard++ < 20) {
    var value = data.value || [];
    for (var i = 0; i < value.length; i++) (value[i].folder ? folders : files).push(value[i]);
    data = data["@odata.nextLink"] ? await odGet(ctx, data["@odata.nextLink"]) : null;
  }
  return { files: files, folders: folders };
}
var QUERY = "?$top=500&$select=" + FIELDS + "&$expand=thumbnails(select=c1920x1080,c480x300)";

async function scan(ctx, link) {
  var g = graphMode(ctx), base = g ? GRAPH : API, query = g ? GQUERY : QUERY;
  var root = await odGet(ctx, g ? GRAPH + "/drives/" + encodeURIComponent(LIBRARY.drive) + "/items/" + encodeURIComponent(LIBRARY.id) + "/children" + GQUERY
    : API + "/shares/" + shareId(link) + "/driveitem/children" + QUERY);
  if (!root) throw fail("invalid_params", "OneDrive could not find the shared folder. Check the share link in Settings.");
  // The root and four levels of subfolders, as on the website (onedrive.mjs walk). Every file inside a subfolder is
  // tagged with the top-level subfolder it sits in (pcFolder {id, name}, any depth): Ponflux shows that subfolder as
  // its own Home folder. Folders whose names start with "." are not read.
  var all = [], level = [{ list: await listFolder(ctx, root), dir: null }], depth = 0;
  while (level.length) {
    var next = [];
    for (var i = 0; i < level.length; i++) {
      var here = level[i];
      for (var j = 0; j < here.list.files.length; j++) {
        var file = here.list.files[j];
        if (here.dir) file.pcFolder = here.dir;
        all.push(file);
      }
      if (depth >= 4) continue;
      for (var k = 0; k < here.list.folders.length; k++) {
        var f = here.list.folders[k];
        if (/^\./.test(f.name) || !f.parentReference || !f.parentReference.driveId) continue;
        var d = await odGet(ctx, base + "/drives/" + encodeURIComponent(f.parentReference.driveId) + "/items/" + encodeURIComponent(f.id) + "/children" + query);
        if (d) next.push({ list: await listFolder(ctx, d), dir: depth === 0 ? { id: f.id, name: f.name } : here.dir });
      }
    }
    level = next; depth++;
  }
  return all;
}

// "Name.zh.srt" -> tag "zh" -> { language: "zh", label: "Chinese" }. Untagged Name.srt -> "und".
function subLanguage(tag) {
  tag = String(tag || "").trim();
  if (!tag) return { language: "und", label: "Subtitles" };
  if (/^(cht|tc|big5|繁体|繁體|zh[-_](tw|hk|hant))$/i.test(tag)) return { language: "zh-Hant", label: "Chinese (Traditional)" };
  if (/^(zh|chs|chi|zho|sc|cn|gb|zh[-_].*|简体|簡體|中文|中字|双语|雙語)$/i.test(tag)) return { language: "zh", label: "Chinese" };
  if (/^(en|eng|english)$/i.test(tag)) return { language: "en", label: "English" };
  if (/^(ja|jp|jpn|japanese|日本語|日语)$/i.test(tag)) return { language: "ja", label: "Japanese" };
  if (/^(ko|kor|korean)$/i.test(tag)) return { language: "ko", label: "Korean" };
  return { language: "und", label: tag };
}
function subsFor(list, stem, driveId) {
  var out = [];
  for (var i = 0; i < (list || []).length; i++) {
    var f = list[i], base = f.name.replace(SUB_RE, ""), low = base.toLowerCase(), tag;
    if (low === stem) tag = ""; else if (low.indexOf(stem + ".") === 0) tag = base.slice(stem.length + 1); else continue;
    var l = subLanguage(tag);
    out.push({ id: f.id, driveId: (f.parentReference && f.parentReference.driveId) || driveId, name: f.name, language: l.language, label: l.label, url: f["@content.downloadUrl"] || "" });
  }
  var rank = function (x) { return x.language.indexOf("zh") === 0 ? 0 : x.language === "und" ? 1 : x.language === "en" ? 2 : 3; };
  return out.sort(function (a, b) { return rank(a) - rank(b); });
}

// The website's isReadyVideo (onedrive.mjs): OneDrive may list a zero-byte placeholder or a half-uploaded file during
// an upload. Show a video once it is nonzero and committed (it has a content hash) and unchanged for 10 minutes. A
// rename (Vixen AutoNamer) also bumps lastModifiedDateTime, so a file created more than 30 minutes ago is an old upload
// and stays listed. Graph (Ponflux) always reports the hashes; if a share listing reports none at all, only the times
// are checked, so Conflux never loses the whole library over a missing field.
function isReadyVideo(v, now) {
  if (!v || !VIDEO_RE.test(v.name) || !(v.size > 0)) return false;
  var h = v.file && v.file.hashes;
  if (h && !(h.quickXorHash || h.sha256Hash || h.sha1Hash)) return false;
  var changed = Date.parse(v.lastModifiedDateTime || v.createdDateTime || ""), created = Date.parse(v.createdDateTime || "");
  if (!isFinite(changed) && !isFinite(created)) return true; // no times in the listing: nothing to wait for
  return (isFinite(changed) && now - changed >= 600000) || (isFinite(created) && now - created >= 1800000);
}

async function buildLibrary(ctx, link) {
  var files = await scan(ctx, link);
  var byKey = {}, catalogUrl = "", metaUrl = "", castUrl = "", avatars = {}, subFiles = {};
  for (var i = 0; i < files.length; i++) {
    var f = files[i], dir = (f.parentReference && f.parentReference.id) || "";
    byKey[dir + "/" + f.name.toLowerCase()] = f;
    if (SUB_RE.test(f.name)) (subFiles[dir] = subFiles[dir] || []).push(f);
    // Original file, not a thumbnail: OneDrive's c480x300 thumbnail would crop a square face to landscape.
    var pm = f.name.match(/^\.person\.(.+)\.(jpe?g|png|webp)$/i);
    if (pm && f["@content.downloadUrl"]) avatars[fold(pm[1])] = f["@content.downloadUrl"];
    if (f.name === ".conflux.json") catalogUrl = f["@content.downloadUrl"];
    if (f.name === ".cinema-meta.json") metaUrl = f["@content.downloadUrl"];
    if (f.name === ".cast.json") castUrl = f["@content.downloadUrl"];
  }
  var catalog = (await download(ctx, catalogUrl, true)) || {};
  var meta = (await download(ctx, metaUrl, true)) || {};
  var castCfg = (await download(ctx, castUrl, true)) || {}, hidden = {};
  (castCfg.hide || []).forEach(function (n) { hidden[fold(n)] = 1; });
  var cat = catalog.items || {}, side = meta.items || {};
  // Entries are keyed by item id; a re-uploaded file (new id) falls back to an entry with the same filename stem.
  function byStem(map, st) {
    for (var k in map) { var e = map[k]; if (e && e.name && String(e.name).replace(/\.[^.]+$/, "").toLowerCase() === st) return e; }
    return null;
  }
  var items = [], now = Date.now();
  for (var j = 0; j < files.length; j++) {
    var v = files[j];
    if (!isReadyVideo(v, now)) continue;
    var folder = (v.parentReference && v.parentReference.id) || "", stem = v.name.replace(/\.[^.]+$/, "").toLowerCase();
    var fan = byKey[folder + "/" + stem + "-fanart.jpg"] || byKey[folder + "/" + stem + "-fanart.jpeg"];
    var nfo = byKey[folder + "/" + stem + ".nfo"];
    var c = cat[v.id] || byStem(cat, stem) || {}, s = side[v.id] || byStem(side, stem) || {}, p = parseName(v.name);
    var performers = (c.performers && c.performers.length ? c.performers : s.performers) || [];
    items.push({
      id: v.id,
      driveId: (v.parentReference && v.parentReference.driveId) || "",
      name: v.name,
      title: c.title || s.title || p.title,
      label: c.label || s.label || p.label,
      date: c.date || s.date || p.date,
      performers: performers.filter(function (x) { return x && !/\d{3,}/.test(x) && !hidden[fold(x)]; }),
      plot: c.plot || "",
      code: c.code || s.code || "",
      censored: c.code ? !!c.censored : s.code ? !!s.censored : null,
      added: v.createdDateTime || "",
      size: v.size,
      seconds: v.video && v.video.duration > 0 ? Math.round(v.video.duration / 1000) : 0,
      quality: quality(v.video, v.name),
      codec: (v.video && v.video.fourCC) || "",
      jacket: !!s.jacket, // DVD jacket (front + back) as the card art, from .cinema-meta.json
      backdrop: thumb(fan) || thumb(v),
      card: thumb(fan, true) || thumb(v, true),
      nfo: (nfo && nfo["@content.downloadUrl"]) || "",
      url: v["@content.downloadUrl"] || "",
      full: !!(c.title || s.title),
      subs: subsFor(subFiles[folder], stem, (v.parentReference && v.parentReference.driveId) || ""),
      folder: v.pcFolder ? { id: v.pcFolder.id, name: v.pcFolder.name } : null, // top-level subfolder of the library
    });
  }
  return { at: Date.now(), v: VERSION, items: items, avatars: avatars, hidden: hidden };
}

async function libraryData(ctx) {
  var link = graphMode(ctx) ? "" : shareLink(ctx), key = libraryKey(ctx);
  var saved = await sget(ctx, key);
  if (saved && saved.v === VERSION && saved.items && saved.avatars && saved.hidden && Date.now() - saved.at < LIB_TTL * 1000) return saved;
  var lib = await buildLibrary(ctx, link);
  await sset(ctx, key, lib, LIB_TTL);
  return lib;
}
async function library(ctx) { return (await libraryData(ctx)).items; }

// ---------- download URLs ----------
// Since Dec 2026 OneDrive answers HTTP 401 (BadContextToken) when the anonymous share token asks for
// /drives/{drive}/items/{id}; only /shares/... requests work. So download URLs come from share listings, as on the website.
async function shareFiles(ctx) {
  var url = API + "/shares/" + shareId(shareLink(ctx)) + "/driveitem/children?$top=500&$select=id,name,size,video,@content.downloadUrl";
  var out = {}, guard = 0;
  while (url && guard++ < 20) {
    var data = await odGet(ctx, url);
    if (!data) break;
    (data.value || []).forEach(function (f) { out[f.id] = f; });
    url = data["@odata.nextLink"] || null;
  }
  return out;
}
// A fresh download URL for a file id: list the share root, else rebuild the library (files in subfolders).
async function freshFile(ctx, id) {
  if (graphMode(ctx)) { // signed in: Graph hands out the download URL of any one file
    var gi = await gGet(ctx, GRAPH + "/drives/" + encodeURIComponent(LIBRARY.drive) + "/items/" + encodeURIComponent(id));
    return gi && gi["@content.downloadUrl"] ? { name: gi.name, size: gi.size, video: gi.video, url: gi["@content.downloadUrl"] } : null;
  }
  var f = (await shareFiles(ctx))[id];
  if (f && f["@content.downloadUrl"]) return { name: f.name, size: f.size, video: f.video, url: f["@content.downloadUrl"] };
  var link = shareLink(ctx), lib = await buildLibrary(ctx, link);
  await sset(ctx, libraryKey(ctx), lib, LIB_TTL);
  for (var i = 0; i < lib.items.length; i++) {
    var it = lib.items[i];
    if (it.id === id && it.url) return { name: it.name, size: it.size, url: it.url };
    for (var k = 0; k < (it.subs || []).length; k++) if (it.subs[k].id === id && it.subs[k].url) return { name: it.subs[k].name, url: it.subs[k].url };
  }
  return null;
}
// First ask for a title: the library's URL (instant). Asked again soon after (the player's recovery after an error
// or an expired link): a fresh listing.
async function playFile(ctx, key, id, saved, savedAt) {
  var last = await sget(ctx, "served:" + key);
  var again = last && Date.now() - last < REPLAY_MS;
  await sset(ctx, "served:" + key, Date.now(), Math.ceil(REPLAY_MS / 1000));
  if (!again && saved && saved.url && Date.now() - savedAt < URL_MAX_AGE) return saved;
  return await freshFile(ctx, id);
}
async function findItem(ctx, ref) {
  if (!ref || ref.source !== SOURCE || !ref.id) return null;
  var items = await library(ctx);
  for (var i = 0; i < items.length; i++) if (items[i].id === ref.id) return items[i];
  return null;
}

// ---------- subtitles ----------
// The player gives title, fileName, fileSize, duration and (for this package's items) ref. Match by ref, then by
// exact file size, then by file name stem, then by title.
async function subtitleItem(ctx, input) {
  input = input || {};
  var items = await library(ctx), i;
  if (input.ref && input.ref.source === SOURCE && input.ref.id) for (i = 0; i < items.length; i++) if (items[i].id === input.ref.id) return items[i];
  var size = Number(input.fileSize);
  if (size > 0) { var bySize = items.filter(function (x) { return x.size === size; }); if (bySize.length === 1) return bySize[0]; }
  var fn = String(input.fileName || "").replace(/^.*[\/\\]/, "").replace(/\?.*$/, "");
  try { fn = decodeURIComponent(fn); } catch (e) {}
  var stem = fn.replace(/\.[^.]+$/, "").toLowerCase();
  if (stem) for (i = 0; i < items.length; i++) if (items[i].name.replace(/\.[^.]+$/, "").toLowerCase() === stem) return items[i];
  var t = fold(input.title || "");
  if (t) { var byTitle = items.filter(function (x) { return fold(x.title) === t || fold(x.name.replace(/\.[^.]+$/, "")) === t; }); if (byTitle.length === 1) return byTitle[0]; }
  return null;
}
// Untagged Name.srt: guess the language from its text so the player's Preferred Subtitle Language can pick it.
// Kana -> ja, Hangul -> ko, Han -> zh, mostly Latin -> en. Undecodable bytes (GBK read as UTF-8) -> zh.
function guessLanguage(text) {
  text = String(text || "").replace(/\d+:\d+:\d+[,.]\d+|-->|<[^>]*>|\{[^}]*\}/g, "");
  var kana = (text.match(/[\u3040-\u30ff]/g) || []).length, hangul = (text.match(/[\uac00-\ud7af]/g) || []).length;
  var han = (text.match(/[\u4e00-\u9fff]/g) || []).length, latin = (text.match(/[A-Za-z]/g) || []).length, bad = (text.match(/\ufffd/g) || []).length;
  if (kana > 20 && kana * 3 > han) return { language: "ja", label: "Japanese" };
  if (hangul > 20) return { language: "ko", label: "Korean" };
  if (han > 20 || bad > 50) return { language: "zh", label: "Chinese" };
  if (latin > 200) return { language: "en", label: "English" };
  return null;
}
async function tagUnknown(ctx, it) {
  var subs = (it && it.subs) || [];
  for (var i = 0; i < subs.length; i++) {
    var x = subs[i];
    if (x.language !== "und" || x.guessed || !x.url) continue;
    var key = "sublang:" + x.id, g = await sget(ctx, key);
    if (!g) { g = guessLanguage((await download(ctx, x.url, false) || "").slice(0, 20000)) || { language: "und", label: x.label }; await sset(ctx, key, g, 30 * 86400); }
    x.language = g.language; if (x.label === "Subtitles") x.label = g.label; x.guessed = true;
  }
  return it;
}
function subtitleHits(it) {
  return (it && it.subs || []).map(function (x) { return { id: x.driveId + "|" + x.id, title: x.label + " (OneDrive)", language: x.language }; });
}

// ---------- presentation ----------
function images(ctx, it, large) {
  var pic = large ? it.backdrop : it.card || it.backdrop;
  var img = { backdrop: pic || undefined, cover: pic || undefined };
  return img;
}
function listItem(ctx, it, large) {
  return {
    ref: { source: SOURCE, id: it.id, mediaType: "movie" },
    title: it.title,
    subtitle: it.performers.slice(0, 3).join(", ") || it.label || undefined,
    overview: it.plot || undefined,
    releaseDate: it.date || undefined,
    images: images(ctx, it, large),
    // Extra card info for the Ponflux TV app (same fields as the website's card meta line). Conflux ignores it.
    ponflux: {
      code: it.code || undefined,
      performers: it.performers.slice(0, 2),
      cast: it.performers.length > 2 ? it.performers : undefined, // full list (Ponflux performer folders)
      jacket: it.jacket || undefined,
      label: it.label || undefined,
      censored: it.code && typeof it.censored === "boolean" ? it.censored : undefined,
      date: it.date || undefined,
      size: it.size || undefined,
      seconds: it.seconds || undefined,
      format: ((it.name.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || "").toUpperCase() || undefined,
      folder: it.folder || undefined, // { id, name }: the top-level OneDrive subfolder it sits in (Ponflux Home folders)
    },
  };
}
function daySeed() { var d = new Date(); return d.getUTCFullYear() + "-" + d.getUTCMonth() + "-" + d.getUTCDate(); }
function newSeed() { return String(Math.random()).slice(2, 10); }
// Modes: added, release, duration, title, size, random. Append "-asc" for the opposite direction (oldest/shortest
// first); "size-asc" is kept for older settings. Items without a date or duration always go last.
function sortItems(items, mode, seed) {
  var a = items.slice(), m = String(mode || "added"), asc = /-asc$/.test(m);
  if (asc) m = m.slice(0, -4);
  var dir = asc ? 1 : -1;
  function by(val) {
    return function (x, y) {
      var vx = val(x), vy = val(y);
      if (!vx !== !vy) return vx ? -1 : 1;
      return (vx < vy ? -1 : vx > vy ? 1 : 0) * dir || x.title.localeCompare(y.title);
    };
  }
  if (m === "random") { seed = seed || daySeed(); a.sort(function (x, y) { return hash(seed + x.id).localeCompare(hash(seed + y.id)); }); }
  else if (m === "title") a.sort(function (x, y) { return x.title.localeCompare(y.title) * (asc || mode === "title" ? 1 : -1); });
  else if (m === "release") a.sort(by(function (x) { return x.date || ""; }));
  else if (m === "duration") a.sort(by(function (x) { return x.seconds || 0; }));
  else if (m === "size") a.sort(by(function (x) { return x.size || 0; }));
  else a.sort(by(function (x) { return x.added || ""; }));
  return a;
}
function filterItems(items, filter) {
  if (!filter) return items;
  if (filter.indexOf("label:") === 0) { var l = fold(filter.slice(6)); return items.filter(function (it) { return fold(it.label) === l; }); }
  if (filter.indexOf("cast:") === 0) { var c = fold(filter.slice(5)); return items.filter(function (it) { return it.performers.some(function (p) { return fold(p) === c; }); }); }
  if (filter === "jav") return items.filter(function (it) { return !!it.code; });
  if (filter === "western") return items.filter(function (it) { return !it.code; });
  if (filter === "4k") return items.filter(function (it) { return it.quality === "4K"; });
  return items;
}
function paramFilter(params) {
  var label = params && typeof params.label === "string" ? params.label.trim() : "";
  return label ? "label:" + label : "";
}
// Page tokens: widgets/search use { type: "cursor", cursor: "N|seed" }; lists use { page: N, seed }.
function pageSeed(page) {
  if (page && typeof page === "object") {
    if (typeof page.seed === "string") return page.seed;
    if (typeof page.cursor === "string" && page.cursor.indexOf("|") > 0) return page.cursor.split("|")[1];
  }
  return "";
}
function pageNumber(page) {
  if (page && typeof page === "object" && typeof page.cursor === "string") return parseInt(page.cursor, 10) || 1;
  if (page && typeof page === "object" && typeof page.page === "number") return page.page;
  if (typeof page === "number") return page;
  return 1;
}
function slice(items, page, size) {
  var n = pageNumber(page), start = (n - 1) * size, part = items.slice(start, start + size);
  return { part: part, more: start + size < items.length, n: n };
}

var SORT_PARAM = {
  name: "sort", title: "Order", type: "select", default: "added",
  options: [
    { title: "Recently added", value: "added" },
    { title: "Release date", value: "release" },
    { title: "Longest first", value: "duration" },
    { title: "Shuffle", value: "random" },
    { title: "Title", value: "title" },
    { title: "Size (largest first)", value: "size" },
    { title: "Size (smallest first)", value: "size-asc" },
  ],
};
var LABEL_PARAM = { name: "label", title: "Only this label (optional, e.g. Blacked)", type: "text" };
var ALL_REF = { source: SOURCE, id: "list:all" };
var SAMPLE = {
  items: [
    { ref: { source: SOURCE, id: "sample-1", mediaType: "movie" }, title: "Sample Scene", subtitle: "Performer", releaseDate: "2024-01-01" },
    { ref: { source: SOURCE, id: "sample-2", mediaType: "movie" }, title: "Another Scene", subtitle: "Performer", releaseDate: "2023-06-15" },
    { ref: { source: SOURCE, id: "sample-3", mediaType: "movie" }, title: "Third Scene", subtitle: "Performer", releaseDate: "2022-03-09" },
  ],
};

async function widgetLoad(ctx, input, fallbackSort, large) {
  var params = (input && input.params) || {};
  var seed = pageSeed(input && input.page) || newSeed();
  var items = sortItems(filterItems(await library(ctx), paramFilter(params)), params.sort || fallbackSort, seed);
  var s = slice(items, input && input.page, input && input.page ? PAGE : 30);
  var out = { items: s.part.map(function (it) { return listItem(ctx, it, large); }) };
  if (s.more) out.next = { type: "cursor", cursor: (s.n + 1) + "|" + seed };
  return out;
}

definePackage({
  id: "io.github.joey4wong.privatecinema",
  title: "PrivateCinema",
  description: "Your shared OneDrive video folder with landscape artwork from Vixen AutoNamer.",
  author: "joey4wong",
  icon: "film.stack",
  version: "1.0.21", // keep in step with VERSION at the top
  engine: 1,
  permissions: { network: ["https://joey4wong.github.io", "https://api-badgerp.svc.ms", "https://my.microsoftpersonalcontent.com", "https://graph.microsoft.com"] },
  settings: [
    { name: "shareLink", title: "OneDrive share link", description: "View-only link to the library folder (https://1drv.ms/...).", type: "text", required: true },
  ],
  extensions: [
    {
      type: "widget", id: "rail", title: "PrivateCinema", template: "backdrop-rail", families: ["extraLarge"],
      headerIntent: "list", ref: ALL_REF,
      params: [SORT_PARAM, LABEL_PARAM],
      cache: { ttlSeconds: 0 },
      placeholderData: SAMPLE,
      resolveTitle: async function (ctx, input) {
        var p = (input && input.params) || {};
        var label = typeof p.label === "string" ? p.label.trim() : "";
        var sortName = { added: "Recently Added", release: "Newest Releases", random: "Shuffle", title: "A to Z", size: "Largest Files", "size-asc": "Smallest Files", duration: "Longest" }[p.sort || "added"] || "PrivateCinema";
        return label ? label : sortName;
      },
      load: function (ctx, input) { return widgetLoad(ctx, input, "added"); },
    },
    {
      type: "widget", id: "hero", title: "PrivateCinema Spotlight", template: "backdrop-hero", families: ["medium", "large"],
      headerIntent: "list", ref: ALL_REF,
      params: [Object.assign({}, SORT_PARAM, { default: "random" }), LABEL_PARAM],
      cache: { ttlSeconds: 0 },
      placeholderData: SAMPLE,
      load: function (ctx, input) { return widgetLoad(ctx, input, "random", true); },
    },
    {
      type: "list", id: "all", title: "PrivateCinema Library", style: "backdrop-grid",
      accepts: { sources: [SOURCE] },
      search: { id: "main" },
      cache: { ttlSeconds: 0 },
      load: async function (ctx, input) {
        var params = (input && input.params) || {};
        var ref = input && input.ref && input.ref.id ? String(input.ref.id) : "";
        var filter;
        if (input && input.tab) filter = input.tab === "all" ? "" : input.tab;
        else if (ref.indexOf("list:cast:") === 0 || ref.indexOf("list:label:") === 0) filter = ref.slice(5);
        else filter = paramFilter(params);
        var seed = pageSeed(input && input.page) || newSeed();
        var items = sortItems(filterItems(await library(ctx), filter), params.sort || "added", seed);
        var s = slice(items, input && input.page, PAGE);
        var out = { items: s.part.map(function (it) { return listItem(ctx, it); }) };
        if (s.more) out.next = { page: s.n + 1, seed: seed };
        return out;
      },
    },
    {
      type: "search", id: "main", title: "PrivateCinema",
      cache: { ttlSeconds: 900 },
      search: async function (ctx, input) {
        var q = fold(input && input.query);
        if (!q) return { items: [] };
        var words = q.split(" ");
        var hits = (await library(ctx)).map(function (it) {
          var hay = fold([it.title, it.label, it.code, it.performers.join(" "), it.name].join(" "));
          if (!words.every(function (w) { return hay.indexOf(w) !== -1; })) return null;
          var score = fold(it.title) === q ? 0 : it.performers.some(function (p) { return fold(p) === q; }) || fold(it.label) === q ? 1 : 2;
          return { it: it, score: score };
        }).filter(Boolean);
        hits.sort(function (a, b) { return a.score - b.score || (b.it.date || "").localeCompare(a.it.date || ""); });
        var s = slice(hits, input && input.page, PAGE);
        var out = { items: s.part.map(function (h) { return listItem(ctx, h.it); }) };
        if (s.more) out.next = { type: "page", page: s.n + 1 };
        return out;
      },
    },
    {
      type: "detail", id: "main", title: "PrivateCinema",
      accepts: { sources: [SOURCE], mediaTypes: ["movie"] },
      cache: { ttlSeconds: 0 },
      load: async function (ctx, input) {
        var it = await findItem(ctx, input && input.ref);
        if (!it) return null;
        var plot = it.plot, performers = it.performers.slice(), title = it.title, label = it.label, date = it.date;
        if ((!plot || !performers.length) && it.nfo) {
          var xml = await download(ctx, it.nfo, false);
          if (xml) {
            var tag = function (n) { var m = xml.match(new RegExp("<" + n + ">([\\s\\S]*?)</" + n + ">")); return m ? xmlText(m[1]) : ""; };
            // AutoNamer puts "CODE · Censored" at the top of Japanese plots; the detail line already shows it.
            plot = plot || tag("plot").replace(/^[^\n]*·\s*(Un)?[Cc]ensored\s*/, "").trim();
            if (!it.full) { title = tag("title") || title; label = tag("studio") || label; date = tag("premiered") || date; }
            if (!performers.length) {
              var re = /<actor>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/actor>/g, m;
              while ((m = re.exec(xml))) { var n = xmlText(m[1]); if (n && !/\d{3,}/.test(n)) performers.push(n); }
            }
          }
        }
        var facts = [it.code, it.censored === true ? "Censored" : it.censored === false ? "Uncensored" : "", it.quality, sizeText(it.size)].filter(Boolean);
        var libData = await libraryData(ctx), lib = libData.items, avatars = libData.avatars || {}, hidden = libData.hidden || {}, related = [], seen = {};
        performers = performers.filter(function (p) { return !hidden[fold(p)]; });
        seen[it.id] = 1;
        var castKeys = performers.map(fold);
        var byCast = lib.filter(function (x) { return !seen[x.id] && x.performers.some(function (p) { return castKeys.indexOf(fold(p)) !== -1; }); });
        // Related = other videos with the same performers only (no same-label filler); none -> empty row.
        sortItems(byCast, "release").forEach(function (x) { if (!seen[x.id] && related.length < 12) { seen[x.id] = 1; related.push(listItem(ctx, x)); } });
        var img = images(ctx, it, true);
        return {
          ref: { source: SOURCE, id: it.id, mediaType: "movie" },
          title: title,
          subtitle: performers.slice(0, 3).join(", ") || label || undefined,
          description: facts.join(" · ") || undefined,
          overview: plot || undefined,
          releaseDate: date || undefined,
          images: img,
          people: performers.map(function (p) { return { id: "cast:" + p, title: p, avatar: avatars[fold(p)] || undefined, role: "Performer" }; }),
          related: related,
          runtimeSeconds: it.seconds || undefined,
        };
      },
    },
    {
      type: "subtitle", id: "subs", title: "PrivateCinema subtitles (OneDrive)",
      cache: { ttlSeconds: 300 },
      match: async function (ctx, input) { return subtitleHits(await tagUnknown(ctx, await subtitleItem(ctx, input))); },
      search: async function (ctx, input) {
        var words = fold(input && input.query || "").split(/\s+/).filter(Boolean), out = [];
        if (!words.length) return [];
        (await library(ctx)).forEach(function (it) {
          if (!it.subs || !it.subs.length) return;
          var hay = fold([it.title, it.name, it.label, it.code].concat(it.performers).join(" "));
          if (words.every(function (w) { return hay.indexOf(w) !== -1; })) out = out.concat(subtitleHits(it));
        });
        return out.slice(0, 40);
      },
      // The hit is saved by the player and passed back later: fetch a fresh download URL every time.
      file: async function (ctx, input) {
        var id = String(input && input.hit && input.hit.id || ""), k = id.indexOf("|");
        if (k < 1) return null;
        var fid = id.slice(k + 1), lib = await libraryData(ctx), saved = null;
        lib.items.forEach(function (it) { (it.subs || []).forEach(function (x) { if (x.id === fid) saved = x; }); });
        var file = await playFile(ctx, "sub:" + fid, fid, saved, lib.at);
        return file && file.url ? { url: file.url, fileName: file.name } : null;
      },
    },
    {
      type: "playback", id: "main", title: "PrivateCinema (OneDrive)",
      accepts: { sources: [SOURCE], mediaTypes: ["movie"] },
      sources: async function (ctx, input) {
        // Signed in (Ponflux): ask Graph for this one file's link (about 0.3 s) instead of finding it in the library
        // first. Right after launch the script's library cache is cold, and rebuilding it means listing every folder
        // (6-10 s) before the video could start; the website's player does the same (8afc248). The library's own link
        // is the fallback.
        var ref = input && input.ref;
        if (graphMode(ctx) && ref && ref.source === SOURCE && ref.id) {
          var gi = null;
          try { gi = await gGet(ctx, GRAPH + "/drives/" + encodeURIComponent(LIBRARY.drive) + "/items/" + encodeURIComponent(ref.id)); }
          catch (e) {} // the library path below reports the error
          if (gi && gi.file && VIDEO_RE.test(gi.name || "") && gi["@content.downloadUrl"]) {
            var gdesc = [quality(gi.video, gi.name), (gi.video && gi.video.fourCC) || "", sizeText(gi.size), (gi.name.match(/\.([a-z0-9]+)$/i) || ["", ""])[1].toUpperCase()].filter(Boolean).join(" · ");
            return [{ id: "onedrive", name: "OneDrive", url: gi["@content.downloadUrl"], description: gdesc || undefined }];
          }
        }
        var it = await findItem(ctx, ref);
        if (!it || !it.driveId) return [];
        var lib = await libraryData(ctx);
        var file = await playFile(ctx, "play:" + it.id, it.id, it, lib.at);
        var url = file && file.url;
        if (!url) return [];
        var desc = [it.quality, it.codec, sizeText(it.size), (it.name.match(/\.([a-z0-9]+)$/i) || ["", ""])[1].toUpperCase()].filter(Boolean).join(" · ");
        return [{ id: "onedrive", name: "OneDrive", url: url, description: desc || undefined }];
      },
    },
  ],
});
