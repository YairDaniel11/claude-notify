// ==UserScript==
// @name         שליחה מאוחר יותר - פורומי נודביבי
// @namespace    nodebb-later
// @version      1.0
// @description  תזמון נושאים ותגובות בפורום, עם רשימת ממתינים
// @match        https://mitmachim.top/*
// @match        https://otzaria.org/forum*
// @match        https://diy-il.forum/*
// @run-at       document-idle
// @noframes
// @grant        none
// @downloadURL  https://raw.githubusercontent.com/YairDaniel11/claude-notify/nodebb-later/later.user.js
// @updateURL    https://raw.githubusercontent.com/YairDaniel11/claude-notify/nodebb-later/later.user.js
// ==/UserScript==

// אותו קובץ משמש גם כסקריפט טמפרמונקי וגם כקובץ היחיד של התוסף.
(() => {
'use strict';
const MIN = 60e3;
const LATE = 120 * MIN; // איחור גדול מזה: לא שולחים בלי לשאול

/* ---------- מחסן: כל שינוי הוא פעולה אחת שלמה, גם בין לשוניות ---------- */
let opened;
const db = () => opened || (opened = new Promise((ok, no) => {
  const r = indexedDB.open('nodebb-later', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('jobs', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { opened = null; no(r.error); };
}));
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction('jobs', mode);
    let out;
    fn(t.objectStore('jobs'), v => { out = v; });
    t.oncomplete = () => ok(out);
    t.onerror = t.onabort = () => no(t.error);
  });
};
const all = base => tx('readonly', (s, ret) => {
  s.getAll().onsuccess = e => ret(e.target.result.filter(j => !base || j.base === base));
});
// fn מחזירה רשומה חדשה, null למחיקה, או undefined כשאין מה לשנות
const change = (base, id, fn) => tx('readwrite', (s, ret) => {
  s.get(id).onsuccess = e => {
    const j = e.target.result;
    const n = j && j.base === base ? fn(j) : undefined;
    if (n === undefined) return ret(false);
    if (n === null) s.delete(id); else s.put(n);
    ret(n || true);
  };
});
const busy = j => j.state === 'sending' && j.lease > Date.now();

/* ---------- שליחה ---------- */
let tell = () => {};
const getJson = async url => {
  const r = await fetch(url, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(25e3) });
  if (!r.ok) throw new Error('http ' + r.status);
  return r.json();
};

// האם הפוסט כבר נמצא בפורום? פוסט, false, או null כשאי אפשר לדעת
async function find(job) {
  try {
    const list = await getJson(`${job.base}/api/user/${encodeURIComponent(job.slug)}/posts`);
    const near = list.posts.filter(p => p.timestamp > job.tried - 10 * MIN &&
      (!job.data.tid || String(p.tid) === String(job.data.tid))).slice(0, 8);
    for (const p of near) {
      const raw = await getJson(`${job.base}/api/v3/posts/${p.pid}/raw`);
      if (raw.response.content.trim() === job.data.content.trim()) return p;
    }
    return false;
  } catch (e) { return null; }
}

