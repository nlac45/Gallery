'use strict';
/* =========================================================
   GALLERY. — static photo gallery for GitHub Pages
   · 사진/동영상은 이 브라우저의 IndexedDB에 저장
   · 저장소에 gallery.json 이 있으면 함께 불러옴 (공개 갤러리)
   · GitHub 토큰을 넣으면 선택한 사진을 저장소에 바로 게시
   ========================================================= */

/* ---------------- utils ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n, l = 2) => String(n).padStart(l, '0');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const DAY = 864e5;
const DOW_KO = '일월화수목금토', DOW_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const fmtSize = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1073741824).toFixed(2) + ' GB';
const fmtDur = s => { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + pad(s % 60); };
const fmtDate = ts => { const d = new Date(ts); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtLong = ts => { const d = new Date(ts); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${DOW_EN[d.getDay()]} · ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const toLocalInput = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocalInput = v => { const t = new Date(v).getTime(); return isNaN(t) ? null : t; };
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`; };
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', heic: 'image/heic', heif: 'image/heif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', ogv: 'video/ogg' };
const extName = n => (String(n).match(/\.([a-z0-9]{1,5})$/i) || [])[1]?.toLowerCase() || '';
const mimeOf = n => MIME[extName(n)] || 'application/octet-stream';
const isMediaName = n => !!MIME[extName(n)];
const isZip = f => /\.zip$/i.test(f.name) || /zip/.test(f.type);
const isMedia = f => /^(image|video)\//.test(f.type) || isMediaName(f.name);
const extOf = it => { const e = extName(it.name); if (e) return e === 'jpeg' ? 'jpg' : e; const m = Object.entries(MIME).find(([, v]) => v === it.mime); return m ? m[0] : 'bin'; };
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
async function sha256(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('gallery:' + s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
const toHex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const fromHex = h => new Uint8Array((h.match(/../g) || []).map(x => parseInt(x, 16)));
async function pbkdf(pw, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(salt), iterations: 150000, hash: 'SHA-256' }, k, 256));
}
async function makeLock(pw) { const salt = toHex(crypto.getRandomValues(new Uint8Array(16))); return { v: 1, salt, hash: await pbkdf(pw, salt) }; }
function gate(lock) {
  return new Promise(res => {
    const g = document.createElement('div'); g.id = 'gate';
    g.innerHTML = `<div class="gate-box"><span class="mono gate-tag">ACCESS · RESTRICTED</span><h1 class="h-title">${esc(S.settings.title || 'GALLERY')}<i class="dot"></i></h1>${S.settings.note ? `<span class="h-note">${esc(S.settings.note)}</span>` : ''}
      <form id="gate-f"><input type="password" id="gate-pw" placeholder="비밀번호" autocomplete="current-password" aria-label="비밀번호"><button class="btn primary">입장</button></form><p class="mono gate-msg" id="gate-msg">ENTER PASSWORD</p></div>`;
    document.body.append(g);
    const pw = $('#gate-pw', g), msg = $('#gate-msg', g);
    $('#gate-f', g).onsubmit = async e => {
      e.preventDefault(); if (!pw.value) return;
      msg.textContent = 'CHECKING…';
      if (await pbkdf(pw.value, lock.salt) === lock.hash) { LS.set('gate', lock.hash); g.classList.add('out'); setTimeout(() => g.remove(), 350); res(); }
      else { msg.textContent = '비밀번호가 맞지 않아요'; pw.value = ''; g.querySelector('.gate-box').classList.remove('shake'); void g.offsetWidth; g.querySelector('.gate-box').classList.add('shake'); pw.focus(); }
    };
    setTimeout(() => pw.focus(), 60);
  });
}
function saveBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); }

const LS = {
  get(k, d) { try { const v = localStorage.getItem('mg.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('mg.' + k, JSON.stringify(v)); } catch { } },
};

/* ---------------- IndexedDB ---------------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('gallery-archive', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('items', { keyPath: 'id' });
        d.createObjectStore('files');
        d.createObjectStore('albums', { keyPath: 'id' });
        d.createObjectStore('meta');
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  st(s, m = 'readonly') { return this.db.transaction(s, m).objectStore(s); },
  all(s) { return this.db ? this.req(this.st(s).getAll()) : Promise.resolve([]); },
  get(s, k) { return this.db ? this.req(this.st(s).get(k)) : Promise.resolve(undefined); },
  put(s, v, k) { return this.req(k === undefined ? this.st(s, 'readwrite').put(v) : this.st(s, 'readwrite').put(v, k)); },
  del(s, k) { return this.req(this.st(s, 'readwrite').delete(k)); },
  putMany(s, vals) {
    return new Promise((res, rej) => {
      if (!vals.length) return res();
      const tx = this.db.transaction(s, 'readwrite'), st = tx.objectStore(s);
      vals.forEach(v => st.put(v)); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
  },
};

/* ---------------- state ---------------- */
const DEFAULT_SETTINGS = { title: 'GALLERY', archive: '내 보관함', note: 'AI 생성 그림', pinHash: '', gh: { owner: '', repo: '', branch: 'main', token: '' } };
const S = {
  items: new Map(), albums: new Map(), tomb: new Set(),
  route: { view: 'photos', id: null }, list: [], groups: new Map(),
  selecting: false, sel: new Set(), lastSel: null, suppressAt: 0,
  cols: LS.get('cols', innerWidth < 760 ? 4 : 6), sort: LS.get('sort', 'date-desc'),
  unlocked: false, edit: false, loading: true, layout: LS.get('layout', 'square'),
  settings: (() => { const s = LS.get('settings', {}); return { ...DEFAULT_SETTINGS, ...s, gh: { ...DEFAULT_SETTINGS.gh, ...(s.gh || {}) } }; })(),
};
const DEF_ITEM = { name: 'untitled', type: 'image', mime: '', size: 0, w: 0, h: 0, duration: 0, date: 0, origDate: 0, addedAt: 0, fav: false, caption: '', tags: [], albums: [], hidden: false, deletedAt: null, rot: 0, thumb: null, remote: null, remoteThumb: null, published: false, updatedAt: 0, syncedAt: 0 };
const normalize = it => { for (const k in DEF_ITEM) if (it[k] === undefined) it[k] = Array.isArray(DEF_ITEM[k]) ? [] : DEF_ITEM[k]; return it; };
const live = it => !it.deletedAt;
const pub = it => !it.deletedAt && !it.hidden;