// מחזירה true אם באמת פנינו לפורום לשליחה
async function run(base, id, manual) {
  const now = Date.now();
  let was;
  const job = await change(base, id, j => {
    was = j.state;
    if (busy(j) || j.state === 'sent') return;
    if (!manual) {
      if (j.state !== 'sending' && (j.state !== 'wait' || j.at > now || j.hold > now)) return;
      if (j.state === 'wait' && now - j.at > LATE) return { ...j, state: 'late', note: '' };
    }
    return { ...j, state: 'sending', lease: now + 3 * MIN + Math.random() };
  });
  if (!job) return false;
  if (job.state === 'late') { tell(job); return false; }

  // רק מי שתפס את הרשומה רשאי לעדכן אותה
  const put = p => change(base, id, j => (j.lease === job.lease ? { ...j, lease: 0, ...p } : undefined));
  const end = async p => { const j = await put(p); if (j) tell(j); };
  const back = was === 'sending' ? (job.tried ? 'sending' : 'wait') : was;

  let cfg;
  try { cfg = await getJson(base + '/api/config'); } catch (e) { /* אין חיבור */ }
  if (!cfg || !cfg.csrf_token) { await put({ state: back, note: 'אין חיבור לפורום' }); return false; }
  if (Number(cfg.uid) !== Number(job.uid)) {
    await put({ state: back, note: cfg.uid > 0 ? 'מחובר עכשיו חשבון אחר' : 'צריך להתחבר לפורום' });
    return false;
  }

  const sent = (url, note) => end({ state: 'sent', url, note: note || '', sentAt: Date.now(), data: null });
  const doubt = () => end({ state: 'unknown', note: '' });
  if (job.tried) { // ניסיון קודם נקטע: קודם בודקים אם הגיע
    const p = await find(job);
    if (p) { await sent(`${base}/post/${p.pid}`); return false; }
    if (p === null) { await put({ state: back, note: 'לא הצלחתי לבדוק אם כבר נשלח' }); return false; }
    if (!(manual && was === 'unknown')) { await doubt(); return false; }
  }

  // נרשם לפני השליחה, כדי שניסיון שנקטע לא יישלח פעמיים
  const mine = await change(base, id, j =>
    (j.lease === job.lease && j.lease - Date.now() > 90e3 ? { ...j, tried: Date.now() } : undefined));
  if (!mine) return false;
  let res, body;
  try {
    res = await fetch(base + '/api/v3' + job.route, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json; charset=utf-8', 'x-csrf-token': cfg.csrf_token },
      body: JSON.stringify(job.data),
      signal: AbortSignal.timeout(MIN),
    });
    body = await res.json();
  } catch (e) { body = null; }
  const r = body && body.response;
  if (res && res.ok && r && (r.pid || r.tid || r.queued)) {
    if (r.queued) await sent('', 'ממתין לאישור מנהל');
    else await sent(base + (job.data.tid ? `/post/${r.pid}` : `/topic/${r.slug || r.tid}`));
  } else if (res && res.status >= 400 && res.status < 500 && body && body.status) {
    // הפורום סירב, ובוודאות לא נשלח. ניסיון נוסף אחד אחרי 3 דקות
    const note = body.status.message || 'הפורום סירב';
    if (!manual && !job.again) await put({ state: 'wait', tried: 0, again: 1, hold: Date.now() + 3 * MIN, note });
    else await end({ state: 'failed', tried: 0, note });
  } else {
    await new Promise(f => setTimeout(f, 4000));
    const p = await find(mine);
    if (p) await sent(`${base}/post/${p.pid}`); else await doubt();
  }
  return true;
}

async function tick(base) {
  const now = Date.now();
  const jobs = await all(base);
  for (const j of jobs) {
    if (j.state === 'sent' && now - j.sentAt > 48 * 60 * MIN) await change(j.base, j.id, () => null);
  }
  const due = jobs.filter(j => j.state === 'sending' || (j.state === 'wait' && j.at <= now)).sort((a, b) => a.at - b.at);
  const did = new Set(); // לכל היותר פוסט אחד לכל פורום בכל סיבוב
  for (const j of due) if (!did.has(j.base) && await run(j.base, j.id)) did.add(j.base);
}

const ops = {
  list: base => all(base),
  add: (base, job) => tx('readwrite', (s, ret) => { s.put({ ...job, base }); ret(true); }),
  edit: (base, id, p) => change(base, id, j => (busy(j) || j.state === 'sent' ? undefined : {
    ...j, at: p.at, title: p.title, state: 'wait', note: '', tried: 0, again: 0, hold: 0,
    data: { ...j.data, content: p.content, ...(j.data.tid ? {} : { title: p.title }) },
  })),
  del: (base, id) => change(base, id, j => (busy(j) ? undefined : null)),
  now: async (base, id) => { await run(base, id, true); return true; },
};
const said = j => ({
  sent: ['נשלח', j.note], failed: ['השליחה נכשלה', j.note], late: ['השעה עברה ולא נשלח', 'פתח את רשימת הממתינים'],
  unknown: ['לא ברור אם נשלח', 'בדוק בפורום'],
}[j.state]);

/* ---------- תוסף: רקע ---------- */
if (typeof document === 'undefined') {
  const ICON = 'data:image/svg+xml,';
  const arm = async () => {
    const jobs = (await all()).filter(j => j.state === 'wait' || j.state === 'sending');
    if (!jobs.length) return chrome.alarms.clear('later');
    const next = Math.min(...jobs.map(j => j.at));
    return chrome.alarms.create('later', { when: Math.max(Date.now() + 30e3, next), periodInMinutes: 1 });
  };
  const png = async () => {
    const c = new OffscreenCanvas(96, 96), g = c.getContext('2d');
    g.fillStyle = '#2a7ab8'; g.beginPath(); g.arc(48, 48, 46, 0, 7); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); g.moveTo(48, 22); g.lineTo(48, 50); g.lineTo(66, 60); g.stroke();
    const b = new Uint8Array(await (await c.convertToBlob()).arrayBuffer());
    return 'data:image/png;base64,' + btoa(String.fromCharCode(...b));
  };
  tell = async j => {
    const [title, more] = said(j);
    chrome.notifications.create(j.url || j.base + '/#' + j.id, { type: 'basic', iconUrl: await png().catch(() => ICON), title, message: j.title + (more ? '\n' + more : '') });
  };
  chrome.notifications.onClicked.addListener(url => { chrome.tabs.create({ url }); chrome.notifications.clear(url); });
  let going = false;
  const go = async () => { if (going) return; going = true; try { await tick(); } finally { going = false; await arm(); } };
  chrome.alarms.onAlarm.addListener(go);
  chrome.runtime.onStartup.addListener(go);
  chrome.runtime.onInstalled.addListener(go);
  chrome.runtime.onMessage.addListener((m, from, answer) => {
    if (from.id !== chrome.runtime.id || !Object.hasOwn(ops, m.op) || new URL(m.base).origin !== new URL(from.url).origin) return;
    ops[m.op](m.base, ...m.args).then(async ok => { if (m.op !== 'list') await arm(); answer({ ok }); }, e => answer({ err: String(e) }));
    return true;
  });
  return;
}

/* ---------- תוסף: גשר בין הדף לרקע ---------- */
if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id && chrome.runtime.getManifest) {
  document.documentElement.dataset.nbLater = 'ext';
  addEventListener('message', async e => {
    if (e.source !== window || !e.data || e.data.nbLater !== 'ask') return;
    let r;
    try { r = await chrome.runtime.sendMessage({ op: e.data.op, base: e.data.base, args: e.data.args }); } catch (x) { r = { err: 'התוסף עודכן. רענן את הדף' }; }
    postMessage({ nbLater: 'answer', n: e.data.n, r: r || { err: 'אין תשובה מהתוסף' } }, location.origin);
  });
  return;
}

/* ---------- הדף ---------- */
if (window.__nbLater) return;
window.__nbLater = true;
let tries = 0;
const boot = setInterval(() => {
  if (window.config && window.app && app.user && app.require && window.jQuery && window.ajaxify) { clearInterval(boot); page(); } else if (++tries > 120) clearInterval(boot);
}, 500);