/* ---------------- icons ---------------- */
const svg = (inner, cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${inner}</svg>`;
const P = d => `<path d="${d}"/>`;
const HEART = 'M12 20.3s-7.6-4.5-9.3-9.1C1.5 7.9 3.6 4.6 7.1 4.6c2.1 0 3.7 1.2 4.9 2.9 1.2-1.7 2.8-2.9 4.9-2.9 3.5 0 5.6 3.3 4.4 6.6-1.7 4.6-9.3 9.1-9.3 9.1z';
const ICON = {
  menu: svg(P('M4 7h16M4 12h16M4 17h10')),
  photos: svg('<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="2"/>' + P('M21 15.5l-5-5L4.5 21')),
  albums: svg('<rect x="3.5" y="3" width="17" height="18" rx="3"/>' + P('M8.5 3v18')),
  heart: svg(P(HEART)), heartF: svg(P(HEART), 'f'),
  video: svg('<rect x="3" y="4" width="18" height="16" rx="3"/>' + P('M10 9l5 3-5 3z')),
  clock: svg('<circle cx="12" cy="12" r="9"/>' + P('M12 7v5l3 2')),
  lock: svg('<rect x="5" y="10.5" width="14" height="10.5" rx="2.5"/>' + P('M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2.5')),
  trash: svg(P('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3')),
  gear: svg('<circle cx="12" cy="12" r="3"/>' + P('M12 2.8v2.4M12 18.8v2.4M4.2 7.5l2 1.2M17.8 15.3l2 1.2M4.2 16.5l2-1.2M17.8 8.7l2-1.2') + '<circle cx="12" cy="12" r="7"/>'),
  upload: svg(P('M7 18.5a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.4-1.5A4.5 4.5 0 0 1 17.5 18.5M12 12.5v8M9 15.5l3-3 3 3')),
  search: svg('<circle cx="11" cy="11" r="7"/>' + P('M20 20l-3.5-3.5')),
  more: svg('<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>', 'f'),
  x: svg(P('M6 6l12 12M18 6L6 18')),
  back: svg(P('M15 5l-7 7 7 7')), next: svg(P('M9 5l7 7-7 7')),
  check: svg(P('M5 12.5l4.5 4.5L19 7.5')),
  info: svg('<circle cx="12" cy="12" r="9"/>' + P('M12 11v6M12 7.6v.1')),
  rotate: svg(P('M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5')),
  download: svg(P('M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14')),
  share: svg('<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/>' + P('M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1')),
  plus: svg(P('M12 5v14M5 12h14')), minus: svg(P('M5 12h14')),
  eye: svg(P('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z') + '<circle cx="12" cy="12" r="3"/>'),
  eyeOff: svg(P('M3 3l18 18M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.9 3.6M6.6 6.7C4 8.4 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2')),
  restore: svg(P('M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5')),
  cal: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/>' + P('M3.5 10h17M8 3v4M16 3v4')),
  albumAdd: svg(P('M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5zM12 11v6M9 14h6')),
  pin: svg(P('M9 3.5h6l-1 6.5 3.5 3.5h-11L10 10zM12 13.5V21')),
  edit: svg(P('M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4')),
  globe: svg('<circle cx="12" cy="12" r="9"/>' + P('M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z')),
  playF: svg(P('M7 4.5l13 7.5-13 7.5z'), 'f'),
  slides: svg('<rect x="3" y="4" width="18" height="13" rx="2"/>' + P('M10 8l4.5 2.5L10 13zM8 21h8')),
  select: svg('<circle cx="12" cy="12" r="9"/>' + P('M8 12.5l3 3 5-6')),
  box: svg('<rect x="3" y="4" width="18" height="5" rx="1.5"/>' + P('M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4')),
  grid: svg('<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>'),
  zoomIn: svg('<circle cx="11" cy="11" r="7"/>' + P('M20 20l-3.5-3.5M8 11h6M11 8v6')),
  zoomOut: svg('<circle cx="11" cy="11" r="7"/>' + P('M20 20l-3.5-3.5M8 11h6')),
};

const NAV = [['photos', '사진', 'photos'], ['albums', '앨범', 'albums'], ['favorites', '즐겨찾기', 'heart'], '|', ['videos', '동영상', 'video'], ['recent', '최근 추가', 'clock'], ['hidden', '잠금 폴더', 'lock'], ['trash', '휴지통', 'trash']];
const VIEWS = { photos: ['GALLERY', '모든 사진'], albums: ['ALBUMS', '앨범'], favorites: ['FAVORITES', '즐겨찾기'], videos: ['VIDEOS', '동영상'], recent: ['RECENT', '최근 추가'], hidden: ['LOCKED', '잠금 폴더'], trash: ['TRASH', '휴지통'], search: ['SEARCH', '검색'] };
const SORTS = {
  'date-desc': ['촬영일 · 최신순', (a, b) => b.date - a.date],
  'date-asc': ['촬영일 · 오래된순', (a, b) => a.date - b.date],
  'added-desc': ['추가된 순서', (a, b) => b.addedAt - a.addedAt],
  'name-asc': ['이름순', (a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true })],
  'size-desc': ['파일 크기순', (a, b) => (b.size || 0) - (a.size || 0)],
};

/* ---------------- thumbnails & blobs ---------------- */
const TH = new Map();
function thumbSrc(it) {
  if (it.thumb) { let u = TH.get(it.id); if (!u) { u = URL.createObjectURL(it.thumb); TH.set(it.id, u); } return u; }
  if (it.remoteThumb) return it.remoteThumb;
  if (it.remote && it.type === 'image') return it.remote;
  return '';
}
function revokeThumb(id) { const u = TH.get(id); if (u) { URL.revokeObjectURL(u); TH.delete(id); } }
async function getBlob(it) {
  const b = await DB.get('files', it.id); if (b) return b;
  if (it.remote) { try { const r = await fetch(it.remote); if (r.ok) return await r.blob(); } catch { } }
  return null;
}
async function saveItems(arr, touch = true) { const now = Date.now(); if (touch) arr.forEach(it => it.updatedAt = now); await DB.putMany('items', arr); }
const saveItem = it => saveItems([it]);
async function saveAlbum(a) { a.updatedAt = Date.now(); S.albums.set(a.id, a); await DB.put('albums', a); }

/* ---------------- import ---------------- */
async function exifDate(file) {
  if (!/jpe?g/i.test(file.type) && !/\.jpe?g$/i.test(file.name)) return null;
  try {
    const v = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o + 10 < v.byteLength) {
      const m = v.getUint16(o), len = v.getUint16(o + 2);
      if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return parseTiffDate(v, o + 10);
      if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) break;
      o += 2 + len;
    }
  } catch { }
  return null;
}
function parseTiffDate(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
  const ifd = off => {
    const out = {}, n = u16(t + off);
    for (let i = 0; i < n; i++) {
      const e = t + off + 2 + i * 12, tag = u16(e), type = u16(e + 2), cnt = u32(e + 4);
      const bytes = cnt * (type === 2 ? 1 : type === 3 ? 2 : 4);
      out[tag] = { cnt, val: u32(e + 8), at: bytes > 4 ? t + u32(e + 8) : e + 8 };
    }
    return out;
  };
  const str = en => { let s = ''; for (let i = 0; i < en.cnt - 1; i++) s += String.fromCharCode(v.getUint8(en.at + i)); return s; };
  try {
    const i0 = ifd(u32(t + 4)); let s = null;
    if (i0[0x8769]) { const ex = ifd(i0[0x8769].val); const en = ex[0x9003] || ex[0x9004]; if (en) s = str(en); }
    if (!s && i0[0x0132]) s = str(i0[0x0132]);
    const m = s && s.match(/(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
    if (m && +m[1] > 1900) return new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
  } catch { }
  return null;
}
const loadImg = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('decode')); i.src = url; });
function makeThumb(src, w, h) {
  const k = Math.min(1, 480 / Math.min(w, h), 1600 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const x = c.getContext('2d'); x.fillStyle = '#0b0e0b'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(src, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', .82));
}
async function imageInfo(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const out = { w: bmp.width, h: bmp.height, thumb: await makeThumb(bmp, bmp.width, bmp.height) };
    bmp.close?.(); return out;
  } catch {
    const url = URL.createObjectURL(blob);
    try { const im = await loadImg(url); const w = im.naturalWidth || 512, h = im.naturalHeight || 512; return { w, h, thumb: await makeThumb(im, w, h) }; }
    catch { return { w: 0, h: 0, thumb: null }; }
    finally { URL.revokeObjectURL(url); }
  }
}
function videoInfo(blob) {
  return new Promise(res => {
    const v = document.createElement('video'), url = URL.createObjectURL(blob);
    let done = false;
    const fin = thumb => {
      if (done) return; done = true;
      const out = { w: v.videoWidth, h: v.videoHeight, duration: isFinite(v.duration) ? v.duration : 0, thumb };
      v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); res(out);
    };
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 0) * .1) || .05; };
    v.onseeked = async () => { try { fin(v.videoWidth ? await makeThumb(v, v.videoWidth, v.videoHeight) : null); } catch { fin(null); } };
    v.onerror = () => fin(null);
    setTimeout(() => fin(null), 12000);
    v.src = url;
  });
}
async function makeItem(file) {
  const isVideo = /^video\//.test(file.type) || /^video\//.test(mimeOf(file.name));
  const now = Date.now();
  const it = normalize({ id: uid(), name: file.name || 'untitled', type: isVideo ? 'video' : 'image', mime: file.type || mimeOf(file.name), size: file.size, date: file.lastModified || now, addedAt: now, updatedAt: now });
  if (isVideo) Object.assign(it, await videoInfo(file));
  else { const d = await exifDate(file); if (d) it.date = d; Object.assign(it, await imageInfo(file)); }
  it.origDate = it.date;
  return it;
}
async function importFiles(fileList, opts = {}) {
  const files = [...fileList];
  const zips = files.filter(isZip), media = files.filter(f => !isZip(f) && isMedia(f));
  for (const z of zips) await importZip(z);
  if (!media.length) { if (!zips.length && files.length) toast('지원하지 않는 형식이에요'); return []; }
  navigator.storage?.persist?.().catch(() => { });
  const albumId = opts.albumId ?? (S.route.view === 'album' ? S.route.id : null);
  const hidden = S.route.view === 'hidden';
  const added = [];
  for (let i = 0; i < media.length; i++) {
    toast(`IMPORTING ${i + 1} / ${media.length}`, 0);
    try {
      const it = await makeItem(media[i]);
      if (albumId) it.albums = [albumId];
      if (hidden) it.hidden = true;
      await DB.put('files', media[i], it.id);
      await DB.put('items', it);
      S.items.set(it.id, it); added.push(it.id);
    } catch (e) { console.warn('import failed', media[i].name, e); }
  }
  render(); updateStorage();
  toast(`${added.length}개 추가됨`, 7000, added.length ? [{ label: '날짜 지정', fn: () => dateModal(added) }] : []);
  return added;
}

/* ---------------- zip (store) ---------------- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function makeZip(entries) {
  const enc = new TextEncoder(), parts = [], central = [];
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const blob = typeof e.data === 'string' ? new Blob([e.data]) : e.data;
    const crc = crc32(new Uint8Array(await blob.arrayBuffer())), size = blob.size;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh, name, blob);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(ch, name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, p) => s + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
async function readZip(file) {
  const tl = Math.min(file.size, 65557), tail = new DataView(await file.slice(file.size - tl).arrayBuffer());
  let eo = -1; for (let i = tl - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eo = i; break; }
  if (eo < 0) throw new Error('not zip');
  const n = tail.getUint16(eo + 10, true), cdSize = tail.getUint32(eo + 12, true), cdOff = tail.getUint32(eo + 16, true);
  const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer()), dec = new TextDecoder();
  const entries = []; let p = 0;
  for (let k = 0; k < n && p + 46 <= cd.byteLength; k++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    const method = cd.getUint16(p + 10, true), csize = cd.getUint32(p + 20, true), nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true), lho = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, p + 46, nl));
    p += 46 + nl + xl + cl;
    if (!name.endsWith('/')) entries.push({ name, method, csize, lho });
  }
  const blobOf = async e => {
    const lh = new DataView(await file.slice(e.lho, e.lho + 30).arrayBuffer());
    const start = e.lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const raw = file.slice(start, start + e.csize);
    if (e.method === 0) return raw;
    if (e.method === 8 && 'DecompressionStream' in window) return await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    throw new Error('unsupported compression');
  };
  return { entries, blobOf };
}
async function importZip(file) {
  let z; try { z = await readZip(file); } catch { toast('ZIP 파일을 읽을 수 없어요'); return; }
  const mf = z.entries.find(e => /(^|\/)gallery\.json$/.test(e.name));
  if (!mf) {
    const files = [];
    for (const e of z.entries) {
      if (!isMediaName(e.name) || /(^|\/)(__MACOSX|\.)/.test(e.name)) continue;
      try { const b = await z.blobOf(e); files.push(new File([b], e.name.split('/').pop(), { type: mimeOf(e.name) })); } catch { }
    }
    if (files.length) await importFiles(files); else toast('ZIP 안에 사진이 없어요');
    return;
  }
  const base = mf.name.slice(0, -'gallery.json'.length);
  let data; try { data = JSON.parse(await (await z.blobOf(mf)).text()); } catch { toast('gallery.json을 읽을 수 없어요'); return; }
  const byName = new Map(z.entries.map(e => [e.name, e]));
  if (data.site && !S.items.size) { Object.assign(S.settings, { title: data.site.title || S.settings.title, archive: data.site.archive || S.settings.archive, note: data.site.note ?? S.settings.note }); LS.set('settings', S.settings); }
  for (const a of data.albums || []) if (!S.albums.has(a.id)) { S.albums.set(a.id, { ...a }); await DB.put('albums', S.albums.get(a.id)); }
  let n = 0, skip = 0;
  for (const e of data.items || []) {
    if (!e.id || S.items.has(e.id)) { skip++; continue; }
    toast(`RESTORING ${++n} / ${data.items.length}`, 0);
    const it = normalize({ ...e }); it.thumb = null; delete it.src;
    const me = e.src && byName.get(base + e.src);
    let blob = null;
    if (me) { const b = await z.blobOf(me); blob = b.slice(0, b.size, e.mime || mimeOf(e.src)); await DB.put('files', blob, e.id); it.remote = e.published ? e.src : null; }
    else if (e.src) it.remote = e.src; else { skip++; continue; }
    const te = e.thumb && byName.get(base + e.thumb);
    if (te) { const b = await z.blobOf(te); it.thumb = b.slice(0, b.size, 'image/jpeg'); }
    else if (blob) it.thumb = (it.type === 'video' ? await videoInfo(blob) : await imageInfo(blob)).thumb;
    else it.remoteThumb = e.thumb || null;
    it.published = !!e.published || (!me && !!e.src);
    it.syncedAt = it.published ? (it.updatedAt || 0) : 0;
    it.origDate = e.origDate || it.date;
    await DB.put('items', it); S.items.set(it.id, it);
  }
  render(); updateStorage();
  toast(`${n}개 복원 완료${skip ? ` · ${skip}개 건너뜀` : ''}`, 4000);
}

/* ---------------- export / backup ---------------- */
const META_KEYS = ['id', 'name', 'type', 'mime', 'size', 'w', 'h', 'duration', 'date', 'addedAt', 'fav', 'caption', 'tags', 'albums', 'rot', 'updatedAt'];
function toEntry(it) { const e = {}; for (const k of META_KEYS) e[k] = it[k]; e.src = it.remote; e.thumb = it.remoteThumb; return e; }
const albumEntry = a => ({ id: a.id, name: a.name, no: a.no, pinned: !!a.pinned, coverId: a.coverId || null, createdAt: a.createdAt, updatedAt: a.updatedAt || a.createdAt });
async function exportBackup(publicOnly) {
  const arr = [...S.items.values()].filter(it => publicOnly ? pub(it) : true);
  if (!arr.length) return toast('내보낼 항목이 없어요');
  const entries = [], out = [];
  let i = 0;
  for (const it of arr) {
    toast(`PACKING ${++i} / ${arr.length}`, 0);
    const b = await DB.get('files', it.id), e = toEntry(it);
    if (!publicOnly) Object.assign(e, { hidden: it.hidden, deletedAt: it.deletedAt, origDate: it.origDate, published: it.published });
    if (b) { e.src = `media/${it.id}.${extOf(it)}`; entries.push({ name: e.src, data: b }); }
    else if (!it.remote) continue;
    if (it.thumb) { e.thumb = `thumbs/${it.id}.jpg`; entries.push({ name: e.thumb, data: it.thumb }); }
    out.push(e);
  }
  const used = new Set(out.flatMap(e => e.albums));
  const albums = [...S.albums.values()].filter(a => !publicOnly || used.has(a.id)).map(albumEntry);
  if (publicOnly) { const ok = new Set(albums.map(a => a.id)); out.forEach(e => e.albums = e.albums.filter(id => ok.has(id))); }
  const manifest = { version: 1, updatedAt: Date.now(), site: { title: S.settings.title, archive: S.settings.archive, note: S.settings.note, lock: S.settings.siteLock || null }, albums, items: out };
  entries.unshift({ name: 'gallery.json', data: JSON.stringify(manifest, null, 1) });
  toast('ZIP 만드는 중…', 0);
  saveBlob(await makeZip(entries), `${publicOnly ? 'gallery-web' : 'gallery-backup'}-${stamp()}.zip`);
  toast(`${out.length}개 내보내기 완료`);
}
async function downloadItems(ids) {
  const arr = ids.map(id => S.items.get(id)).filter(Boolean);
  if (arr.length === 1) return downloadOne(arr[0]);
  const used = new Set(), entries = [];
  let i = 0;
  for (const it of arr) {
    toast(`PACKING ${++i} / ${arr.length}`, 0);
    const b = await getBlob(it); if (!b) continue;
    let n = it.name, k = 1; while (used.has(n)) n = it.name.replace(/(\.[^.]*)?$/, m => `(${k++})${m}`);
    used.add(n); entries.push({ name: n, data: b });
  }
  saveBlob(await makeZip(entries), `gallery-${stamp()}.zip`);
  toast(`${entries.length}개 저장`);
}
async function downloadOne(it) { const b = await getBlob(it); if (!b) return toast('원본을 찾을 수 없어요'); saveBlob(b, it.name); }
async function shareOne(it) {
  const b = await getBlob(it); if (!b) return;
  const f = new File([b], it.name, { type: it.mime || b.type });
  try {
    if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: it.name });
    else if (navigator.share && it.remote) await navigator.share({ url: new URL(it.remote, location.href).href, title: it.name });
    else saveBlob(b, it.name);
  } catch { }
}

/* ---------------- item ops ---------------- */
async function trashItems(ids) {
  const now = Date.now(), arr = ids.map(id => S.items.get(id)).filter(Boolean);
  arr.forEach(it => it.deletedAt = now); await saveItems(arr);
  toast(`${arr.length}개를 휴지통으로 이동`, 6000, [{ label: '실행 취소', fn: () => restoreItems(ids) }]);
}
async function restoreItems(ids) {
  const arr = ids.map(id => S.items.get(id)).filter(Boolean);
  arr.forEach(it => it.deletedAt = null); await saveItems(arr); render(); toast(`${arr.length}개 복원`);
}
async function purgeItems(ids) {
  for (const id of ids) {
    const it = S.items.get(id); if (!it) continue;
    await DB.del('items', id); await DB.del('files', id); revokeThumb(id);
    if (it.published || it.remote) S.tomb.add(id);
    S.items.delete(id);
  }
  for (const a of S.albums.values()) if (ids.includes(a.coverId)) { a.coverId = null; await DB.put('albums', a); }
  await DB.put('meta', [...S.tomb], 'tomb');
  updateStorage();
}
async function purgeOld() {
  const lim = Date.now() - 30 * DAY;
  const old = [...S.items.values()].filter(it => it.deletedAt && it.deletedAt < lim).map(i => i.id);
  if (old.length) await purgeItems(old);
}
const daysLeft = it => Math.max(0, 30 - Math.floor((Date.now() - it.deletedAt) / DAY));

/* ---------------- albums ---------------- */
const sortedAlbums = () => [...S.albums.values()].sort((a, b) => (!!b.pinned - !!a.pinned) || (a.no - b.no));
function albumStats(aid) {
  let img = 0, vid = 0, cover = null;
  for (const it of S.items.values()) if (pub(it) && it.albums.includes(aid)) { it.type === 'video' ? vid++ : img++; if (!cover || it.date > cover.date) cover = it; }
  const a = S.albums.get(aid); const c = a?.coverId && S.items.get(a.coverId);
  return { img, vid, n: img + vid, cover: c && pub(c) ? c : cover };
}
async function createAlbum(name) {
  if (name == null) name = await promptBox('새 앨범', '앨범 이름', '', 'FILE');
  if (!name || !name.trim()) return null;
  const no = Math.max(0, ...[...S.albums.values()].map(a => a.no || 0)) + 1;
  const a = { id: uid(), name: name.trim(), no, pinned: false, coverId: null, createdAt: Date.now(), updatedAt: Date.now() };
  await saveAlbum(a); toast(`앨범 '${a.name}' 생성`); return a;
}
async function addToAlbum(ids, aid) {
  const a = S.albums.get(aid); if (!a) return;
  const arr = ids.map(id => S.items.get(id)).filter(it => it && !it.albums.includes(aid));
  arr.forEach(it => it.albums = [...it.albums, aid]);
  await saveItems(arr); toast(`'${a.name}'에 ${arr.length}개 추가`);
}
async function removeFromAlbum(ids, aid) {
  const arr = ids.map(id => S.items.get(id)).filter(Boolean);
  arr.forEach(it => it.albums = it.albums.filter(x => x !== aid));
  await saveItems(arr); toast(`앨범에서 ${arr.length}개 뺐어요`);
}
function albumPicker(title = '앨범에 추가') {
  const row = a => { const st = albumStats(a.id), src = st.cover && thumbSrc(st.cover); return `<button class="ap-row" data-id="${a.id}">${src ? `<img src="${src}" alt="">` : '<span class="ap-e"></span>'}<span><b>${esc(a.name)}</b><small class="mono">FILE NO.${pad(a.no, 3)} · ${st.n} FILES</small></span></button>`; };
  const body = `<div class="apick">${sortedAlbums().map(row).join('')}<button class="ap-row new" data-id="__new"><span class="ap-e">${ICON.plus}</span><span><b>새 앨범 만들기</b><small class="mono">CREATE NEW FILE</small></span></button></div>`;
  return modal({ tag: 'ALBUM', title }, body, [], { onOpen(w, done) { $('.apick', w).onclick = e => { const b = e.target.closest('.ap-row'); if (b) done(b.dataset.id); }; } })
    .then(async r => r.v === '__new' ? (await createAlbum())?.id || null : r.v);
}
async function pickPhotos(aid) {
  const cands = [...S.items.values()].filter(it => pub(it) && !it.albums.includes(aid)).sort((a, b) => b.date - a.date);
  const chosen = new Set();
  const body = cands.length ? `<div class="pgrid">${cands.map(it => { const s = thumbSrc(it); return `<div class="tile" data-id="${it.id}">${s ? `<img src="${s}" loading="lazy" alt="">` : `<span class="noimg mono">${esc(extOf(it))}</span>`}<span class="chk">${ICON.check}</span></div>`; }).join('')}</div>` : '<p class="hint">추가할 수 있는 사진이 없어요.</p>';
  const r = await modal({ tag: 'PICK', title: '갤러리에서 추가' }, body, [{ label: '취소' }, { label: '추가', value: 'ok', primary: true }], {
    wide: true, onOpen(w) { const g = $('.pgrid', w); if (g) g.onclick = e => { const t = e.target.closest('.tile'); if (!t) return; const id = t.dataset.id; chosen.has(id) ? chosen.delete(id) : chosen.add(id); t.classList.toggle('sel'); }; }
  });
  if (r.v === 'ok' && chosen.size) { await addToAlbum([...chosen], aid); render(); }
}

/* ---------------- date modal ---------------- */
async function dateModal(ids) {
  const items = ids.map(id => S.items.get(id)).filter(Boolean); if (!items.length) return;
  const first = items[0], one = items.length === 1;
  const body = `<div class="radio">
    <label><input type="radio" name="dm" value="set" checked> 날짜와 시간을 지정</label>
    <label><input type="radio" name="dm" value="day"> 날짜만 바꾸고 시간은 유지</label>
    <label><input type="radio" name="dm" value="shift"> 며칠 앞/뒤로 이동</label>
    <label><input type="radio" name="dm" value="orig"> 원래 날짜(촬영/파일)로 되돌리기</label></div>
    <label class="fld" id="dm-dw"><span class="mono">DATE · TIME</span><input type="datetime-local" id="dm-d" value="${toLocalInput(first.date)}"></label>
    <label class="fld" id="dm-sw" style="display:none"><span class="mono">SHIFT · DAYS (− 과거 / + 미래)</span><input type="number" id="dm-s" value="-1" step="1"></label>
    <p class="hint">${one ? `현재: <b>${fmtDate(first.date)}</b>` : `<b>${items.length}개</b> 항목에 적용돼요.`}</p>`;
  const r = await modal({ tag: 'DATE', title: '날짜 변경' }, body, [{ label: '취소' }, { label: '적용', value: 'ok', primary: true }], {
    onOpen(w) {
      w.addEventListener('change', e => {
        if (e.target.name !== 'dm') return;
        const m = e.target.value;
        $('#dm-dw', w).style.display = m === 'set' || m === 'day' ? '' : 'none';
        $('#dm-sw', w).style.display = m === 'shift' ? '' : 'none';
      });
    }
  });
  if (r.v !== 'ok') return;
  const mode = $('input[name=dm]:checked', r.el).value, t = fromLocalInput($('#dm-d', r.el).value), days = +$('#dm-s', r.el).value || 0;
  if ((mode === 'set' || mode === 'day') && t == null) return toast('날짜를 입력하세요');
  for (const it of items) {
    if (mode === 'set') it.date = t;
    else if (mode === 'day') { const d = new Date(it.date), n = new Date(t); d.setFullYear(n.getFullYear(), n.getMonth(), n.getDate()); it.date = d.getTime(); }
    else if (mode === 'shift') { const d = new Date(it.date); d.setDate(d.getDate() + days); it.date = d.getTime(); }
    else it.date = it.origDate || it.date;
  }
  await saveItems(items); exitSelect(); render(); if (V.open) { V.dirty = true; updateBars(); renderInfo(); }
  toast(`${items.length}개 날짜 변경`);
}

/* ---------------- ui primitives ---------------- */
function modal(head, body, buttons = [{ label: '확인', value: 'ok', primary: true }], opt = {}) {
  return new Promise(res => {
    const w = document.createElement('div'); w.className = 'mback';
    w.innerHTML = `<div class="modal${opt.wide ? ' wide' : ''}" role="dialog" aria-modal="true"><div class="m-h"><div><span class="mono m-tag">// ${esc(head.tag || 'SYSTEM')}</span><h3>${esc(head.title || head)}</h3></div><button class="ib m-x" aria-label="닫기">${ICON.x}</button></div><div class="m-b">${body}</div>${buttons.length ? `<div class="m-f">${buttons.map((b, i) => `<button class="btn ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>` : ''}</div>`;
    const done = v => { w.remove(); removeEventListener('keydown', kd, true); res({ v, el: w }); };
    w.addEventListener('click', e => {
      if (e.target === w || e.target.closest('.m-x')) return done(null);
      const b = e.target.closest('.m-f [data-i]'); if (b) done(buttons[b.dataset.i].value ?? null);
    });
    const kd = e => {
      if (w !== $('#modal-root').lastElementChild) return;
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); done(null); }
      else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { const p = buttons.findIndex(b => b.primary); if (p > -1) { e.preventDefault(); e.stopPropagation(); done(buttons[p].value); } }
    };
    addEventListener('keydown', kd, true);
    $('#modal-root').append(w);
    opt.onOpen?.(w, done);
    const f = $('input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea', w);
    if (f && !opt.noFocus) setTimeout(() => { f.focus(); f.select?.(); }, 40);
  });
}
const confirmBox = async (title, ok = '확인', danger = false, text = '') => (await modal({ tag: 'CONFIRM', title }, text ? `<p class="hint">${text}</p>` : '', [{ label: '취소' }, { label: ok, value: 'ok', primary: !danger, danger }])).v === 'ok';
async function promptBox(title, label, val = '', tag = 'INPUT', type = 'text') {
  const r = await modal({ tag, title }, `<label class="fld"><span class="mono">${esc(label)}</span><input id="pb" type="${type}" value="${esc(val)}" autocomplete="off"${type === 'password' ? ' inputmode="numeric"' : ''}></label>`, [{ label: '취소' }, { label: '확인', value: 'ok', primary: true }]);
  return r.v === 'ok' ? $('#pb', r.el).value : null;
}
let toastT;
function toast(msg, ms = 2600, acts = []) {
  const t = $('#toast');
  t.innerHTML = `<span class="tk mono">▍</span><span>${esc(msg)}</span>${acts.map((a, i) => `<button data-i="${i}">${esc(a.label)}</button>`).join('')}`;
  t.onclick = e => { const b = e.target.closest('button'); if (b) { t.classList.remove('on'); acts[b.dataset.i].fn(); } };
  t.classList.add('on'); clearTimeout(toastT);
  if (ms) toastT = setTimeout(() => t.classList.remove('on'), ms);
}
let popEl = null;
function closePop() { popEl?.remove(); popEl = null; removeEventListener('pointerdown', popOut, true); }
function popOut(e) { if (popEl && !popEl.contains(e.target)) closePop(); }
function popMenu(anchor, items) {
  closePop();
  const m = document.createElement('div'); m.className = 'pop';
  m.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : it.head ? `<div class="pop-h mono">${esc(it.head)}</div>` : `<button data-i="${i}" class="${it.on ? 'on' : ''}">${it.icon || ''}<span>${esc(it.label)}</span>${it.on ? ICON.check : ''}</button>`).join('');
  document.body.append(m); popEl = m;
  const r = anchor.getBoundingClientRect();
  m.style.top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 8) + 'px';
  m.style.left = clamp(r.right - m.offsetWidth, 8, innerWidth - m.offsetWidth - 8) + 'px';
  m.onclick = e => { const b = e.target.closest('button[data-i]'); if (b) { closePop(); items[b.dataset.i].fn(); } };
  setTimeout(() => addEventListener('pointerdown', popOut, true));
}

/* ---------------- grouping / filtering ---------------- */
const dayStart = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
function groupInfo(ts, mode) {
  const d = new Date(ts), now = new Date();
  if (mode === 'month') return { key: d.getFullYear() * 100 + d.getMonth(), title: d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}월` : `${d.getFullYear()}년 ${d.getMonth() + 1}월`, sub: `${d.getFullYear()}.${pad(d.getMonth() + 1)}` };
  const key = dayStart(ts), diff = Math.round((dayStart(Date.now()) - key) / DAY);
  const md = `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW_KO[d.getDay()]})`;
  const title = diff === 0 ? '오늘' : diff === 1 ? '어제' : d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}년 ${md}`;
  return { key, title, sub: `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} · ${DOW_EN[d.getDay()]}` };
}
function match(it, q) {
  const d = new Date(it.date);
  const hay = [it.name, it.caption, it.tags.join(' '), it.albums.map(id => S.albums.get(id)?.name || '').join(' '),
    `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`, `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`, DOW_KO[d.getDay()] + '요일',
    it.type === 'video' ? '동영상 video' : '사진 image photo', it.fav ? '즐겨찾기 favorite' : '', extOf(it)].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(t => hay.includes(t));
}
function viewItems() {
  const { view, id } = S.route;
  let f = pub, sortKey = S.sort;
  if (view === 'favorites') f = it => pub(it) && it.fav;
  else if (view === 'videos') f = it => pub(it) && it.type === 'video';
  else if (view === 'recent') { sortKey = 'added-desc'; }
  else if (view === 'album') f = it => pub(it) && it.albums.includes(id);
  else if (view === 'hidden') f = it => live(it) && it.hidden;
  else if (view === 'trash') { f = it => !!it.deletedAt; sortKey = 'trash'; }
  else if (view === 'search') f = it => pub(it) && match(it, id || '');
  const list = [...S.items.values()].filter(f);
  list.sort(sortKey === 'trash' ? (a, b) => b.deletedAt - a.deletedAt : SORTS[sortKey]?.[1] || SORTS['date-desc'][1]);
  const gf = sortKey.startsWith('date') ? 'date' : sortKey === 'added-desc' ? 'addedAt' : null;
  return { list, gf };
}