function page() {
  const base = location.origin + (config.relative_path || '');
  const ext = document.documentElement.dataset.nbLater === 'ext';
  const waits = new Map();
  let n = 0;
  if (ext) {
    addEventListener('message', e => {
      if (e.source !== window || !e.data || e.data.nbLater !== 'answer') return;
      const w = waits.get(e.data.n); waits.delete(e.data.n);
      if (w) { if (e.data.r.err) w[1](new Error(e.data.r.err)); else w[0](e.data.r.ok); }
    });
  }
  const be = (op, ...args) => (!ext ? ops[op](base, ...args) : new Promise((ok, no) => {
    waits.set(++n, [ok, no]);
    postMessage({ nbLater: 'ask', n, op, base, args }, location.origin);
  }));

  /* ----- תצוגה ----- */
  const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
  const host = h('div', { id: 'nb-later' });
  const root = host.attachShadow({ mode: 'open' });
  root.append(h('style', { textContent: `
    :host{all:initial}*{box-sizing:border-box;font-family:inherit}
    .side,dialog,.toast{font:15px/1.5 Arial,sans-serif;direction:rtl;color:#222}
    .side{position:fixed;left:0;top:42%;z-index:1020;border:0;border-radius:0 8px 8px 0;background:#2a7ab8;color:#fff;padding:10px 7px;cursor:pointer;writing-mode:vertical-rl;font-size:14px}
    .side.warn{background:#b3362b}
    dialog{border:0;border-radius:10px;padding:18px;width:min(520px,94vw);max-height:86vh;overflow:auto;background:#fff;box-shadow:0 8px 40px #0006}
    dialog::backdrop{background:#0006}
    h2{font-size:18px;margin:0 0 12px}
    .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;align-items:center}
    dialog button{border:1px solid #bbb;border-radius:6px;background:#f4f4f4;color:#222;padding:6px 12px;font-size:14px;cursor:pointer}
    dialog button.main{background:#2a7ab8;border-color:#2a7ab8;color:#fff}
    button:disabled{opacity:.5}
    .job{border-top:1px solid #ddd;padding:12px 0}.job b{display:block;overflow-wrap:anywhere}
    .text{color:#555;white-space:pre-wrap;overflow-wrap:anywhere;max-height:4.5em;overflow:hidden}
    .bad{color:#b3362b}.good{color:#1d7a3a}
    input,textarea{width:100%;border:1px solid #bbb;border-radius:6px;padding:8px;font-size:15px;background:#fff;color:#222;margin-top:8px}
    input[type=datetime-local]{width:auto}textarea{min-height:200px;resize:vertical}a{color:#2a7ab8}
    .toast{position:fixed;bottom:24px;left:24px;z-index:99999;background:#222;color:#fff;border-radius:8px;padding:12px 18px;max-width:80vw}
  ` }));
  for (const k of ['keydown', 'keyup', 'keypress']) host.addEventListener(k, e => e.stopPropagation());
  document.body.append(host);
  const side = h('button', { className: 'side', type: 'button', onclick: () => showList() });
  root.append(side);

  const toast = (text, ms = 7000) => {
    root.querySelectorAll('.toast').forEach(t => t.remove());
    const t = h('div', { className: 'toast', textContent: text });
    t.setAttribute('role', 'status');
    root.append(t); setTimeout(() => t.remove(), ms);
  };
  const plain = s => new DOMParser().parseFromString(String(s || ''), 'text/html').documentElement.textContent;
  const day = d => new Date(d).setHours(0, 0, 0, 0);
  const when = t => {
    const gap = Math.round((day(t) - day(Date.now())) / 864e5);
    const d = new Date(t);
    const name = { 0: 'היום', 1: 'מחר', '-1': 'אתמול' }[gap] || d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric' });
    return `${name} ב-${d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
  };
  const local = t => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const dialog = () => { const d = h('dialog', { onclose: () => d.remove() }); root.append(d); return d; };
  const timeBox = t => h('input', { type: 'datetime-local', value: local(t), min: local(Date.now()), ariaLabel: 'תאריך ושעה' });
  const readTime = box => {
    const t = new Date(box.value).getTime();
    if (t > Date.now()) return t;
    toast('צריך לבחור שעה שעוד לא עברה'); return 0;
  };

  function askTime(done) {
    if (!(app.user.uid > 0)) return toast('צריך להתחבר לפורום כדי לתזמן');
    const d = dialog();
    const pick = t => { d.close(); done(t); };
    const quick = [8, 10, 13, 20].map(hour => { const x = new Date(); x.setHours(hour, 0, 0, 0); if (x <= Date.now()) x.setDate(x.getDate() + 1); return +x; }).sort((a, b) => a - b);
    const box = timeBox(quick[0]);
    d.append(h('h2', { textContent: 'מתי לשלוח?' }),
      h('div', { className: 'row' }, ...quick.map(t => h('button', { type: 'button', textContent: when(t), onclick: () => pick(t) }))),
      h('div', { className: 'row' }, box, h('button', { type: 'button', className: 'main', textContent: 'תזמון', onclick: () => { const t = readTime(box); if (t) pick(t); } }),
        h('button', { type: 'button', textContent: 'חזרה', onclick: () => d.close() })));
    d.showModal();
  }

  const save = async (route, data, title, at) => {
    const { timestamp, ...rest } = data; // השעה שלנו קובעת
    await be('add', { id: crypto.randomUUID(), uid: app.user.uid, slug: app.user.userslug, route, data: rest, title, at, state: 'wait' });
    toast(`נשמר. יישלח ${when(at)}${ext ? '. השאר את הדפדפן פתוח' : '. השאר את הלשונית הזאת פתוחה'}`);
    if (!ext && window.Notification && Notification.permission === 'default') Notification.requestPermission();
    refresh();
  };

  /* ----- רשימת הממתינים ----- */
  const mineOnly = async () => (await be('list')).filter(j => Number(j.uid) === Number(app.user.uid)).sort((a, b) => a.at - b.at);
  let panel, awake;
  async function refresh() {
    let jobs;
    try { jobs = await mineOnly(); } catch (e) { return; }
    const open = jobs.filter(j => j.state !== 'sent');
    side.textContent = open.length ? `ממתינים (${open.length})` : 'ממתינים';
    side.classList.toggle('warn', open.some(j => ['failed', 'late', 'unknown'].includes(j.state)));
    if (panel && panel.isConnected && !panel.editing && panel.key !== JSON.stringify(jobs)) draw(jobs);
    // מבקש מהדפדפן לא להרדים את הלשונית כל עוד יש ממתינים
    if (!ext && navigator.locks) {
      if (open.length && !awake) navigator.locks.request('nb-later-' + crypto.randomUUID(), () => new Promise(f => { awake = f; }));
      else if (!open.length && awake) { awake(); awake = null; }
    }
  }
  async function showList() {
    panel = dialog(); panel.showModal();
    try { draw(await mineOnly()); } catch (e) { panel.append(e.message); }
  }
  function draw(jobs) {
    const p = panel;
    p.editing = false; p.key = JSON.stringify(jobs);
    const act = (text, fn, cls) => h('button', { type: 'button', textContent: text, className: cls || '', onclick: async e => {
      const b = e.currentTarget;
      b.disabled = true;
      try { await fn(b); } catch (x) { toast(x.message); }
      b.disabled = false;
    } });
    const line = j => {
      const state = { wait: j.at > Date.now() ? 'יישלח ' + when(j.at) : 'ממתין לשליחה', sending: 'בשליחה', sent: 'נשלח ' + when(j.sentAt || j.at), failed: 'לא נשלח', late: `לא נשלח. השעה עברה (${when(j.at)})`, unknown: 'לא ברור אם נשלח. בדוק בפורום לפני שליחה נוספת' }[j.state];
      const box = h('div', { className: 'job' }, h('b', { textContent: (j.route === '/topics' ? 'נושא: ' : 'תגובה ב: ') + j.title }),
        h('div', { className: { sent: 'good', failed: 'bad', late: 'bad', unknown: 'bad' }[j.state] || '', textContent: state + (j.note ? ` (${j.note})` : '') }),
        j.data && h('div', { className: 'text', textContent: j.data.content }));
      const row = h('div', { className: 'row' });
      if (j.state === 'sent') {
        if (j.url) row.append(h('a', { href: j.url, textContent: 'פתיחה' }));
        row.append(act('הסרה מהרשימה', async () => { await be('del', j.id); await refresh(); }));
      } else if (!busy(j)) {
        row.append(act('עריכה ושינוי שעה', () => edit(j)), act('שליחה עכשיו', async b => { b.textContent = 'שולח'; await be('now', j.id); await refresh(); }),
          act('ביטול', async b => {
            if (!b.sure) { b.sure = true; b.textContent = 'לבטל ולמחוק את הטקסט?'; return; }
            if (!await be('del', j.id)) toast('כבר בשליחה, אי אפשר לבטל');
            await refresh();
          }));
      }
      box.append(row); return box;
    };
    p.replaceChildren(h('h2', { textContent: 'ממתינים לשליחה' }), ...(jobs.length ? jobs.map(line) : [h('div', { textContent: 'אין פוסטים ממתינים.' })]),
      h('div', { className: 'row' }, h('button', { type: 'button', textContent: 'סגירה', onclick: () => p.close() })));
  }
  function edit(j) {
    const p = panel; p.editing = true; p.key = '';
    const isTopic = j.route === '/topics';
    const title = h('input', { value: j.title, ariaLabel: 'כותרת' });
    const text = h('textarea', { value: j.data.content, dir: 'auto', ariaLabel: 'תוכן' });
    const box = timeBox(Math.max(j.at, Date.now() + 5 * MIN));
    p.replaceChildren(h('h2', { textContent: isTopic ? 'עריכת נושא' : 'עריכת תגובה ב: ' + j.title }), isTopic ? title : null, text, h('div', { className: 'row' }, box,
      h('button', { type: 'button', className: 'main', textContent: 'שמירה', onclick: async () => {
        const at = readTime(box);
        if (!at) return;
        if (!text.value.trim() || !title.value.trim()) return toast('הכותרת או התוכן ריקים');
        try {
          if (!await be('edit', j.id, { at, title: title.value.trim(), content: text.value })) return toast('הפוסט כבר נשלח או בשליחה, והשינוי לא נשמר');
          toast('נשמר. יישלח ' + when(at)); p.editing = false; await refresh();
        } catch (e) { toast(e.message); }
      } }), h('button', { type: 'button', textContent: 'חזרה', onclick: () => { p.editing = false; refresh(); } })));
  }

  /* ----- חיבור לעורך: לוחצים "שליחה" בשביל המשתמש, ותופסים את הבקשה לפני שהיא יוצאת ----- */
  let armed = null; // { uuid, take }
  const grab = (url, method, body) => {
    if (!armed || !/^post$/i.test(method || '')) return null;
    const m = new URL(url, location.href).pathname.match(/\/api\/v3(\/topics(?:\/[^/]+)?)$/);
    if (!m) return null;
    let data;
    try { data = JSON.parse(body); } catch (e) { return Promise.reject(new Error('התזמון נכשל, ודבר לא נשלח')); }
    if (data.uuid && data.uuid !== armed.uuid) return null;
    const { take } = armed; armed = null;
    return take(m[1], data);
  };
  const realFetch = window.fetch;
  window.fetch = function (u, o) { return (armed && o && grab(String((u && u.url) || u), o.method, o.body)) || realFetch.apply(this, arguments); };
  const realAjax = jQuery.ajax; // גרסה 2 של נודביבי
  jQuery.ajax = function (o) {
    const p = armed && o && typeof o === 'object' && grab(o.url, o.method || o.type, o.data);
    if (!p) return realAjax.apply(this, arguments);
    const x = { done: () => x, fail: f => { p.catch(e => f({ responseJSON: { error: e.message } })); return x; } };
    return x;
  };
  document.addEventListener('click', e => { if (e.isTrusted && e.target.closest && e.target.closest('.composer-submit')) armed = null; }, true);

  function later(C, uuid, btn) {
    askTime(at => {
      const post = C.posts[uuid];
      if (!post || btn.disabled) return toast('העורך עסוק. נסה שוב');
      armed = { uuid, take: async (route, data) => {
        const mobile = ['xs', 'sm'].includes(C.bsEnvironment) || (ajaxify.data.template && ajaxify.data.template.compose);
        try { await save(route, data, plain(data.title || post.title), at); } catch (e) { throw new Error('התזמון נכשל, ודבר לא נשלח'); }
        // סוגרים את העורך בלי למחוק תמונות ממוזערות שהפוסט עוד צריך
        const T = await app.require('topicThumbs').catch(() => null) || {};
        const del = T.deleteAll;
        try { T.deleteAll = () => {}; } catch (e) { /* גרסה אחרת */ }
        C.discard(uuid);
        try { T.deleteAll = del; } catch (e) { /* גרסה אחרת */ }
        if (mobile) history.back();
        return new Promise(() => {});
      } };
      btn.click();
      const mine = armed;
      const watch = setInterval(() => { // העורך סירב (כותרת קצרה וכדומה): יוצאים ממצב תזמון
        if (armed !== mine) clearInterval(watch);
        else if (!btn.disabled) { armed = null; clearInterval(watch); }
      }, 150);
    });
  }

  function decorate() {
    const boxes = document.querySelectorAll('.composer[data-uuid]:not([data-nb-later])');
    if (boxes.length) {
      app.require('composer').then(C => boxes.forEach(el => {
        const uuid = el.dataset.uuid, post = C.posts[uuid];
        if (!post || el.dataset.nbLater) return;
        el.dataset.nbLater = '1';
        if (post.action === 'posts.edit') return;
        el.querySelectorAll('.composer-submit').forEach(btn => {
          const go = e => { e.preventDefault(); later(C, uuid, btn); };
          const clock = () => h('i', { className: 'fa fa-fw fa-clock-o' });
          const menu = !btn.closest('.mobile-navbar') && btn.parentElement.querySelector('.dropdown-menu');
          if (menu) {
            menu.append(h('li', {}, h('a', { className: 'dropdown-item rounded-1 nb-later-item', href: '#', role: 'menuitem', onclick: go }, clock(), ' שליחה מאוחר יותר')));
            for (let x = menu; x !== btn.parentElement; x = x.parentElement) x.classList.remove('hidden');
            btn.classList.remove('rounded-1');
          } else {
            btn.after(h('button', { type: 'button', className: btn.className.replace('composer-submit', 'nb-later-item'), title: 'שליחה מאוחר יותר', onclick: go }, clock()));
          }
        });
      }));
    }
    // תיבת התגובה המהירה בתחתית נושא
    const qb = document.querySelector('[component="topic/quickreply/button"]:not([data-nb-later])');
    if (qb && ajaxify.data.tid) {
      qb.dataset.nbLater = '1';
      const { tid } = ajaxify.data;
      const title = plain(ajaxify.data.titleRaw || ajaxify.data.title);
      qb.before(h('button', { type: 'button', className: 'btn btn-sm btn-primary nb-later-item', title: 'שליחה מאוחר יותר', onclick: () => {
        const text = document.querySelector('[component="topic/quickreply/text"]');
        const content = text.value.trimEnd();
        if (content.trim().length < Math.max(1, Number(config.minimumPostLength))) return toast('התגובה קצרה מדי');
        if (content.length > Number(config.maximumPostLength)) return toast('התגובה ארוכה מדי');
        askTime(at => save('/topics/' + tid, { tid, content }, title, at).then(() => { text.value = ''; jQuery(text).trigger('keyup'); }, () => toast('התזמון נכשל, ודבר לא נשלח')));
      } }, h('i', { className: 'fa fa-fw fa-clock-o' })));
    }
  }
  let soon;
  new MutationObserver(() => { if (!soon) soon = setTimeout(() => { soon = 0; decorate(); }, 200); }).observe(document.body, { childList: true, subtree: true });
  decorate();

  /* ----- הפעלה ----- */
  tell = j => {
    const [t, more] = said(j);
    toast(`${t}: ${j.title}${more ? '. ' + more : ''}`, 15e3);
    if (window.Notification && Notification.permission === 'granted') { try { new Notification(t, { body: j.title }); } catch (e) { /* אין הודעות */ } }
  };
  const move = async () => { // מי שעבר מהסקריפט לתוסף: הממתינים עוברים איתו
    for (const j of await all(base)) {
      if (busy(j) || !await ops.del(base, j.id)) continue;
      try { await be('add', j); } catch (e) { await ops.add(base, j); }
    }
  };
  const beat = async () => { try { if (ext) await move(); else await tick(base); } catch (e) { console.warn('nb-later', e); } refresh(); };
  let beating = false;
  const safeBeat = async () => { if (beating) return; beating = true; try { await beat(); } finally { beating = false; } };
  setInterval(safeBeat, 15e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) safeBeat(); });
  safeBeat();
}
})();