/* ---------------- render ---------------- */
const main = $('#main');
function counts() {
  const c = { photos: 0, albums: S.albums.size, favorites: 0, videos: 0, recent: '', hidden: 0, trash: 0 };
  for (const it of S.items.values()) {
    if (it.deletedAt) { c.trash++; continue; }
    if (it.hidden) { c.hidden++; continue; }
    c.photos++; if (it.fav) c.favorites++; if (it.type === 'video') c.videos++;
  }
  if (S.settings.pinHash && !S.unlocked) c.hidden = '';
  return c;
}
function renderRail() {
  const v = S.route.view === 'album' ? 'albums' : S.route.view, c = counts();
  $('#rail').innerHTML = `<button class="r-btn r-menu" data-rail="toggle" title="메뉴">${ICON.menu}<i class="r-dot"></i><span class="lbl">${esc(S.settings.title)}.</span></button><div class="r-gap"></div>` +
    NAV.filter(n => S.edit || !['hidden', 'trash'].includes(n[0])).map(n => n === '|' ? '<div class="r-sep">······</div>' : `<a class="r-btn${v === n[0] ? ' on' : ''}" href="#/${n[0]}" title="${n[1]}">${ICON[n[2]]}<span class="lbl">${n[1]}</span><span class="cnt mono">${c[n[0]] ?? ''}</span></a>`).join('') +
    `<div class="r-space"></div>` + (S.edit ? `<button class="r-btn" data-rail="settings" title="설정">${ICON.gear}<span class="lbl">설정</span></button><button class="r-up" data-rail="upload" title="업로드">${ICON.plus}<span class="lbl">업로드</span></button><div class="r-store mono" id="store"></div>` : `<div class="r-store mono">VIEW<br>ONLY</div>`);
  const b = (k, l, ic) => `<a href="#/${k}" class="${v === k ? 'on' : ''}">${ICON[ic]}<span>${l}</span></a>`;
  $('#bnav').innerHTML = b('photos', '사진', 'photos') + b('albums', '앨범', 'albums') + (S.edit ? `<button class="bn-up" data-rail="upload" aria-label="업로드">${ICON.plus}</button>` : b('videos', '동영상', 'video')) + b('favorites', '즐겨찾기', 'heart') + `<button data-rail="toggle">${ICON.menu}<span>메뉴</span></button>`;
  updateStorage(true);
}
let storeTxt = '';
async function updateStorage(cached) {
  const el = $('#store'); if (!el) return;
  if (cached && storeTxt) { el.innerHTML = storeTxt; return; }
  try { const e = await navigator.storage.estimate(); storeTxt = `STORAGE<br>${fmtSize(e.usage || 0)}`; } catch { storeTxt = `${S.items.size} FILES`; }
  const el2 = $('#store'); if (el2) el2.innerHTML = storeTxt;
}
function headHTML(title, crumb, stats, actions = '', ko = false) {
  return `<section class="head"><div class="head-row"><h1 class="h-title${ko ? ' ko' : ''}">${esc(title)}<i class="dot"></i></h1><div class="h-meta mono">${crumb}${stats ? ' · ' + stats : ''}</div>${S.settings.note ? `<span class="h-note">${esc(S.settings.note)}</span>` : ''}</div>${actions ? `<div class="h-actions">${actions}</div>` : ''}</section>`;
}
function tileRatio(it) {
  let r = it.w && it.h ? it.w / it.h : 1;
  if ((it.rot || 0) % 180) r = 1 / r;
  return clamp(r, .35, 3.2).toFixed(4);
}
function tileHTML(it) {
  const src = thumbSrc(it), turned = (it.rot || 0) % 180 ? ' turned' : '';
  return `<div class="tile${S.sel.has(it.id) ? ' sel' : ''}${turned}" data-id="${it.id}" style="--r:${tileRatio(it)}">` +
    (src ? `<img src="${src}" loading="lazy" decoding="async" alt=""${it.rot ? ` style="rotate:${it.rot}deg"` : ''}>` : `<span class="noimg mono">${esc(extOf(it))}</span>`) +
    `<span class="chk">${ICON.check}</span>` +
    (it.fav && !it.deletedAt ? `<span class="t-fav">${ICON.heartF}</span>` : '') +
    (it.type === 'video' ? `<span class="t-dur mono">${ICON.playF}${fmtDur(it.duration)}</span>` : '') +
    (it.deletedAt ? `<span class="t-dday mono">D-${daysLeft(it)}</span>` : '') +
    `</div>`;
}
function emptyHTML(view) {
  const M = { photos: ['NO FILES', '아직 사진이 없어요.<br>업로드하거나 화면에 끌어다 놓으세요.', 1], favorites: ['NO FAVORITES', '하트를 눌러 즐겨찾기에 추가하세요.'], videos: ['NO VIDEOS', '동영상이 없어요.'], album: ['EMPTY FILE', '이 앨범은 비어 있어요.', 1], hidden: ['NO LOCKED FILES', '숨긴 항목이 여기에 보관돼요.'], trash: ['TRASH EMPTY', '삭제한 항목은 30일 동안 여기에 보관돼요.'], search: ['NO MATCH', '검색 결과가 없어요.'], recent: ['NO FILES', '최근 추가한 항목이 없어요.', 1], albums: ['NO ALBUMS', '아직 공개된 앨범이 없어요.'] };
  let [code, msg, up] = M[view] || M.photos;
  if (S.loading) { code = 'LOADING'; msg = '불러오는 중…'; up = 0; }
  else if (!S.edit) { up = 0; if (view === 'photos' || view === 'album' || view === 'recent') msg = '아직 공개된 사진이 없어요.'; }
  return `<div class="empty"><div class="empty-box"><span class="mono tag">STATUS · ${code}</span><p>${msg}</p>${up ? `<button class="btn primary" data-act="upload">${ICON.upload} 업로드</button>` : ''}</div></div>`;
}
function render() {
  document.body.classList.toggle('viewonly', !S.edit);
  if (!S.edit && (S.route.view === 'hidden' || S.route.view === 'trash')) { location.replace('#/photos'); return; }
  renderRail();
  const v = S.route.view;
  if (v === 'albums') renderAlbums();
  else if (v === 'hidden' && S.settings.pinHash && !S.unlocked) renderLocked();
  else renderMedia();
  renderSelbar(); syncSelUI();
  document.title = `${S.settings.title}.`;
}
function renderMedia() {
  const r = S.route, { list, gf } = viewItems();
  S.list = list; S.groups = new Map();
  let [title, ko] = VIEWS[r.view] || VIEWS.photos, crumb = `ARCHIVE / <b>${esc(ko)}</b>`, actions = '', isKo = false;
  if (r.view === 'photos') { title = S.settings.title || 'GALLERY'; crumb = `ARCHIVE / <b>${esc(S.settings.archive)}</b>`; }
  if (r.view === 'album') {
    const a = S.albums.get(r.id); if (!a) { location.hash = '#/albums'; return; }
    title = a.name; isKo = true; crumb = `<a href="#/albums">ALBUMS</a> / <b>FILE NO.${pad(a.no, 3)}</b>${a.pinned ? ' · PINNED' : ''}`;
    if (S.edit) actions = `<button class="chip" data-act="upload">${ICON.upload} 업로드</button><button class="chip" data-act="album-pick">${ICON.plus} 사진 추가</button><button class="chip" data-act="album-rename">${ICON.edit} 이름</button><button class="chip${a.pinned ? ' on' : ''}" data-act="album-pin">${ICON.pin} 고정</button><button class="chip danger" data-act="album-delete">${ICON.trash} 삭제</button>`;
  }
  if (r.view === 'search') crumb = `SEARCH / <b>“${esc(r.id)}”</b>`;
  if (r.view === 'trash') { crumb += ' · 30일 후 영구 삭제'; if (list.length) actions = `<button class="chip" data-act="restore-all">${ICON.restore} 모두 복원</button><button class="chip danger" data-act="empty-trash">${ICON.trash} 비우기</button>`; }
  if (r.view === 'hidden' && S.settings.pinHash) actions = `<button class="chip" data-act="lock">${ICON.lock} 잠그기</button>`;
  const mode = S.cols >= 9 ? 'month' : 'day';
  const groups = [];
  if (gf) { let cur = null; for (const it of list) { const g = groupInfo(it[gf], mode); if (!cur || cur.key !== g.key) { cur = { ...g, items: [] }; groups.push(cur); } cur.items.push(it); } }
  else if (list.length) groups.push({ key: 'all', title: null, items: list });
  groups.forEach(g => S.groups.set(String(g.key), g.items.map(i => i.id)));
  const stats = `${gf && groups.length ? groups.length + (mode === 'month' ? ' MONTHS · ' : ' DAYS · ') : ''}${list.length} FILES`;
  main.innerHTML = headHTML(title, crumb, stats, actions, isKo) + (list.length ? groups.map(g =>
    `<section class="grp">${g.title ? `<div class="grp-h"><button class="grp-chk" data-grp="${g.key}" aria-label="이 날짜 전체 선택">${ICON.check}</button><h2 class="grp-t">${esc(g.title)}</h2><span class="grp-s mono">${g.sub} · ${g.items.length}</span></div>` : ''}<div class="grid${S.layout === 'ratio' ? ' ratio' : ''}">${g.items.map(tileHTML).join('')}</div></section>`).join('') : emptyHTML(r.view));
}
function renderAlbums() {
  S.list = []; S.groups = new Map();
  const albums = sortedAlbums();
  let total = 0;
  const cards = albums.map(a => {
    const st = albumStats(a.id); total += st.n;
    const src = st.cover && thumbSrc(st.cover);
    const unit = st.vid && st.img ? `${st.img} IMG · ${st.vid} VID` : st.vid ? `${st.vid} VID` : `${st.img} IMG`;
    return `<a class="card" href="#/album/${a.id}"><span class="tab mono${a.pinned ? ' pin' : ''}">${a.pinned ? ICON.pin + 'PINNED' : 'FILE ' + pad(a.no, 3)}</span><div class="cv">${src ? `<img src="${src}" loading="lazy" alt=""${st.cover.rot ? ` style="rotate:${st.cover.rot}deg"` : ''}>` : '<div class="cv-empty mono">EMPTY</div>'}<span class="badge">${unit}</span></div><h3>${esc(a.name)}</h3><p class="mono">FILE NO.${pad(a.no, 3)}</p></a>`;
  }).join('');
  main.innerHTML = headHTML('ALBUMS', `ARCHIVE / <b>${esc(S.settings.archive)}</b>`, `${albums.length} POSTS · ${total} FILES`, S.edit ? `<button class="chip" data-act="new-album">${ICON.plus} 새 앨범</button>` : '') +
    (!S.edit && !albums.length ? emptyHTML('albums') : `<div class="cards">${cards}${S.edit ? `<button class="card new" data-act="new-album"><span class="tab mono">NEW</span><div class="cv">${ICON.plus}</div><h3>새 앨범</h3><p class="mono">CREATE FILE</p></button>` : ''}</div>`);
}
function renderLocked() {
  S.list = [];
  main.innerHTML = headHTML('LOCKED', 'ARCHIVE / <b>잠금 폴더</b>', '') + `<div class="empty"><div class="empty-box"><span class="mono tag">ACCESS · RESTRICTED</span>${ICON.lock}<p>PIN을 입력하세요</p><form id="unlock"><input type="password" inputmode="numeric" autocomplete="off" id="pin" maxlength="16"><button class="btn primary">열기</button></form></div></div>`;
  $('#unlock').onsubmit = async e => {
    e.preventDefault();
    if (await sha256($('#pin').value) === S.settings.pinHash) { S.unlocked = true; render(); }
    else { toast('PIN이 맞지 않아요'); $('#pin').value = ''; }
  };
  setTimeout(() => $('#pin')?.focus(), 60);
}

/* ---------------- selection ---------------- */
function enterSelect() { if (S.selecting || !S.edit) return; S.selecting = true; document.body.classList.add('selecting'); renderSelbar(); syncSelUI(); }
function exitSelect() { S.selecting = false; S.sel.clear(); S.lastSel = null; document.body.classList.remove('selecting'); syncSelUI(); }
function toggleSel(id, shift) {
  if (!S.edit) return;
  enterSelect();
  if (shift && S.lastSel) {
    const ids = S.list.map(i => i.id); let a = ids.indexOf(S.lastSel), b = ids.indexOf(id);
    if (a > -1 && b > -1) { if (a > b) [a, b] = [b, a]; for (let i = a; i <= b; i++) S.sel.add(ids[i]); }
  } else S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id);
  S.lastSel = id; syncSelUI();
}
function toggleGroup(key) {
  if (!S.edit) return;
  const ids = S.groups.get(key) || []; enterSelect();
  const all = ids.every(id => S.sel.has(id)); ids.forEach(id => all ? S.sel.delete(id) : S.sel.add(id)); syncSelUI();
}
function selectAll() { const all = S.list.length && S.list.every(i => S.sel.has(i.id)); if (all) S.sel.clear(); else S.list.forEach(i => S.sel.add(i.id)); syncSelUI(); }
function syncSelUI() {
  $$('.tile', main).forEach(t => t.classList.toggle('sel', S.sel.has(t.dataset.id)));
  $$('.grp-chk', main).forEach(b => { const ids = S.groups.get(b.dataset.grp) || []; b.classList.toggle('on', ids.length > 0 && ids.every(id => S.sel.has(id))); });
  $('#selN').textContent = S.sel.size;
  $('[data-top=all]').textContent = S.list.length && S.list.every(i => S.sel.has(i.id)) ? '전체 해제' : '전체 선택';
  $$('#selbar .sb').forEach(b => b.disabled = !S.sel.size);
}
function selActions() {
  const v = S.route.view;
  if (v === 'trash') return [['restore', '복원', 'restore'], ['purge', '영구 삭제', 'trash', 1]];
  const a = [['fav', '즐겨찾기', 'heart'], ['album', '앨범에 추가', 'albumAdd'], ['date', '날짜 변경', 'cal'], ['download', '저장', 'download']];
  if (v === 'album') a.push(['unalbum', '앨범에서 빼기', 'minus']);
  a.push(v === 'hidden' ? ['unhide', '숨김 해제', 'eye'] : ['hide', '숨기기', 'eyeOff']);
  if (S.settings.gh.token) a.push(['publish', '게시', 'globe']);
  a.push(['delete', '삭제', 'trash', 1]);
  return a;
}
function renderSelbar() {
  $('#selbar').innerHTML = selActions().map(([k, l, ic, d]) => `<button class="sb${d ? ' danger' : ''}" data-sel="${k}"${S.sel.size ? '' : ' disabled'}>${ICON[ic]}<span>${l}</span></button>`).join('');
}
async function doSel(a) {
  const ids = [...S.sel]; if (!ids.length) return;
  const items = ids.map(id => S.items.get(id)).filter(Boolean);
  switch (a) {
    case 'fav': { const on = !items.every(i => i.fav); items.forEach(i => i.fav = on); await saveItems(items); toast(on ? `${items.length}개 즐겨찾기 추가` : `${items.length}개 즐겨찾기 해제`); break; }
    case 'album': { const aid = await albumPicker(); if (!aid) return; await addToAlbum(ids, aid); break; }
    case 'unalbum': await removeFromAlbum(ids, S.route.id); break;
    case 'date': return dateModal(ids);
    case 'download': await downloadItems(ids); break;
    case 'hide': items.forEach(i => i.hidden = true); await saveItems(items); toast(`${items.length}개를 잠금 폴더로 옮겼어요${S.settings.pinHash ? '' : ' · 설정에서 PIN을 걸 수 있어요'}`, 4000); break;
    case 'unhide': items.forEach(i => i.hidden = false); await saveItems(items); toast(`${items.length}개 숨김 해제`); break;
    case 'publish': await publishModal(ids); break;
    case 'delete': if (!await confirmBox(`${ids.length}개 항목을 휴지통으로 옮길까요?`, '삭제', true, '휴지통에서 30일 동안 복원할 수 있어요.')) return; await trashItems(ids); break;
    case 'restore': await restoreItems(ids); break;
    case 'purge': if (!await confirmBox(`${ids.length}개 항목을 영구 삭제할까요?`, '영구 삭제', true, '이 기기에서 완전히 지워지며 되돌릴 수 없어요.')) return; await purgeItems(ids); break;
  }
  exitSelect(); render();
}

/* ---------------- main actions ---------------- */
const ACT = {
  upload: () => $('#file').click(),
  'new-album': async () => { const a = await createAlbum(); if (a) location.hash = '#/album/' + a.id; },
  'album-pick': () => pickPhotos(S.route.id),
  'album-rename': async () => { const a = S.albums.get(S.route.id); const n = await promptBox('앨범 이름 변경', '앨범 이름', a.name, 'FILE'); if (n && n.trim()) { a.name = n.trim(); await saveAlbum(a); render(); } },
  'album-pin': async () => { const a = S.albums.get(S.route.id); a.pinned = !a.pinned; await saveAlbum(a); render(); toast(a.pinned ? '앨범을 고정했어요' : '고정 해제'); },
  'album-delete': async () => {
    const a = S.albums.get(S.route.id);
    if (!await confirmBox(`'${a.name}' 앨범을 삭제할까요?`, '앨범 삭제', true, '앨범만 지워지고 사진은 갤러리에 남아 있어요.')) return;
    const arr = [...S.items.values()].filter(it => it.albums.includes(a.id)); arr.forEach(it => it.albums = it.albums.filter(x => x !== a.id));
    await saveItems(arr); await DB.del('albums', a.id); S.albums.delete(a.id); location.hash = '#/albums'; toast('앨범 삭제');
  },
  'empty-trash': async () => { const ids = S.list.map(i => i.id); if (!await confirmBox(`휴지통의 ${ids.length}개 항목을 모두 지울까요?`, '비우기', true, '되돌릴 수 없어요.')) return; await purgeItems(ids); render(); toast('휴지통을 비웠어요'); },
  'restore-all': () => restoreItems(S.list.map(i => i.id)),
  lock: () => { S.unlocked = false; render(); },
};

/* ---------------- viewer ---------------- */
const viewer = $('#viewer');
const V = { open: false, list: [], i: 0, s: 1, x: 0, y: 0, urls: new Map(), token: 0, show: null, pushed: false, dirty: false, afterClose: null, lastTap: 0 };
const cur = () => S.items.get(V.list[V.i]);
function buildViewer() {
  viewer.innerHTML = `<div class="v-stage"><div class="v-media"></div></div>
  <div class="v-top"><button class="ib" data-v="close" title="닫기 (Esc)">${ICON.back}</button><div class="v-ttl"><b id="v-name"></b><span class="mono" id="v-date"></span></div><span class="mono v-cnt" id="v-cnt"></span><button class="ib" data-v="show" title="슬라이드쇼 (Space)">${ICON.slides}</button><button class="ib" data-v="info" title="정보 (I)">${ICON.info}</button></div>
  <button class="v-nav prev" data-v="prev" aria-label="이전">${ICON.back}</button><button class="v-nav next" data-v="next" aria-label="다음">${ICON.next}</button>
  <div class="v-bottom"><div class="v-film" id="v-film"></div><div class="v-acts" id="v-acts"></div></div>
  <aside class="v-info" id="v-info"></aside>`;
  const stage = $('.v-stage', viewer);
  viewer.addEventListener('click', onViewerClick);
  $('#v-info').addEventListener('change', onInfoChange);
  // gestures
  const Pt = new Map(); let G = null;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mediaBox = () => $('.v-media', viewer);
  stage.addEventListener('pointerdown', e => {
    if (e.target.tagName === 'VIDEO') return;
    stage.setPointerCapture(e.pointerId);
    Pt.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Pt.size === 1) G = { type: 'drag', sx: e.clientX, sy: e.clientY, ox: V.x, oy: V.y, dx: 0, dy: 0, moved: false };
    else if (Pt.size === 2) { const [a, b] = [...Pt.values()]; G = { type: 'pinch', d: dist(a, b) || 1, s: V.s, ox: V.x, oy: V.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; }
  });
  stage.addEventListener('pointermove', e => {
    if (!Pt.has(e.pointerId) || !G) return;
    Pt.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (G.type === 'pinch' && Pt.size >= 2) {
      const [a, b] = [...Pt.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      V.s = G.s; V.x = G.ox; V.y = G.oy; zoomAt(G.s * dist(a, b) / G.d, G.cx, G.cy);
      V.x += mx - G.cx; V.y += my - G.cy; applyT();
    } else if (G.type === 'drag') {
      G.dx = e.clientX - G.sx; G.dy = e.clientY - G.sy;
      if (Math.abs(G.dx) + Math.abs(G.dy) > 8) G.moved = true;
      if (V.s > 1.01) { V.x = G.ox + G.dx; V.y = G.oy + G.dy; applyT(); }
      else if (G.moved) {
        const m = mediaBox(); m.style.transition = 'none';
        if (Math.abs(G.dy) > Math.abs(G.dx) && G.dy > 0) { m.style.transform = `translateY(${G.dy}px) scale(${1 - Math.min(G.dy / 1600, .2)})`; viewer.style.background = `rgba(0,0,0,${1 - Math.min(G.dy / 500, .6)})`; }
        else m.style.transform = `translateX(${G.dx}px)`;
      }
    }
  });
  const end = e => {
    if (!Pt.has(e.pointerId)) return;
    Pt.delete(e.pointerId);
    if (G?.type === 'drag') {
      if (G.moved && V.s <= 1.01) {
        const m = mediaBox(), { dx, dy } = G;
        m.style.transition = 'transform .22s ease'; m.style.transform = ''; viewer.style.background = '';
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 60) nav(dx < 0 ? 1 : -1);
        else if (dy > 110 && Math.abs(dy) > Math.abs(dx)) closeViewer();
      } else if (!G.moved && e.type === 'pointerup') tap(e);
    }
    if (Pt.size === 1 && G?.type === 'pinch') { const [p] = [...Pt.values()]; G = { type: 'drag', sx: p.x, sy: p.y, ox: V.x, oy: V.y, dx: 0, dy: 0, moved: true }; }
    else if (Pt.size === 0) { G = null; if (V.s < 1.03) { V.s = 1; V.x = 0; V.y = 0; applyT(true); } }
  };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  stage.addEventListener('wheel', e => { if (!cur() || cur().type === 'video') return; e.preventDefault(); zoomAt(V.s * Math.exp(-e.deltaY * .0018), e.clientX, e.clientY); }, { passive: false });
}
let tapT;
function tap(e) {
  const now = Date.now();
  if (now - V.lastTap < 280) { clearTimeout(tapT); V.lastTap = 0; if (cur()?.type !== 'video') zoomAt(V.s > 1.01 ? 1 : 2.5, e.clientX, e.clientY, true); return; }
  V.lastTap = now;
  tapT = setTimeout(() => { if (V.show) { stopShow(); viewer.classList.remove('chrome-off'); } else viewer.classList.toggle('chrome-off'); }, 280);
}
function zoomAt(ns, cx, cy, anim) {
  const st = $('.v-stage', viewer).getBoundingClientRect();
  ns = clamp(ns, 1, 8);
  const px = cx - st.left - st.width / 2, py = cy - st.top - st.height / 2;
  V.x = px - (px - V.x) * ns / V.s; V.y = py - (py - V.y) * ns / V.s; V.s = ns;
  if (V.s <= 1) { V.x = 0; V.y = 0; }
  applyT(anim);
}
function applyT(anim) {
  const el = $('.v-media>img', viewer), it = cur(); if (!el || !it) return;
  const rot = it.rot || 0; let k = 1;
  if (rot % 180) { const st = $('.v-stage', viewer); const w = el.offsetWidth, h = el.offsetHeight; if (w && h) k = Math.min(1, st.clientWidth / h, st.clientHeight / w); }
  el.style.transition = anim ? 'transform .25s ease' : 'none';
  el.style.transform = `translate(${V.x}px,${V.y}px) scale(${V.s * k}) rotate(${rot}deg)`;
  $('.v-stage', viewer).style.cursor = V.s > 1 ? 'grab' : '';
}
async function fullSrc(it) {
  if (V.urls.has(it.id)) { const u = V.urls.get(it.id); V.urls.delete(it.id); V.urls.set(it.id, u); return u; }
  const b = await DB.get('files', it.id);
  const u = b ? URL.createObjectURL(b) : it.remote || thumbSrc(it);
  V.urls.set(it.id, u);
  while (V.urls.size > 7) { const [k, old] = V.urls.entries().next().value; V.urls.delete(k); if (old.startsWith('blob:')) URL.revokeObjectURL(old); }
  return u;
}
function openViewer(id, list = S.list) {
  V.list = list.map(i => i.id); V.i = Math.max(0, V.list.indexOf(id)); if (!V.list.length) return;
  if (!viewer.children.length) buildViewer();
  V.open = true; V.dirty = false; viewer.classList.remove('off', 'chrome-off'); document.body.classList.add('v-open');
  if (S.edit && innerWidth > 760 && LS.get('info', false)) viewer.classList.add('info'); else viewer.classList.remove('info');
  history.pushState({ viewer: 1 }, ''); V.pushed = true;
  buildFilm(); showCurrent();
}
function closeViewer(fromPop) {
  if (!V.open) return;
  stopShow(); V.open = false; viewer.classList.add('off'); document.body.classList.remove('v-open');
  const m = $('.v-media', viewer); if (m) m.innerHTML = '';
  for (const u of V.urls.values()) if (u.startsWith('blob:')) URL.revokeObjectURL(u);
  V.urls.clear();
  if (!fromPop && V.pushed) { V.pushed = false; history.back(); }
  else { V.pushed = false; if (V.afterClose) { const h = V.afterClose; V.afterClose = null; location.hash = h; } }
  if (V.dirty) { V.dirty = false; render(); }
}
async function showCurrent() {
  const it = cur(); if (!it) return closeViewer();
  V.s = 1; V.x = 0; V.y = 0;
  const box = $('.v-media', viewer), token = ++V.token;
  box.style.transform = ''; box.style.transition = '';
  if (it.type === 'video') {
    box.innerHTML = `<video controls playsinline preload="metadata"></video>`;
    const v = box.firstChild; const th = thumbSrc(it); if (th) v.poster = th;
    const src = await fullSrc(it); if (token !== V.token) return; v.src = src; if (!V.show) v.play().catch(() => { });
  } else {
    box.innerHTML = `<img alt="" draggable="false">`;
    const im = box.firstChild, th = thumbSrc(it);
    if (th) im.src = th;
    im.onload = () => applyT();
    applyT();
    const src = await fullSrc(it); if (token !== V.token) return;
    if (src !== th) { const pre = new Image(); pre.onload = () => { if (token === V.token) im.src = src; }; pre.src = src; }
  }
  updateBars(); renderInfo(); markFilm();
  for (const d of [1, -1]) { const n = S.items.get(V.list[V.i + d]); if (n && n.type === 'image') fullSrc(n).then(u => { new Image().src = u; }); }
}
function nav(d) { const n = V.i + d; if (n < 0 || n >= V.list.length) return; V.i = n; showCurrent(); }
function vActs(it) {
  if (!S.edit) return [];
  if (it.deletedAt) return [['restore', '복원', 'restore'], ['purge', '영구 삭제', 'trash', 1]];
  const a = [['fav', '즐겨찾기', it.fav ? 'heartF' : 'heart', 0, it.fav], ['date', '날짜', 'cal'], ['rotate', '회전', 'rotate'], ['album', '앨범', 'albumAdd']];
  if (S.route.view === 'album') a.push(['cover', '커버로', 'photos']);
  if (navigator.share) a.push(['share', '공유', 'share']);
  a.push(['download', '저장', 'download'], [it.hidden ? 'unhide' : 'hide', it.hidden ? '숨김 해제' : '숨기기', it.hidden ? 'eye' : 'eyeOff'], ['delete', '삭제', 'trash', 1]);
  return a;
}
function updateBars() {
  const it = cur(); if (!it) return;
  const d = new Date(it.date);
  $('#v-name').textContent = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW_KO[d.getDay()]})`;
  $('#v-date').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}` + (S.settings.note ? '  ·  ' + S.settings.note : '');
  $('#v-cnt').textContent = `${pad(V.i + 1, 3)} / ${pad(V.list.length, 3)}`;
  $('#v-acts').innerHTML = vActs(it).map(([k, l, ic, d, on]) => `<button class="va${d ? ' danger' : ''}${on ? ' on' : ''}" data-va="${k}">${ICON[ic]}<span>${l}</span></button>`).join('');
  $('[data-v=prev]', viewer).disabled = V.i <= 0;
  $('[data-v=next]', viewer).disabled = V.i >= V.list.length - 1;
}
function buildFilm() {
  $('#v-film').innerHTML = V.list.map((id, i) => { const it = S.items.get(id); return `<img data-fi="${i}" loading="lazy" src="${thumbSrc(it) || BLANK}" alt="">`; }).join('');
}
function markFilm() {
  const f = $('#v-film'); f.querySelector('.on')?.classList.remove('on');
  const el = f.children[V.i]; if (el) { el.classList.add('on'); f.scrollTo({ left: el.offsetLeft - f.clientWidth / 2 + el.offsetWidth / 2, behavior: 'smooth' }); }
}
function renderInfo() {
  if (!viewer.classList.contains('info')) return;
  const it = cur(); if (!it) return;
  const albums = it.albums.map(id => S.albums.get(id)).filter(Boolean);
  $('#v-info').innerHTML = `<div class="vi-h"><span class="mono">// FILE INFO</span><button class="ib" data-v="info" aria-label="닫기">${ICON.x}</button></div>
  <label class="fld"><span class="mono">NAME</span><input data-f="name" value="${esc(it.name)}"></label>
  <label class="fld"><span class="mono">DATE · TIME</span><input type="datetime-local" data-f="date" value="${toLocalInput(it.date)}"></label>
  <div class="vi-q">${it.origDate && it.origDate !== it.date ? `<button class="chip sm" data-f2="orig">${ICON.restore} 원래 날짜</button>` : ''}<button class="chip sm" data-f2="today">오늘</button><button class="chip sm" data-f2="minus">−1일</button><button class="chip sm" data-f2="plus">+1일</button></div>
  <label class="fld"><span class="mono">MEMO</span><textarea data-f="caption" rows="3" placeholder="메모를 남겨보세요">${esc(it.caption)}</textarea></label>
  <label class="fld"><span class="mono">TAGS</span><input data-f="tags" value="${esc(it.tags.join(', '))}" placeholder="쉼표로 구분 · 검색에 쓰여요"></label>
  <div class="fld"><span class="mono">ALBUMS</span><div class="vi-albums">${albums.map(a => `<span class="achip"><span data-go="${a.id}" style="cursor:pointer">${esc(a.name)}</span><button data-rm="${a.id}" aria-label="앨범에서 빼기">${ICON.x}</button></span>`).join('')}<button class="chip sm" data-va="album">${ICON.plus} 추가</button></div></div>
  <dl class="vi-dl"><dt>RES</dt><dd>${it.w && it.h ? `${it.w} × ${it.h}` : '—'}</dd><dt>SIZE</dt><dd>${it.size ? fmtSize(it.size) : '—'}</dd><dt>TYPE</dt><dd>${esc(it.mime || extOf(it))}</dd>${it.type === 'video' ? `<dt>LENGTH</dt><dd>${fmtDur(it.duration)}</dd>` : ''}<dt>ADDED</dt><dd>${fmtDate(it.addedAt)}</dd>${it.origDate ? `<dt>ORIGINAL</dt><dd>${fmtDate(it.origDate)}</dd>` : ''}<dt>STATUS</dt><dd>${it.published ? '<span class="ok">● 게시됨</span>' : '이 기기에만 저장'}${it.hidden ? ' · 잠금' : ''}${it.deletedAt ? ` · 휴지통 D-${daysLeft(it)}` : ''}</dd></dl>`;
}
function toggleInfo(force) {
  if (!S.edit) return;
  const on = force ?? !viewer.classList.contains('info');
  viewer.classList.toggle('info', on); if (innerWidth > 760) LS.set('info', on);
  renderInfo(); setTimeout(() => applyT(), 320);
}
async function onInfoChange(e) {
  if (!S.edit) return;
  const f = e.target.dataset.f, it = cur(); if (!f || !it) return;
  const v = e.target.value;
  if (f === 'date') { const t = fromLocalInput(v); if (t == null) return; it.date = t; }
  else if (f === 'tags') it.tags = v.split(/[,#]/).map(s => s.trim()).filter(Boolean);
  else if (f === 'name') { if (!v.trim()) return; it.name = v.trim(); }
  else it[f] = v;
  await saveItem(it); V.dirty = true; updateBars(); toast('저장됨', 1200);
}
async function onViewerClick(e) {
  const b = e.target.closest('[data-v]');
  if (b) { const a = b.dataset.v; if (a === 'close') closeViewer(); else if (a === 'prev') nav(-1); else if (a === 'next') nav(1); else if (a === 'info') toggleInfo(); else if (a === 'show') toggleShow(); return; }
  const va = e.target.closest('[data-va]'); if (va) return vAct(va.dataset.va);
  const fi = e.target.closest('[data-fi]'); if (fi) { V.i = +fi.dataset.fi; return showCurrent(); }
  const it = cur(); if (!it) return;
  const f2 = S.edit && e.target.closest('[data-f2]');
  if (f2) {
    const k = f2.dataset.f2, d = new Date(it.date);
    if (k === 'orig') it.date = it.origDate;
    else if (k === 'today') { const n = new Date(); d.setFullYear(n.getFullYear(), n.getMonth(), n.getDate()); it.date = d.getTime(); }
    else { d.setDate(d.getDate() + (k === 'plus' ? 1 : -1)); it.date = d.getTime(); }
    await saveItem(it); V.dirty = true; updateBars(); renderInfo(); return;
  }
  const rm = S.edit && e.target.closest('[data-rm]'); if (rm) { it.albums = it.albums.filter(x => x !== rm.dataset.rm); await saveItem(it); V.dirty = true; renderInfo(); return; }
  const go = e.target.closest('[data-go]'); if (go) { V.afterClose = '#/album/' + go.dataset.go; V.dirty = false; closeViewer(); }
}
function removeCurrent() {
  V.dirty = true; V.list.splice(V.i, 1);
  if (!V.list.length) return closeViewer();
  if (V.i >= V.list.length) V.i = V.list.length - 1;
  buildFilm(); showCurrent();
}
async function vAct(a) {
  const it = cur(); if (!it) return;
  if (!S.edit) return;
  V.dirty = true;
  switch (a) {
    case 'fav': it.fav = !it.fav; await saveItem(it); updateBars(); if (!it.fav && S.route.view === 'favorites') removeCurrent(); break;
    case 'date': toggleInfo(true); setTimeout(() => $('[data-f=date]', viewer)?.focus(), 60); break;
    case 'info': toggleInfo(); break;
    case 'rotate': it.rot = ((it.rot || 0) + 90) % 360; await saveItem(it); applyT(true); break;
    case 'album': { const aid = await albumPicker(); if (aid) { await addToAlbum([it.id], aid); renderInfo(); } break; }
    case 'cover': { const al = S.albums.get(S.route.id); if (al) { al.coverId = it.id; await saveAlbum(al); toast(`'${al.name}' 커버로 지정`); } break; }
    case 'share': await shareOne(it); break;
    case 'download': await downloadOne(it); break;
    case 'hide': it.hidden = true; await saveItem(it); toast('잠금 폴더로 옮겼어요'); removeCurrent(); break;
    case 'unhide': it.hidden = false; await saveItem(it); toast('숨김 해제'); if (S.route.view === 'hidden') removeCurrent(); else updateBars(); break;
    case 'delete': it.deletedAt = Date.now(); await saveItem(it); toast('휴지통으로 이동', 5000, [{ label: '실행 취소', fn: () => restoreItems([it.id]) }]); removeCurrent(); break;
    case 'restore': it.deletedAt = null; await saveItem(it); toast('복원했어요'); removeCurrent(); break;
    case 'purge': if (await confirmBox('이 항목을 영구 삭제할까요?', '영구 삭제', true)) { await purgeItems([it.id]); removeCurrent(); } break;
  }
}
function toggleShow() {
  if (V.show) { stopShow(); viewer.classList.remove('chrome-off'); return; }
  V.show = setInterval(() => { if (V.i < V.list.length - 1) nav(1); else { V.i = 0; showCurrent(); } }, 3500);
  viewer.classList.add('chrome-off', 'showing');
  toast('슬라이드쇼 · 화면을 누르면 멈춰요', 1800);
}
function stopShow() { clearInterval(V.show); V.show = null; viewer.classList.remove('showing'); }

/* ---------------- settings ---------------- */
const guessOwner = () => (location.hostname.match(/^([^.]+)\.github\.io$/i) || [])[1] || '';
const guessRepo = () => { const p = location.pathname.split('/').filter(Boolean)[0]; return guessOwner() ? (p && !/\.html$/.test(p) ? p : `${guessOwner()}.github.io`) : ''; };
async function openSettings() {
  const s = S.settings, g = s.gh;
  let est = null; try { est = await navigator.storage.estimate(); } catch { }
  const body = `<div class="set">
  <section><h4 class="mono">// SITE</h4><div class="g2"><label class="fld"><span class="mono">TITLE</span><input id="st-title" value="${esc(s.title)}" maxlength="24"></label><label class="fld"><span class="mono">ARCHIVE NAME</span><input id="st-arch" value="${esc(s.archive)}" maxlength="30"></label></div><label class="fld"><span class="mono">NOTE · 제목 옆 작은 문구 (비우면 숨김)</span><input id="st-note" value="${esc(s.note)}" maxlength="40"></label></section>
  <section><h4 class="mono">// VIEW</h4><label class="fld"><span class="mono">GRID · <b id="st-cv">${S.cols}</b> COLUMNS · 9칸 이상은 월별로 묶여요</span><input type="range" min="2" max="12" id="st-cols" value="${S.cols}"></label></section>
  <section><h4 class="mono">// ENTRY LOCK</h4><p class="hint">${s.siteLock ? '<b>입장 비밀번호가 걸려 있어요.</b> 사이트에 처음 들어올 때 비밀번호를 물어봐요. 한 번 맞히면 그 기기에서는 다시 묻지 않아요.' : '비밀번호를 걸면 사이트에 처음 들어올 때 잠금 화면이 떠요.'}<br>게시된 사진 파일 주소를 직접 아는 사람까지 막지는 못하는 간단한 잠금이에요.</p><div class="row"><button class="btn" data-s="gate">${ICON.lock}${s.siteLock ? '비밀번호 변경' : '입장 비밀번호 설정'}</button>${s.siteLock ? '<button class="btn" data-s="ungate">잠금 해제</button>' : ''}</div></section>
  <section><h4 class="mono">// LOCKED FOLDER</h4><p class="hint">${s.pinHash ? '<b>PIN이 설정되어 있어요.</b>' : 'PIN이 없으면 누구나 잠금 폴더를 열 수 있어요.'} 이 브라우저에만 적용되는 간단한 잠금이에요.</p><div class="row"><button class="btn" data-s="pin">${ICON.lock}${s.pinHash ? 'PIN 변경' : 'PIN 설정'}</button>${s.pinHash ? '<button class="btn" data-s="unpin">PIN 해제</button>' : ''}</div></section>
  <section><h4 class="mono">// BACKUP</h4><p class="hint">사진은 <b>이 브라우저 안(IndexedDB)</b>에 저장돼요. 브라우저 데이터를 지우거나 기기를 바꾸기 전에 백업하세요.<br>‘웹 게시용’은 숨김·휴지통을 뺀 ZIP이라, 압축을 풀어 저장소에 올리면 그대로 공개 갤러리가 돼요.</p><div class="row"><button class="btn" data-s="export">${ICON.box}전체 백업</button><button class="btn" data-s="export-web">${ICON.globe}웹 게시용 ZIP</button><button class="btn" data-s="import">${ICON.upload}백업 가져오기</button></div></section>
  <section><h4 class="mono">// GITHUB PUBLISH</h4><p class="hint">선택한 사진을 저장소의 <b>media/</b> 폴더와 <b>gallery.json</b>에 올려서 사이트 방문자 누구나 볼 수 있게 해요. 토큰은 이 기기에만 저장돼요.<br>Fine-grained token → 이 저장소만 선택 → <b>Contents: Read and write</b></p>
   <div class="g2"><label class="fld"><span class="mono">OWNER</span><input id="gh-owner" value="${esc(g.owner || guessOwner())}" placeholder="github 아이디"></label><label class="fld"><span class="mono">REPOSITORY</span><input id="gh-repo" value="${esc(g.repo || guessRepo())}" placeholder="저장소 이름"></label><label class="fld"><span class="mono">BRANCH</span><input id="gh-branch" value="${esc(g.branch || 'main')}"></label><label class="fld"><span class="mono">TOKEN</span><input id="gh-token" type="password" value="${esc(g.token)}" placeholder="github_pat_…" autocomplete="off"></label></div>
   <div class="row"><button class="btn" data-s="gh-test">연결 테스트</button><button class="btn" data-s="gh-sync">게시 정보 동기화</button><button class="btn" data-s="gh-all">모든 사진 게시</button></div></section>
  <section><h4 class="mono">// MODE</h4><p class="hint">지금은 <b>관리자 모드</b>예요 (이 기기에서만). 다른 사람들은 사진을 <b>보기만</b> 할 수 있어요.<br>다른 기기에서 관리하려면 주소 끝에 <b>?admin</b>을 붙여서 한 번 열어 주세요.</p><div class="row"><button class="btn" data-s="viewmode">${ICON.eye}방문자 화면으로 보기</button></div></section>
  <section><h4 class="mono">// STORAGE</h4><p class="hint mono">${est ? `USED ${fmtSize(est.usage || 0)} / QUOTA ${fmtSize(est.quota || 0)} · ` : ''}${S.items.size} FILES · ${S.albums.size} ALBUMS</p><div class="row"><button class="btn danger" data-s="wipe">${ICON.trash}이 기기의 모든 데이터 삭제</button></div></section></div>`;
  const collect = w => {
    s.title = ($('#st-title', w).value.trim() || 'GALLERY').toUpperCase();
    s.archive = $('#st-arch', w).value.trim() || '내 보관함';
    s.note = $('#st-note', w).value.trim();
    Object.assign(g, { owner: $('#gh-owner', w).value.trim(), repo: $('#gh-repo', w).value.trim(), branch: $('#gh-branch', w).value.trim() || 'main', token: $('#gh-token', w).value.trim() });
    LS.set('settings', s);
  };
  const r = await modal({ tag: 'SETTINGS', title: '설정' }, body, [{ label: '닫기' }, { label: '저장', value: 'ok', primary: true }], {
    wide: true, noFocus: true, onOpen(w, done) {
      $('#st-cols', w).oninput = e => { $('#st-cv', w).textContent = e.target.value; setCols(+e.target.value); };
      w.addEventListener('click', async e => {
        const b = e.target.closest('[data-s]'); if (!b) return;
        collect(w);
        const k = b.dataset.s;
        if (k === 'gate' || k === 'ungate') {
          let lock = null;
          if (k === 'gate') {
            const p1 = await promptBox('입장 비밀번호', '새 비밀번호 (4자 이상)', '', 'ENTRY LOCK', 'password'); if (p1 == null) return;
            if (p1.length < 4) return toast('4자 이상 입력하세요');
            const p2 = await promptBox('한 번 더 입력', '비밀번호 확인', '', 'ENTRY LOCK', 'password'); if (p2 == null) return;
            if (p1 !== p2) return toast('두 비밀번호가 달라요');
            lock = await makeLock(p1); LS.set('gate', lock.hash);
          }
          s.siteLock = lock; LS.set('settings', s); done('ok');
          if (s.gh.token) { toast(lock ? '비밀번호 설정 · 사이트에 적용하는 중…' : '잠금 해제 · 사이트에 적용하는 중…', 0); publish([], 'publish'); }
          else toast(lock ? '비밀번호를 설정했어요 · 게시하면 방문자에게 적용돼요' : '잠금을 해제했어요', 5000);
          return;
        }
        if (k === 'pin') { const p = await promptBox('PIN 설정', '숫자 4자리 이상', '', 'LOCK', 'password'); if (p && p.length >= 4) { s.pinHash = await sha256(p); LS.set('settings', s); S.unlocked = true; toast('PIN을 설정했어요'); done('ok'); } else if (p != null) toast('4자리 이상 입력하세요'); }
        else if (k === 'unpin') { s.pinHash = ''; LS.set('settings', s); toast('PIN 해제'); done('ok'); }
        else if (k === 'viewmode') { LS.set('edit', false); S.edit = false; exitSelect(); done(null); toast('보기 전용 화면이에요 · 다시 관리하려면 주소에 ?admin', 6000); return; }
        else if (k === 'export') exportBackup(false);
        else if (k === 'export-web') exportBackup(true);
        else if (k === 'import') $('#zipfile').click();
        else if (k === 'gh-test') { try { const j = await ghApi(''); toast(`연결됨 · ${j.full_name}${j.permissions?.push ? '' : ' (쓰기 권한 없음)'}`, 4000); } catch (er) { toast(er.message, 5000); } }
        else if (k === 'gh-sync') { done('ok'); publish([], 'publish'); }
        else if (k === 'gh-all') { done('ok'); publishModal([...S.items.values()].filter(pub).map(i => i.id)); }
        else if (k === 'wipe') {
          if (!await confirmBox('이 기기의 모든 사진과 설정을 지울까요?', '모두 삭제', true, '백업하지 않은 사진은 복구할 수 없어요. 이미 게시한 사진은 저장소에 남아 있어요.')) return;
          DB.db?.close(); indexedDB.deleteDatabase('gallery-archive');
          Object.keys(localStorage).filter(k => k.startsWith('mg.')).forEach(k => localStorage.removeItem(k));
          location.reload();
        }
      });
    }
  });
  if (r.v === 'ok') collect(r.el);
  render();
}
function setCols(n) {
  const old = S.cols; S.cols = clamp(n, 2, 12); LS.set('cols', S.cols);
  document.documentElement.style.setProperty('--cols', S.cols);
  if ((old >= 9) !== (S.cols >= 9) && S.route.view !== 'albums') { renderMedia(); syncSelUI(); }
}

/* ---------------- GitHub publish ---------------- */
function ghCfg() { const g = S.settings.gh; if (!g.owner || !g.repo || !g.token) throw new Error('설정 → GitHub에 아이디·저장소·토큰을 먼저 입력하세요'); return g; }
async function ghApi(path, opt = {}) {
  const g = ghCfg();
  const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}${path ? '/' + path : ''}`, {
    method: opt.method || 'GET', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + g.token, Accept: opt.raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  if (r.status === 404 && opt.allow404) return null;
  if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch { } throw new Error(`GitHub ${r.status}${m ? ' · ' + m : ''}`); }
  if (opt.raw) return r.text();
  return r.status === 204 ? null : r.json();
}
const ghPath = p => p.split('/').map(encodeURIComponent).join('/');
const ghRef = () => `?ref=${encodeURIComponent(S.settings.gh.branch || 'main')}`;
const ghGet = p => ghApi(`contents/${ghPath(p)}${ghRef()}`, { allow404: true });
const ghPut = (p, content, message, sha) => ghApi(`contents/${ghPath(p)}`, { method: 'PUT', body: { message, content, branch: S.settings.gh.branch || 'main', ...(sha ? { sha } : {}) } });
async function ghPutSafe(p, content, message) {
  try { return await ghPut(p, content, message); }
  catch (e) { if (/ 4(09|22)/.test(e.message)) { const f = await ghGet(p); return ghPut(p, content, message, f?.sha); } throw e; }
}
async function ghDel(p, message) { const f = await ghGet(p); if (f?.sha) await ghApi(`contents/${ghPath(p)}`, { method: 'DELETE', body: { message, sha: f.sha, branch: S.settings.gh.branch || 'main' } }); }
const blobB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(b); });
const strB64 = s => { const u = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(bin); };
async function publishModal(ids) {
  let g; try { g = ghCfg(); } catch (e) { toast(e.message, 4000); openSettings(); return; }
  const items = ids.map(id => S.items.get(id)).filter(it => it && pub(it));
  if (!items.length) return toast('게시할 항목이 없어요');
  const n = items.filter(i => i.published).length;
  const r = await modal({ tag: 'GITHUB', title: 'GitHub Pages에 게시' }, `<p class="hint"><b>${items.length}개</b> 항목을 <b>${esc(g.owner)}/${esc(g.repo)}</b> 저장소에 올려요.<br>사이트 주소를 아는 누구나 볼 수 있고, 반영까지 1~2분 정도 걸려요.${n ? `<br>이미 게시된 ${n}개는 정보만 업데이트돼요.` : ''}</p>`,
    [{ label: '취소' }, ...(n ? [{ label: `게시 취소 (${n})`, value: 'un', danger: true }] : []), { label: '게시', value: 'pub', primary: true }]);
  if (r.v) await publish(items.map(i => i.id), r.v === 'un' ? 'unpublish' : 'publish');
}
async function publish(ids, mode) {
  try {
    ghCfg();
    toast('GITHUB · 연결 중…', 0);
    const f = await ghGet('gallery.json');
    let data = { version: 1, items: [], albums: [] }, sha = f?.sha;
    if (f) { const txt = await ghApi(`contents/gallery.json${ghRef()}`, { raw: true }); try { data = JSON.parse(txt); } catch { } }
    const map = new Map((data.items || []).map(e => [e.id, e]));
    const changed = [];
    let i = 0;
    for (const id of ids) {
      const it = S.items.get(id); if (!it) continue;
      toast(`${mode === 'unpublish' ? 'REMOVING' : 'UPLOADING'} ${++i} / ${ids.length}`, 0);
      if (mode === 'unpublish') {
        const e = map.get(id); map.delete(id);
        const hasLocal = !!(await DB.get('files', id));
        if (e?.src) await ghDel(e.src, `gallery: remove ${it.name}`);
        if (e?.thumb) await ghDel(e.thumb, `gallery: remove thumb ${it.name}`);
        it.published = false;
        if (hasLocal) { it.remote = null; it.remoteThumb = null; changed.push(it); }
        else { await purgeItems([id]); }
        continue;
      }
      if (!it.published || !map.has(id)) {
        const b = await DB.get('files', id);
        if (b) {
          const mp = `media/${id}.${extOf(it)}`, tp = `thumbs/${id}.jpg`;
          await ghPutSafe(mp, await blobB64(b), `gallery: add ${it.name}`);
          it.remote = mp;
          if (it.thumb) { await ghPutSafe(tp, await blobB64(it.thumb), `gallery: thumb ${it.name}`); it.remoteThumb = tp; }
        } else if (!it.remote) continue;
        it.published = true;
      }
      changed.push(it);
    }
    // refresh every published entry with current local metadata
    for (const it of S.items.values()) if (it.published && it.remote && pub(it)) map.set(it.id, toEntry(it));
    for (const id of [...map.keys()]) { const it = S.items.get(id); if (S.tomb.has(id) || (it && (!pub(it) || !it.published))) map.delete(id); }
    const items = [...map.values()];
    const used = new Set(items.flatMap(e => e.albums || []));
    const albums = new Map((data.albums || []).filter(a => used.has(a.id)).map(a => [a.id, a]));
    for (const a of S.albums.values()) if (used.has(a.id)) albums.set(a.id, albumEntry(a));
    const out = { version: 1, updatedAt: Date.now(), site: { title: S.settings.title, archive: S.settings.archive, note: S.settings.note, lock: S.settings.siteLock || null }, albums: [...albums.values()], items };
    toast('GITHUB · gallery.json 저장 중…', 0);
    await ghPut('gallery.json', strB64(JSON.stringify(out, null, 1)), `gallery: update (${items.length} files)`, sha);
    for (const it of S.items.values()) if (it.published) { it.syncedAt = it.updatedAt; if (!changed.includes(it)) changed.push(it); }
    await saveItems(changed, false);
    for (const a of S.albums.values()) if (used.has(a.id)) { a.syncedAt = a.updatedAt; await DB.put('albums', a); }
    render();
    toast(mode === 'unpublish' ? '게시 취소 완료' : `게시 완료 · ${items.length}개 공개 중 · 1~2분 후 반영`, 5000);
  } catch (e) { console.error(e); toast('게시 실패 · ' + e.message, 7000); }
}

/* ---------------- remote gallery.json (public view) ---------------- */
async function fetchManifest() {
  try { const r = await fetch('gallery.json', { cache: 'no-cache' }); if (!r.ok) return null; const j = await r.json(); return j && Array.isArray(j.items) ? j : null; } catch { return null; }
}
async function loadRemote(j) {
  if (!j) return false;
  const ids = new Set(j.items.map(e => e.id));
  for (const it of [...S.items.values()]) if (it.fromRemote && !ids.has(it.id)) { S.items.delete(it.id); revokeThumb(it.id); await DB.del('items', it.id); }
  if (j.site && !LS.get('settings', null)) { S.settings.title = j.site.title || S.settings.title; S.settings.archive = j.site.archive || S.settings.archive; if (typeof j.site.note === 'string') S.settings.note = j.site.note; }
  const putI = [], putA = [];
  for (const a of j.albums || []) {
    const l = S.albums.get(a.id);
    if (!l) { const na = { ...a, syncedAt: a.updatedAt || 0 }; S.albums.set(a.id, na); putA.push(na); }
    else if ((a.updatedAt || 0) > (l.syncedAt || 0) && (l.updatedAt || 0) <= (l.syncedAt || 0)) { Object.assign(l, a, { syncedAt: a.updatedAt }); putA.push(l); }
  }
  for (const e of j.items) {
    if (!e.id || !e.src || S.tomb.has(e.id)) continue;
    const l = S.items.get(e.id);
    if (!l) {
      const it = normalize({}); META_KEYS.forEach(k => { if (e[k] !== undefined) it[k] = e[k]; });
      it.remote = e.src; it.remoteThumb = e.thumb || null; it.published = true; it.fromRemote = true; it.origDate = it.date;
      it.updatedAt = it.syncedAt = e.updatedAt || 0; normalize(it);
      S.items.set(it.id, it); putI.push(it);
    } else if (l.published && (e.updatedAt || 0) > (l.syncedAt || 0) && (l.updatedAt || 0) <= (l.syncedAt || 0)) {
      META_KEYS.forEach(k => { if (e[k] !== undefined) l[k] = e[k]; });
      l.remote = e.src; l.remoteThumb = e.thumb || l.remoteThumb; l.updatedAt = l.syncedAt = e.updatedAt || 0;
      putI.push(l);
    }
  }
  if (putA.length) await DB.putMany('albums', putA);
  if (putI.length) await DB.putMany('items', putI);
  if (putA.length || putI.length) render();
  return true;
}

/* ---------------- routing ---------------- */
function parseRoute() {
  const p = location.hash.replace(/^#\/?/, '').split('/');
  const view = p[0] || 'photos';
  return { view: VIEWS[view] || view === 'album' ? view : 'photos', id: p[1] ? decodeURIComponent(p.slice(1).join('/')) : null };
}
addEventListener('hashchange', () => {
  if (V.open) closeViewer(true);
  const nr = parseRoute(); if (nr.view !== 'hidden') S.unlocked = false;
  S.route = nr; exitSelect(); closePop(); document.body.classList.remove('rail-open');
  if (nr.view !== 'search') $('#q').value = '';
  render(); scrollTo(0, 0);
});
addEventListener('popstate', () => {
  if (V.open) closeViewer(true);
  else if (V.afterClose) { const h = V.afterClose; V.afterClose = null; location.hash = h; }
});

/* ---------------- shell & global events ---------------- */
function renderShell() {
  $('[data-top=menu]').innerHTML = ICON.menu;
  $('.s-ic').innerHTML = ICON.search;
  $('[data-top=select]').innerHTML = ICON.select;
  $('[data-top=upload]').innerHTML = ICON.upload;
  $('[data-top=more]').innerHTML = ICON.more;
  $('[data-top=cancel]').innerHTML = ICON.x;
  document.documentElement.style.setProperty('--cols', S.cols);
}
function moreMenu(anchor) {
  const v = S.route.view, media = v !== 'albums';
  const items = [{ head: 'VIEW' }];
  if (media && S.edit) items.push({ label: '선택', icon: ICON.select, fn: enterSelect });
  if (media) items.push({ label: '슬라이드쇼', icon: ICON.slides, fn: () => { if (S.list.length) { openViewer(S.list[0].id); toggleShow(); } } });
  items.push({ label: '그리드 크게', icon: ICON.zoomIn, fn: () => setCols(S.cols - 1) }, { label: '그리드 작게', icon: ICON.zoomOut, fn: () => setCols(S.cols + 1) });
  if (media) items.push({ label: S.layout === 'ratio' ? '정사각형으로 보기' : '원본 비율로 보기', icon: ICON.grid, fn: () => { S.layout = S.layout === 'ratio' ? 'square' : 'ratio'; LS.set('layout', S.layout); render(); } });
  if (media && !['recent', 'trash'].includes(v)) { items.push('-', { head: 'SORT' }); for (const [k, [l]] of Object.entries(SORTS)) items.push({ label: l, on: S.sort === k, fn: () => { S.sort = k; LS.set('sort', k); render(); } }); }
  if (S.edit) items.push('-', { label: '새 앨범', icon: ICON.albumAdd, fn: ACT['new-album'] }, { label: '백업 내보내기', icon: ICON.box, fn: () => exportBackup(false) }, { label: '설정', icon: ICON.gear, fn: openSettings });
  popMenu(anchor, items);
}
function bindEvents() {
  $('#top').addEventListener('click', e => {
    const b = e.target.closest('[data-top]'); if (!b) return;
    const k = b.dataset.top;
    if (k === 'menu') document.body.classList.add('rail-open');
    else if (k === 'upload') $('#file').click();
    else if (k === 'more') moreMenu(b);
    else if (k === 'select') { if (S.route.view === 'albums') location.hash = '#/photos'; setTimeout(enterSelect); }
    else if (k === 'cancel') exitSelect();
    else if (k === 'all') selectAll();
  });
  const railClick = e => {
    const b = e.target.closest('[data-rail]');
    if (!b) { if (e.target.closest('a')) document.body.classList.remove('rail-open'); return; }
    const k = b.dataset.rail;
    if (k === 'toggle') document.body.classList.toggle('rail-open');
    else if (k === 'upload') { document.body.classList.remove('rail-open'); $('#file').click(); }
    else if (k === 'settings') { document.body.classList.remove('rail-open'); openSettings(); }
  };
  $('#rail').addEventListener('click', railClick);
  $('#bnav').addEventListener('click', railClick);
  $('#scrim').onclick = () => document.body.classList.remove('rail-open');
  $('#selbar').addEventListener('click', e => { const b = e.target.closest('[data-sel]'); if (b) doSel(b.dataset.sel); });
  $('#file').onchange = e => { if (!S.edit) return; const f = [...e.target.files]; e.target.value = ''; if (f.length) importFiles(f); };
  $('#zipfile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importZip(f); };

  // search
  let qt;
  $('#q').addEventListener('input', e => {
    clearTimeout(qt);
    qt = setTimeout(() => {
      const q = e.target.value.trim();
      if (!q) { if (S.route.view === 'search') location.hash = '#/photos'; return; }
      if (S.route.view !== 'search') { history.pushState(null, '', '#/search/' + encodeURIComponent(q)); }
      else history.replaceState(null, '', '#/search/' + encodeURIComponent(q));
      S.route = { view: 'search', id: q }; exitSelect(); render();
    }, 180);
  });
  $('#q').addEventListener('keydown', e => { if (e.key === 'Escape') { e.target.value = ''; e.target.blur(); if (S.route.view === 'search') location.hash = '#/photos'; } });

  // main: tiles
  main.addEventListener('click', e => {
    const tile = e.target.closest('.tile');
    if (tile) {
      if (Date.now() - S.suppressAt < 650) return;
      const id = tile.dataset.id;
      if (S.edit && (S.selecting || e.target.closest('.chk') || e.ctrlKey || e.metaKey)) toggleSel(id, e.shiftKey);
      else openViewer(id);
      return;
    }
    const g = e.target.closest('.grp-chk'); if (g) return toggleGroup(g.dataset.grp);
    const a = e.target.closest('[data-act]'); if (a) { e.preventDefault(); ACT[a.dataset.act]?.(); }
  });
  let lp = null, lpt = 'mouse';
  main.addEventListener('pointerdown', e => {
    lpt = e.pointerType; if (lp) { clearTimeout(lp.t); lp = null; }
    const t = e.target.closest('.tile'); if (!t || e.button > 0 || !e.isPrimary || !S.edit) return;
    lp = { x: e.clientX, y: e.clientY, t: setTimeout(() => { lp = null; S.suppressAt = Date.now(); toggleSel(t.dataset.id); navigator.vibrate?.(12); }, 430) };
  });
  main.addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) { clearTimeout(lp.t); lp = null; } });
  ['pointerup', 'pointercancel'].forEach(ev => main.addEventListener(ev, () => { if (lp) { clearTimeout(lp.t); lp = null; } }));
  // visitors: no right-click / long-press "save image"
  document.addEventListener('contextmenu', e => { if (!S.edit && e.target.closest?.('img')) e.preventDefault(); });
  document.addEventListener('dragstart', e => { if (!S.edit && e.target.tagName === 'IMG') e.preventDefault(); });
  main.addEventListener('contextmenu', e => { const t = e.target.closest('.tile'); if (!t || !S.edit) return; e.preventDefault(); if (lpt === 'mouse') toggleSel(t.dataset.id); });
  // pinch / ctrl+wheel to change grid size
  let gp = null; const td = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  main.addEventListener('touchstart', e => { if (e.touches.length === 2) { gp = { d: td(e.touches), cols: S.cols }; if (lp) { clearTimeout(lp.t); lp = null; } } }, { passive: true });
  main.addEventListener('touchmove', e => { if (gp && e.touches.length === 2) { const nc = clamp(Math.round(gp.cols / (td(e.touches) / gp.d)), 2, 12); if (nc !== S.cols) setCols(nc); } }, { passive: true });
  main.addEventListener('touchend', e => { if (e.touches.length < 2) gp = null; });
  addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey) || V.open || !main.contains(e.target)) return; e.preventDefault(); setCols(S.cols + (e.deltaY > 0 ? 1 : -1)); }, { passive: false });

  // keyboard
  document.addEventListener('keydown', e => {
    if (e.target.matches('input,textarea,select') || $('#modal-root').children.length) return;
    if (V.open) {
      const k = e.key;
      if (k === 'ArrowLeft') nav(-1); else if (k === 'ArrowRight') nav(1);
      else if (k === 'Escape') closeViewer();
      else if (k === 'f' || k === 'F') vAct('fav');
      else if (k === 'i' || k === 'I') toggleInfo();
      else if (k === 'r' || k === 'R') vAct('rotate');
      else if (k === 'Delete') vAct('delete');
      else if (k === ' ') { e.preventDefault(); toggleShow(); }
      else if (k === '+' || k === '=') zoomAt(V.s * 1.5, innerWidth / 2, innerHeight / 2, true);
      else if (k === '-') zoomAt(V.s / 1.5, innerWidth / 2, innerHeight / 2, true);
      return;
    }
    if (e.key === 'Escape') { if (S.selecting) exitSelect(); document.body.classList.remove('rail-open'); closePop(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === 'a' && S.list.length && S.edit) { e.preventDefault(); enterSelect(); selectAll(); }
    else if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
    else if (e.key === 'Delete' && S.selecting && S.sel.size) doSel(S.route.view === 'trash' ? 'purge' : 'delete');
  });

  // drag & drop / paste
  let dd = 0;
  const hasFiles = e => S.edit && [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dd++; document.body.classList.add('dragging'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--dd <= 0) { dd = 0; document.body.classList.remove('dragging'); } });
  addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); dd = 0; document.body.classList.remove('dragging'); importFiles(e.dataTransfer.files); });
  addEventListener('paste', e => { if (!S.edit || e.target.matches?.('input,textarea')) return; const f = [...(e.clipboardData?.files || [])]; if (f.length) importFiles(f); });

  // scroll progress
  addEventListener('scroll', () => { const h = document.documentElement.scrollHeight - innerHeight; $('#progress').style.width = (h > 0 ? scrollY / h * 100 : 0) + '%'; }, { passive: true });
}

/* ---------------- init ---------------- */
async function init() {
  renderShell(); bindEvents();
  S.route = parseRoute();
  if (S.route.view === 'search') $('#q').value = S.route.id || '';
  try {
    await DB.open();
    const [items, albums, tomb] = await Promise.all([DB.all('items'), DB.all('albums'), DB.get('meta', 'tomb')]);
    items.forEach(it => S.items.set(it.id, normalize(it)));
    albums.forEach(a => S.albums.set(a.id, a));
    S.tomb = new Set(tomb || []);
    await purgeOld();
  } catch (e) { console.error(e); toast('브라우저 저장소를 열 수 없어요 (사생활 보호 모드?)', 6000); }
  // ?admin / ?view — also accepted anywhere in the address (e.g. after #)
  const href = location.search + location.hash;
  const wantAdmin = /[?&#/]admin\b/.test(href), wantView = /[?&#/]view\b/.test(href);
  if (wantAdmin || wantView) {
    LS.set('edit', wantAdmin);
    const h = location.hash.replace(/[?&]?(admin|view)\b.*$/, '').replace(/^#\/?(admin|view)$/, '');
    history.replaceState(null, '', location.pathname + (h && h !== '#' ? h : ''));
    S.route = parseRoute();
    if (wantAdmin) setTimeout(() => toast('관리자 모드 · 이 기기에서만 켜져요', 4000), 300);
  }
  const manifest = await fetchManifest();
  if (manifest?.site && 'lock' in manifest.site && S.settings.siteLock === undefined) S.settings.siteLock = manifest.site.lock;
  const lock = S.settings.siteLock;
  if (lock?.hash && LS.get('gate', null) !== lock.hash) await gate(lock);
  document.body.classList.remove('booting');
  const own = () => [...S.items.values()].some(it => !it.fromRemote) || !!S.settings.gh.token;
  const saved = LS.get('edit', null);
  S.edit = saved ?? own();
  render();
  const found = await loadRemote(manifest);
  S.loading = false;
  if (saved === null) S.edit = own() || !found;
  render();
  updateStorage();
}
init();
