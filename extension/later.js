// ==UserScript==
// @name         שליחה מאוחר יותר - פורומי נודביבי
// @namespace    nodebb-later
// @version      1.6
// @description  תזמון נושאים ותגובות בפורום, עם רשימת ממתינים
// @match        https://mitmachim.top/*
// @match        https://otzaria.org/forum*
// @match        https://diy-il.forum/*
// @run-at       document-idle
// @noframes
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @downloadURL  https://raw.githubusercontent.com/YairDaniel11/nodebb-later/main/later.user.js
// @updateURL    https://raw.githubusercontent.com/YairDaniel11/nodebb-later/main/later.user.js
// ==/UserScript==

// אותו קובץ משמש גם כסקריפט טמפרמונקי וגם כקובץ היחיד של התוסף.
(() => {
'use strict';
const MIN = 60e3;
const LATE = 120 * MIN; // איחור גדול מזה: לא שולחים בלי לשאול
// הדף עצמו (טמפרמונקי מריץ את הסקריפט ליד הדף, לא בתוכו). ברקע של התוסף אין דף
const W = typeof document === 'undefined' ? null : typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
const http = (u, o) => (W ? W.fetch(u, o) : fetch(u, o));

/* ---------- מחסן: כל שינוי הוא פעולה אחת שלמה, גם בין לשוניות ---------- */
let opened;
const db = () => opened || (opened = new Promise((ok, no) => {
  const r = indexedDB.open('nodebb-later', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('jobs', { keyPath: 'id' });
  r.onsuccess = () => {
    const d = r.result;
    d.onclose = () => { opened = null; }; // נתוני האתר נמחקו כשהדף פתוח
    d.onversionchange = () => { opened = null; d.close(); };
    ok(d);
  };
  r.onerror = () => { opened = null; no(r.error); };
}));
const tx = async (mode, fn) => {
  let t;
  try { t = (await db()).transaction('jobs', mode); } catch (e) { opened = null; t = (await db()).transaction('jobs', mode); }
  return new Promise((ok, no) => {
    let out;
    fn(t.objectStore('jobs'), v => { out = v; });
    t.oncomplete = () => ok(out);
    t.onerror = t.onabort = () => no(t.error);
  });
};
const HOME = '#home';
const all = base => tx('readonly', (s, ret) => {
  s.getAll().onsuccess = e => ret(e.target.result.filter(j => j.id !== HOME && (!base || j.base === base)));
});
// fn מחזירה רשומה חדשה, null למחיקה, או undefined כשאין מה לשנות
const change = async (base, id, fn) => {
  let now;
  const out = await tx('readwrite', (s, ret) => {
    s.get(id).onsuccess = e => {
      const j = e.target.result;
      const n = j && j.base === base ? fn(j) : undefined;
      if (n === undefined) return ret(false);
      now = n;
      if (n === null) s.delete(id); else s.put(n);
      ret(n || true);
    };
  });
  if (out) await copy(base, id, now);
  return out;
};
const putNew = j => tx('readwrite', (s, ret) => { s.get(j.id).onsuccess = e => { if (!e.target.result) s.put(j); ret(!e.target.result); }; });
const busy = j => j.state === 'sending' && j.lease > Date.now();
// פוסט שפתוח בעורך המלא מושהה. העורך נסגר, או שהלשונית נעלמה: חוזר למה שהיה, ואם השעה עברה בינתיים שואלים
const AWAY = 4 * MIN;
const restore = ({ prev, seen, by, ...j }) => ({ ...j, state: prev.state === 'wait' && j.at <= Date.now() ? 'late' : prev.state, note: '' });

/* ---------- גיבוי מחוץ לנתוני האתר: מחיקת נתוני האתר או ניתוק לא מעלימים פוסטים ---------- */
const bk = typeof GM_setValue === 'function' ? {
  all: async () => Object.fromEntries(GM_listValues().map(k => [k, GM_getValue(k)])),
  get: async k => GM_getValue(k), set: async (k, v) => GM_setValue(k, v), del: async k => GM_deleteValue(k),
} : !W && chrome.storage ? {
  all: () => chrome.storage.local.get(null),
  get: async k => (await chrome.storage.local.get(k))[k], set: (k, v) => chrome.storage.local.set({ [k]: v }), del: k => chrome.storage.local.remove(k),
} : null;
const slot = (base, id) => `job|${base}|${id}`;
// סימן קבוע בתוך המחסן. אם הוא התחלף, המחסן נמחק מבחוץ. אם לא, רשומה שחסרה בו בוטלה בכוונה
const home = () => tx('readwrite', (s, ret) => {
  s.get(HOME).onsuccess = e => { const h = e.target.result || { id: HOME, base: '#', v: crypto.randomUUID() }; if (!e.target.result) s.put(h); ret(h.v); };
});
const copy = async (base, id, j) => {
  if (!bk) return;
  try { if (j) await bk.set(slot(base, id), JSON.stringify({ home: await home(), j })); else await bk.del(slot(base, id)); } catch (e) { console.warn('nb-later', e); }
};
const calm = j => {
  if (j.state === 'editing') return restore(j);
  const { was, ...rest } = j;
  return j.state === 'moving' ? { ...rest, state: was } : rest;
};
const ALIVE = 75e3;
// משווה בין המחסן לגיבוי. מחזיר מה ששוחזר, ומה שעוד מחכה כי אולי הוא פתוח בחלון אחר
const heal = async base => {
  const out = { back: [], soon: [] };
  if (!bk) return out;
  const mine = await home(), saved = await bk.all(), now = Date.now();
  const here = new Map((await all(base)).map(j => [slot(j.base, j.id), j]));
  for (const [k, v] of Object.entries(saved)) {
    if (k.startsWith('on|') && now - v > 864e5) await bk.del(k);
    if (!k.startsWith('job|') || here.has(k)) continue;
    let x;
    try { x = JSON.parse(v); } catch (e) { continue; }
    if (base && x.j.base !== base) continue;
    if (x.home === mine) { await bk.del(k); continue; }
    if (W && now - (saved['on|' + x.home] || 0) < ALIVE) { out.soon.push(x.j); continue; }
    // check: לפני שליחה בודקים שהפוסט לא נמצא כבר בפורום
    const j = { ...calm(x.j), lease: 0, check: x.j.born || 1 };
    if (j.state !== 'sent') j.note = j.note || 'שוחזר מהגיבוי';
    if (await putNew(j)) out.back.push(j);
    await copy(j.base, j.id, j);
  }
  for (const [k, j] of here) if (saved[k] !== JSON.stringify({ home: mine, j })) await copy(j.base, j.id, j);
  if (here.size || out.back.length) await bk.set('on|' + mine, now);
  return out;
};

/* ---------- סוג הנושא: בפורומים האלה הוא תחילת הכותרת, "להורדה | הכותרת" ---------- */
const typeOf = t => (/^\s*([^|]{1,40}?)\s+\|\s/.exec(t || '') || [])[1] || '';
const bare = t => String(t || '').replace(/^\s*[^|]{1,40}?\s+\|\s+/, '');
const once = t => { let x = String(t || ''); while (typeOf(x) && typeOf(bare(x)) === typeOf(x)) x = bare(x); return x; };

/* ---------- שליחה ---------- */
let tell = () => {};
const getJson = async url => {
  const r = await http(url, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(25e3) });
  if (!r.ok) throw Object.assign(new Error('http ' + r.status), { status: r.status });
  return r.json();
};

// האם הפוסט כבר נמצא בפורום? פוסט, false, או null כשאי אפשר לדעת
async function find(job, since) {
  try {
    const list = await getJson(`${job.base}/api/user/${encodeURIComponent(job.slug)}/posts`);
    const near = list.posts.filter(p => p.timestamp > since - 10 * MIN &&
      (!job.data.tid || String(p.tid) === String(job.data.tid))).slice(0, 8);
    for (const p of near) {
      const raw = await getJson(`${job.base}/api/v3/posts/${p.pid}/raw`);
      if (raw.response.content.trim() === job.data.content.trim()) return p;
    }
    return false;
  } catch (e) { return null; }
}

/* ---------- תיקון של פוסט קיים: לא דורסים גרסה שלא ראית ---------- */
const isEdit = j => j.route.startsWith('/posts/');
const pidOf = j => j.route.split('/')[2];
const tagsOf = t => (t || []).map(x => String((x && x.value) || x)).sort().join('\n');
// מה שנמצא עכשיו בפורום. בפוסט הראשון של נושא גם הכותרת והתגיות
async function look(base, pid, main) {
  const out = { content: (await getJson(`${base}/api/v3/posts/${pid}/raw`)).response.content.trim(), main: false };
  if (main === false) return out;
  const { tid } = (await getJson(`${base}/api/v3/posts/${pid}`)).response;
  const t = (await getJson(`${base}/api/v3/topics/${tid}`)).response;
  return String(t.mainPid) === String(pid) ? { ...out, main: true, title: t.titleRaw || t.title, tags: tagsOf(t.tags) } : out;
}
const alike = (a, b) => a.content === b.content && (!a.main || (a.title === b.title && a.tags === b.tags));
const wanted = j => ({ content: j.data.content.trim(), title: once(j.data.title).trim(), tags: tagsOf(j.data.tags) });

// הפורום מבקש להמתין בין פוסט לפוסט, או עוד עסוק בקודם. מחזיר כמה, או 0 כשזה סירוב אחר
const pauseOf = text => {
  const t = String(text || '');
  if (/already posting|already-posting|כבר (?:כותב|מפרס)/i.test(t)) return 10e3;
  const m = /(\d+)\s*(second|minute|שני|דק)/i.exec(t);
  return m && /once every|wait|פעם|המתי?ן|המתינו|להמתין/i.test(t) ? m[1] * (/minute|דק/i.test(m[2]) ? MIN : 1000) : 0;
};
const pauseText = ms => 'הפורום מבקש להמתין ' + (ms % MIN || !ms ? `${Math.round(ms / 1000)} שניות` : ms === MIN ? 'דקה' : `${ms / MIN} דקות`) + ' בין פוסט לפוסט. ממשיך לבד';

/* ---------- התור: מי שהגיעה שעתו, או שנלחץ בו "שליחה עכשיו". יוצאים אחד אחרי השני ---------- */
const isDue = (j, now) => j.state === 'sending' || (j.state === 'wait' && (!!j.push || j.at <= now));
const queueOf = (jobs, now) => {
  const rank = j => (j.state === 'sending' ? 0 : j.push ? 1 : 2), time = j => (j.push ? j.push.t : j.at);
  return jobs.filter(j => isDue(j, now)).sort((a, b) => rank(a) - rank(b) || time(a) - time(b));
};

// מחזירה true אם באמת פנינו לפורום לשליחה
async function run(base, id) {
  const now = Date.now();
  let was, push;
  const job = await change(base, id, j => {
    push = j.push || null; // נלחץ "שליחה עכשיו"
    was = push ? push.was : j.state;
    if (busy(j) || j.state === 'sent') return;
    if (j.state === 'sending') {
      if (!j.tried && !j.at && !push) return { ...j, state: 'held', lease: 0 };
    } else {
      if ((!push && (j.state !== 'wait' || j.at > now)) || j.hold > now) return;
      if (now - (push ? push.t : j.at) > LATE) return { ...j, state: j.at ? 'late' : 'held', push: null, note: '' };
    }
    return { ...j, state: 'sending', lease: now + 3 * MIN + Math.random() };
  });
  if (!job) return false;
  const manual = !!push;
  if (job.state === 'held') return false;
  if (job.state === 'late') { tell(job); return false; }

  // רק מי שתפס את הרשומה רשאי לעדכן אותה
  const put = p => change(base, id, j => (j.lease === job.lease ? { ...j, lease: 0, push: null, slow: 0, ...p } : undefined));
  const end = async p => { const j = await put(p); if (j) tell(j); };
  const back = was === 'sending' ? (job.tried ? 'sending' : job.at ? 'wait' : 'held') : was;

  let cfg;
  try { cfg = await getJson(base + '/api/config'); } catch (e) { /* אין חיבור */ }
  if (!cfg || !cfg.csrf_token) { await put({ state: back, note: 'אין חיבור לפורום' }); return false; }
  if (Number(cfg.uid) !== Number(job.uid)) {
    await put({ state: back, note: cfg.uid > 0 ? 'מחובר עכשיו חשבון אחר' : 'צריך להתחבר לפורום' });
    return false;
  }

  const sent = (url, note) => end({ state: 'sent', url, note: note || '', sentAt: Date.now(), data: null, form: null, orig: null });
  const doubt = () => end({ state: 'unknown', note: '' });
  let cur;
  if (isEdit(job)) {
    try { cur = await look(base, pidOf(job), job.orig.main); } catch (e) {
      if (e.status === 404) await end({ state: 'failed', tried: 0, note: 'הפוסט כבר לא נמצא בפורום' });
      else await put({ state: back, note: 'לא הצלחתי לבדוק את הפוסט בפורום' });
      return false;
    }
    if (!alike(cur, job.orig) && !(manual && was === 'changed')) {
      if (alike(cur, wanted(job))) await sent(`${base}/post/${pidOf(job)}`); // כבר הגיע
      else await end({ state: 'changed', tried: 0, note: '' });
      return false;
    }
    if (!manual && job.tried && job.at && now - job.at > LATE) { await end({ state: 'late', tried: 0, note: '' }); return false; }
  } else {
    if (job.tried) { // ניסיון קודם נקטע: קודם בודקים אם הגיע
      const p = await find(job, job.tried);
      if (p) { await sent(`${base}/post/${p.pid}`); return false; }
      if (p === null) { await put({ state: back, note: 'לא הצלחתי לבדוק אם כבר נשלח' }); return false; }
      if (!(manual && was === 'unknown')) { await doubt(); return false; }
    }

    if (!job.tried && job.check) { // שוחזר מגיבוי: אולי כבר נשלח ממקום אחר
      const p = await find(job, job.check);
      if (p) { await sent(`${base}/post/${p.pid}`); return false; }
      if (p === null) { await put({ state: back, note: 'לא הצלחתי לבדוק אם כבר נשלח' }); return false; }
    }
  }

  // נרשם לפני השליחה, כדי שניסיון שנקטע לא יישלח פעמיים
  const mine = await change(base, id, j =>
    (j.lease === job.lease && j.lease - Date.now() > 90e3 ? { ...j, tried: Date.now(), push: null, ...(cur ? { orig: cur } : {}) } : undefined));
  if (!mine) return false;
  let res, body;
  try {
    res = await http(base + '/api/v3' + job.route, {
      method: cur ? 'PUT' : 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json; charset=utf-8', 'x-csrf-token': cfg.csrf_token },
      body: JSON.stringify(job.data.title ? { ...job.data, title: once(job.data.title) } : job.data),
      signal: AbortSignal.timeout(MIN),
    });
    body = await res.json();
  } catch (e) { body = null; }
  const r = body && body.response;
  // תיקון שנשלח שוב לא יוצר כפילות, ולכן מותר לנסות שוב
  const again = async note => {
    if (!manual && !job.again) await put({ state: 'wait', tried: 0, again: 1, hold: Date.now() + 3 * MIN, note });
    else await end({ state: 'failed', tried: 0, note });
  };
  if (res && res.ok && r && (r.pid || r.tid || r.queued)) {
    if (r.queued) await sent('', 'ממתין לאישור מנהל');
    else await sent(base + (cur || job.data.tid ? `/post/${r.pid}` : `/topic/${r.slug || r.tid}`));
  } else if (res && res.status >= 400 && res.status < 500 && body && body.status) {
    // הפורום סירב, ובוודאות לא נשלח. ניסיון נוסף אחד אחרי 3 דקות
    const pause = pauseOf(body.status.message);
    // רק להמתין: חוזר לתור, ולא נחשב ניסיון שנכשל
    if (pause) await put({ state: 'wait', tried: 0, push, slow: 1, gap: pause, hold: Date.now() + pause + 1500, note: pauseText(pause) });
    else await again(body.status.message || 'הפורום סירב');
  } else {
    await new Promise(f => setTimeout(f, 4000));
    if (cur) {
      const now2 = await look(base, pidOf(job), cur.main).catch(() => null);
      if (!now2) await put({ state: 'sending', note: 'בודק אם התיקון הגיע' });
      else if (alike(now2, wanted(job))) await sent(`${base}/post/${pidOf(job)}`);
      else await again('הפורום לא ענה');
      return true;
    }
    const p = await find(mine, mine.tried);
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
  for (const j of jobs) {
    if (j.state === 'editing' && now - j.seen > AWAY) await change(j.base, j.id, x => (x.state === 'editing' && x.seen === j.seen ? restore(x) : undefined));
  }
  // לכל היותר פוסט אחד לכל פורום בכל סיבוב, ולא צמוד לפוסט שלשונית אחרת שולחת או שלחה עכשיו
  const gap = {};
  for (const j of jobs) if (j.gap) gap[j.base] = Math.max(gap[j.base] || 0, j.gap + 1500);
  const did = new Set(jobs.filter(j => busy(j) || (j.slow && j.hold > now) || (j.state === 'sent' && now - j.sentAt < (gap[j.base] || 12e3))).map(j => j.base));
  const due = queueOf(jobs, now);
  for (const j of due) if (!did.has(j.base) && await run(j.base, j.id)) did.add(j.base);
  return due.some(j => did.has(j.base)); // התור זז: חוזרים בעוד רגע. אין חיבור וכדומה: בקצב הרגיל
}

const ops = {
  list: base => all(base),
  add: async (base, job) => { const j = { born: Date.now(), ...job, base }; if (await putNew(j)) await copy(base, j.id, j); return true; },
  // קריאה חוזרת, לפני שאומרים "נשמר"
  kept: async (base, id, at, content) => {
    const same = j => !!j && j.at === at && j.data.content === content;
    const v = bk && await bk.get(slot(base, id)).catch(() => null);
    return { db: (await all(base)).some(j => j.id === id && same(j)), copy: !bk || !!v && same(JSON.parse(v).j) };
  },
  edit: (base, id, p) => change(base, id, j => (busy(j) || j.state === 'sent' ? undefined : {
    ...j, at: p.at, title: p.title, ...(p.orig ? { orig: p.orig } : {}), state: p.at ? 'wait' : 'held', note: '', tried: 0, again: 0, hold: 0, push: null, slow: 0,
    data: { ...j.data, content: p.content, ...(j.data.tid ? {} : { title: p.title }) },
  })),
  // העורך המלא: תפיסה (וגם אות חיים), שחרור, תזמון מחדש, ושליחה רגילה מתוכו
  hold: (base, id, by) => change(base, id, ({ push, ...j }) => (busy(j) || j.state === 'sent' || (j.state === 'editing' && j.by !== by && Date.now() - j.seen < AWAY) ? undefined :
    { ...j, state: 'editing', prev: j.state === 'editing' ? j.prev : { state: j.state === 'sending' ? 'unknown' : push ? push.was : j.state }, by, seen: Date.now() })),
  free: (base, id) => change(base, id, j => (j.state === 'editing' ? restore(j) : undefined)),
  renew: (base, id, p) => change(base, id, ({ prev, seen, by, ...j }) => (busy(j) || j.state === 'sent' ? undefined : { ...j, ...p, note: '', tried: 0, again: 0, hold: 0, push: null, slow: 0 })),
  leave: (base, id, data) => change(base, id, j => (busy(j) || j.state === 'sent' ? undefined : { ...j, data, push: null, state: 'sending', tried: Date.now(), lease: Date.now() + 3 * MIN })),
  left: (base, id, how, url) => change(base, id, j => {
    if (j.state === 'sent') return undefined;
    if (how === 'sent') return { ...j, state: 'sent', url, note: '', sentAt: Date.now(), data: null, form: null, orig: null, lease: 0 };
    return { ...j, state: how === 'refused' && j.prev ? 'editing' : 'unknown', seen: Date.now(), tried: how === 'refused' ? 0 : j.tried, lease: 0, note: '' };
  }),
  del: (base, id) => change(base, id, j => (busy(j) ? undefined : null)),
  // לא שולח בעצמו: נכנס לראש התור, כדי שלא ייצא צמוד לפוסט אחר
  now: (base, id) => change(base, id, j => (busy(j) || ['sent', 'editing', 'moving'].includes(j.state) || j.push ? undefined : {
    ...j, state: 'wait', note: '', again: 0, hold: j.slow ? j.hold : 0,
    push: { t: Date.now(), was: j.state !== 'sending' || j.tried ? j.state : j.at ? 'wait' : 'held' },
  })),
};
const said = j => ({
  sent: ['נשלח', j.note], failed: ['השליחה נכשלה', j.note], late: ['השעה עברה ולא נשלח', 'פתח את רשימת הממתינים'],
  unknown: ['לא ברור אם נשלח', 'בדוק בפורום'], changed: ['הפוסט השתנה בפורום, והתיקון לא נשלח', 'פתח את רשימת הממתינים'],
}[j.state]);

/* ---------- תוסף: רקע ---------- */
if (typeof document === 'undefined') {
  const ICON = 'data:image/svg+xml,';
  const arm = async () => {
    const jobs = (await all()).filter(j => ['wait', 'sending', 'editing'].includes(j.state));
    if (!jobs.length) return chrome.alarms.clear('later');
    const next = Math.min(...jobs.map(j => (j.state === 'editing' ? j.seen + AWAY : j.at)));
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
  const go = async () => {
    if (going) return;
    going = true;
    try { for (let i = 0; i < 60; i++) { await heal().catch(() => {}); if (!await tick()) break; await new Promise(f => setTimeout(f, 3000)); } } finally { going = false; await arm(); }
  };
  chrome.alarms.onAlarm.addListener(go);
  chrome.runtime.onStartup.addListener(go);
  chrome.runtime.onInstalled.addListener(go);
  chrome.runtime.onMessage.addListener((m, from, answer) => {
    if (from.id !== chrome.runtime.id || !Object.hasOwn(ops, m.op) || new URL(m.base).origin !== new URL(from.url).origin) return;
    ops[m.op](m.base, ...m.args).then(async ok => { if (m.op !== 'list') await arm(); answer({ ok }); if (m.op === 'now') go(); }, e => answer({ err: String(e) }));
    return true;
  });
  return;
}

/* ---------- תוסף: גשר בין הדף לרקע ---------- */
if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id && chrome.runtime.getManifest) {
  document.documentElement.dataset.nbLater = 'ext';
  W.addEventListener('message', async e => {
    if (e.source !== W || !e.data || e.data.nbLater !== 'ask') return;
    let r;
    try { r = await chrome.runtime.sendMessage({ op: e.data.op, base: e.data.base, args: e.data.args }); } catch (x) { r = { err: 'התוסף עודכן. רענן את הדף' }; }
    W.postMessage({ nbLater: 'answer', n: e.data.n, r: r || { err: 'אין תשובה מהתוסף' } }, location.origin);
  });
  return;
}

/* ---------- הדף ---------- */
if (W.__nbLater) { // התוסף כבר פועל בדף. הגיבוי של הסקריפט עובר דרך המחסן אל התוסף
  if (bk) setTimeout(() => heal(location.origin + ((W.config && W.config.relative_path) || '')).catch(() => {}), 5000);
  return;
}
W.__nbLater = true;
let tries = 0;
const boot = setInterval(() => {
  if (W.config && W.app && W.app.user && W.app.require && W.jQuery && W.ajaxify) { clearInterval(boot); page(); } else if (++tries > 120) clearInterval(boot);
}, 500);

function page() {
  const base = location.origin + (W.config.relative_path || '');
  const ext = document.documentElement.dataset.nbLater === 'ext';
  const waits = new Map();
  let n = 0;
  if (ext) {
    W.addEventListener('message', e => {
      if (e.source !== W || !e.data || e.data.nbLater !== 'answer') return;
      const w = waits.get(e.data.n); waits.delete(e.data.n);
      if (w) { if (e.data.r.err) w[1](new Error(e.data.r.err)); else w[0](e.data.r.ok); }
    });
  }
  const be = (op, ...args) => (!ext ? ops[op](base, ...args) : new Promise((ok, no) => {
    waits.set(++n, [ok, no]);
    W.postMessage({ nbLater: 'ask', n, op, base, args }, location.origin);
  }));

  /* ----- תצוגה ----- */
  const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
  const host = h('div', { id: 'nb-later' });
  const root = host.attachShadow({ mode: 'open' });
  root.append(h('style', { textContent: `
    :host{all:initial}*{box-sizing:border-box;font-family:inherit}[hidden]{display:none!important}
    :host{--accent:var(--bs-primary,#2a7ab8);--bg:#fff;--ink:#222;--red:color-mix(in srgb,#d12c1f 80%,var(--ink));--green:color-mix(in srgb,#168544 80%,var(--ink));
      --line:color-mix(in srgb,var(--ink) 15%,var(--bg));--soft:color-mix(in srgb,var(--ink) 5%,var(--bg));--mute:color-mix(in srgb,var(--ink) 68%,var(--bg))}
    .side,dialog,.toast{font-size:15px;line-height:1.5;direction:rtl;color:var(--ink)}
    .side{position:fixed;left:14px;bottom:86px;z-index:1020;width:46px;height:46px;border:0;border-radius:50%;background:var(--accent);color:#fff;cursor:pointer;display:grid;place-items:center}
    .side svg{width:24px;height:24px}
    .side b{position:absolute;top:-4px;right:-4px;min-width:20px;padding:0 5px;border-radius:10px;background:#c5281c;font-size:12px;line-height:20px}
    dialog{border:1px solid var(--line);border-radius:14px;padding:0;width:min(640px,94vw);max-height:min(760px,88vh);background:var(--bg);box-shadow:0 12px 48px #0007;overflow:hidden}
    dialog[open]{display:flex;flex-direction:column}
    dialog.small{width:min(460px,94vw)}
    dialog::backdrop{background:#0007}
    header{display:flex;align-items:center;gap:10px;padding:14px 20px;border-bottom:1px solid var(--line);flex:none}
    h2{font-size:19px;line-height:1.3;margin:0;font-weight:700}
    h3{font-size:14px;margin:18px 2px 8px;color:var(--mute);font-weight:700}h3:first-child{margin-top:0}
    .count{min-width:24px;padding:0 7px;border-radius:12px;background:var(--accent);color:#fff;font-size:13px;line-height:24px;text-align:center}
    .x{margin-inline-start:auto;width:38px;height:38px;border:0;border-radius:8px;background:none;color:var(--mute);font-size:26px;line-height:1;cursor:pointer}
    .body{padding:16px 20px 20px;overflow:auto;overscroll-behavior:contain}
    .job{display:grid;grid-template-columns:78px minmax(0,1fr);gap:14px;padding:14px;border:1px solid var(--line);border-radius:12px;margin-bottom:10px}
    .job.warn{border-color:var(--red)}
    .at{text-align:center;align-self:start;padding:8px 4px;border-radius:9px;background:var(--soft);line-height:1.3}
    .at b{display:block;font-size:20px;direction:ltr}.at span{font-size:13px;color:var(--mute)}
    .kind{font-size:13px;color:var(--mute)}
    .title{font-weight:700;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}
    .text{color:var(--mute);font-size:14px;margin-top:3px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}
    .state{font-size:14px;margin-top:5px;font-weight:600}.bad{color:var(--red)}.good{color:var(--green)}
    .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;align-items:center}
    .b{min-height:36px;padding:5px 13px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font-size:14px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}
    .b:hover,.x:hover{background:var(--soft)}
    .b.main{background:var(--accent);border-color:var(--accent);color:#fff;font-weight:700}.b.main:hover{filter:brightness(.93)}
    .b.quiet{border-color:transparent;color:var(--red)}.b.sure{background:#c5281c;color:#fff}
    button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
    button:disabled{opacity:.5;cursor:default}
    .quick{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
    .quick button{padding:10px 4px;border:1px solid var(--line);border-radius:10px;background:var(--soft);color:var(--ink);cursor:pointer;line-height:1.3;font-size:13px}
    .quick button:hover{border-color:var(--accent)}.quick b{display:block;font-size:20px;direction:ltr}
    label{display:block;font-size:14px;font-weight:600;margin-bottom:14px}
    input,textarea{display:block;width:100%;border:1px solid var(--line);border-radius:8px;padding:9px 11px;font-size:15px;line-height:1.5;font-weight:400;background:var(--bg);color:var(--ink);margin-top:5px}
    input[type=datetime-local]{width:auto;max-width:100%}textarea{min-height:min(260px,36vh);resize:vertical}
    .none{text-align:center;color:var(--mute);padding:34px 10px}.none svg{width:42px;height:42px;opacity:.6}.none b{display:block;color:var(--ink);font-size:17px;margin:8px 0 2px}
    .toast{position:fixed;bottom:24px;left:24px;z-index:99999;background:#222;color:#fff;border-radius:10px;padding:12px 18px;max-width:min(420px,88vw);box-shadow:0 6px 24px #0006}
    @media(max-width:480px){.quick{grid-template-columns:repeat(2,minmax(0,1fr))}.job{grid-template-columns:minmax(0,1fr);gap:8px}.at{display:flex;gap:8px;align-items:baseline;justify-self:start;padding:3px 12px}.body{padding:12px}}
  ` }));
  for (const k of ['keydown', 'keyup', 'keypress']) host.addEventListener(k, e => e.stopPropagation());
  document.body.append(host);
  const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>';
  const NAME = 'פוסטים ממתינים לשליחה';

  /* ----- האייקון: בסוף סרגל הצד. מוצב פעם אחת, אחרי המתנה קצרה לסקריפטים אחרים, ולא זז שוב ----- */
  const side = h('button', { className: 'side', type: 'button', title: NAME, ariaLabel: NAME, hidden: true, innerHTML: CLOCK, onclick: () => showList() }, h('b', { hidden: true }));
  root.append(side); // רק כשאין בפורום סרגל לשבת בו
  const icon = h('li', { className: 'nav-item nb-later-icon', title: NAME, innerHTML: `<a class="nav-link d-flex gap-2 justify-content-between align-items-center position-relative" href="#" role="button" aria-label="${NAME}">
    <span class="d-flex gap-2 align-items-center text-nowrap truncate-open"><span class="position-relative"><i class="fa fa-fw fa-clock-o"></i>
    <span class="nb-n visible-closed position-absolute top-0 start-100 translate-middle badge rounded-1 bg-primary hidden"></span></span>
    <span class="nav-text small visible-open fw-semibold">ממתינים</span></span><span class="nb-n visible-open badge rounded-1 bg-primary hidden"></span></a>` });
  icon.firstElementChild.addEventListener('click', e => { e.preventDefault(); showList(); });
  const shell = h('ul', { className: 'list-unstyled d-flex flex-column w-100 mt-2 mb-0 nb-later-shell' });
  const seen = x => x.getClientRects().length > 0;
  let settled = false;
  setTimeout(() => { settled = true; place(); }, 2500);
  function place() {
    if (!settled) return;
    const menu = [...document.querySelectorAll('[id="logged-in-menu"]')].find(seen);
    side.hidden = !!menu;
    // כבר יושב בסרגל: לא נוגעים, גם אם נוסף אחריו כפתור אחר
    if (!menu || menu.parentElement.contains(icon)) return;
    const bar = menu.closest('.sidebar');
    icon.classList.toggle('mx-2', !!bar);
    // יש סקריפטים שמוסיפים כפתור מתחת לרשימה ולא בתוכה
    const last = !bar ? null : [...menu.parentElement.children].filter(x => !x.matches('[data-widget-area]') &&
      (menu.compareDocumentPosition(x) & 4) && seen(x) && (x.matches('a,button') || x.querySelector('a,button,[role="button"],i'))).pop();
    if (last) { shell.append(icon); last.after(shell); } else { menu.append(icon); shell.remove(); }
    // כפתור צף של סקריפט אחר שיושב בדיוק עלינו: מתייצבים מתחתיו
    icon.style.marginTop = '';
    for (let i = 0; i < 4; i++) {
      const a = icon.getBoundingClientRect();
      let f = document.elementFromPoint && document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
      while (f && f !== document.body && getComputedStyle(f).position !== 'fixed') f = f.parentElement;
      if (!f || f === document.body || f === host || f.contains(icon) || f.offsetHeight > 160 || f.offsetWidth > 160 || f.matches('.tooltip,.dropdown-menu')) break;
      icon.style.marginTop = (parseFloat(icon.style.marginTop) || 0) + f.getBoundingClientRect().bottom - a.top + 8 + 'px';
    }
  }
  const badge = (count, warn) => {
    icon.querySelectorAll('.nb-n').forEach(b => { b.textContent = count || ''; b.classList.toggle('hidden', !count); b.classList.toggle('bg-danger', warn); b.classList.toggle('bg-primary', !warn); });
    side.lastElementChild.textContent = count; side.lastElementChild.hidden = !count;
  };

  const toast = (text, ms = 7000) => {
    root.querySelectorAll('.toast').forEach(t => t.remove());
    const t = h('div', { className: 'toast', textContent: text });
    t.setAttribute('role', 'status');
    root.append(t); setTimeout(() => t.remove(), ms);
  };
  const plain = s => new DOMParser().parseFromString(String(s || ''), 'text/html').documentElement.textContent;
  const day = d => new Date(d).setHours(0, 0, 0, 0);
  const date = t => {
    const gap = Math.round((day(t) - day(Date.now())) / 864e5);
    const d = new Date(t);
    return { 0: 'היום', 1: 'מחר', '-1': 'אתמול' }[gap] || d.toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric' });
  };
  const when = t => `${date(t)} ב-${clock(t)}`;
  const local = t => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  // צבעים וגופן כמו בפורום, גם בערכת צבעים כהה
  const paint = () => {
    const c = getComputedStyle(document.body), of = x => (x.match(/[\d.]+/g) || []).map(Number);
    const bg = [c.backgroundColor, getComputedStyle(document.documentElement).backgroundColor].find(x => /^rgb/.test(x) && of(x)[3] !== 0);
    const dark = !!bg && of(bg)[0] * 0.3 + of(bg)[1] * 0.59 + of(bg)[2] * 0.11 < 110;
    host.style.setProperty('--bg', bg || '#fff');
    host.style.setProperty('--ink', bg && /^rgb/.test(c.color) ? c.color : '#222');
    host.style.colorScheme = dark ? 'dark' : 'light';
    host.style.fontFamily = c.fontFamily || 'Arial, sans-serif';
  };
  const dialog = cls => {
    paint();
    const d = h('dialog', { className: cls || '', onclose: () => d.remove(), onclick: e => { if (e.target === d && !d.editing) d.close(); } });
    root.append(d); return d;
  };
  const head = (d, text, count) => h('header', {}, h('h2', { textContent: text }), count ? h('span', { className: 'count', textContent: count }) : null,
    h('button', { type: 'button', className: 'x', textContent: '×', ariaLabel: 'סגירה', onclick: () => d.close() }));
  const clock = t => new Date(t).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });
  // תקציר בלי סימני העיצוב של הפורום
  const clean = s => plain(String(s).slice(0, 1500)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*```.*$/gm, ' ')
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)+/gm, '').replace(/^[ \t]*(?:[-*_=|:][ \t]*){3,}$/gm, ' ')
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2').replace(/(^|\s)[*_](\S(?:.*?\S)?)[*_](?=\s|[.,:;!?]|$)/gm, '$1$2').replace(/[ \t]*\|[ \t]*/g, ' ')
    .replace(/<(?!\/?[a-z])/gi, '&lt;')).replace(/\s+/g, ' ').trim();
  const timeBox = t => h('input', { type: 'datetime-local', value: local(t), min: local(Date.now()), ariaLabel: 'תאריך ושעה' });
  const readTime = box => {
    const t = new Date(box.value).getTime();
    if (t > Date.now()) return t;
    toast('צריך לבחור שעה שעוד לא עברה'); return 0;
  };

  function askTime(done, timed, before) {
    if (!(W.app.user.uid > 0)) return toast('צריך להתחבר לפורום כדי לתזמן');
    const d = dialog('small');
    const pick = t => { d.close(); done(t); };
    const quick = [8, 10, 13, 20].map(hour => { const x = new Date(); x.setHours(hour, 0, 0, 0); if (x <= Date.now()) x.setDate(x.getDate() + 1); return +x; }).sort((a, b) => a - b);
    const same = before > Date.now() + MIN;
    const box = timeBox(same ? before : quick[0]);
    d.append(head(d, 'מתי לשלוח?'), h('div', { className: 'body' },
      same ? h('button', { type: 'button', className: 'b main', style: 'margin-bottom:14px', textContent: 'כמו קודם, ' + when(before), onclick: () => pick(before) }) : null,
      h('div', { className: 'quick' }, ...quick.map(t => h('button', { type: 'button', onclick: () => pick(t) }, h('b', { textContent: clock(t) }), date(t)))),
      h('label', { style: 'margin:18px 0 0' }, 'או בזמן אחר', box),
      h('div', { className: 'row' }, h('button', { type: 'button', className: 'b main', textContent: 'תזמון', onclick: () => { const t = readTime(box); if (t) pick(t); } }),
        timed ? null : h('button', { type: 'button', className: 'b', textContent: 'שמירה בלי שעה', onclick: () => pick(0) }),
        h('button', { type: 'button', className: 'b', textContent: 'חזרה', onclick: () => d.close() }))));
    d.showModal();
  }

  const NOCOPY = '. הגיבוי לא נשמר, אז שמור גם עותק של הטקסט';
  const GONE = 'הגרסה הקודמת של הפוסט כבר נשלחה, ולכן השינוי לא נשמר';
  const save = async (route, data, title, at, id, form, orig) => {
    const { timestamp, ...rest } = data; // השעה שלנו קובעת
    if (orig && timestamp) rest.timestamp = timestamp;
    const it = { route, data: rest, ...(orig ? { orig } : {}), form: form || null, title, at, state: at ? 'wait' : 'held' };
    let key = id;
    if (id && (await be('list')).some(j => j.id === id)) {
      if (!await be('renew', id, it)) throw new Error(GONE);
    } else await be('add', { id: (key = crypto.randomUUID()), uid: W.app.user.uid, slug: W.app.user.userslug, ...it });
    const kept = await be('kept', key, at, rest.content);
    if (!kept.db) throw new Error('not kept');
    if (!ext && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    toast((!at ? 'נשמר בלי שעה. הפוסט מחכה לך ברשימת הממתינים' : `נשמר. יישלח ${when(at)}${ext ? '. השאר את הדפדפן פתוח' : '. השאר את הלשונית הזאת פתוחה'}`) + (kept.copy ? '' : NOCOPY));
    if (at && !ext && W.Notification && W.Notification.permission === 'default') W.Notification.requestPermission();
    refresh();
  };

  /* ----- רשימת הממתינים ----- */
  let soon = []; // בגיבוי, עוד לא הוחזרו למחסן
  const mine = j => Number(j.uid) === Number(W.app.user.uid);
  // others: של חשבון אחר, או שאף אחד לא מחובר. מוצגים, כדי שלא ייראו כאילו נעלמו
  const load = async () => {
    const list = (await be('list')).sort((a, b) => a.at - b.at);
    return { jobs: list.filter(mine), others: list.filter(j => !mine(j) && j.state !== 'sent'), soon: soon.filter(j => j.state !== 'sent' && !list.some(x => x.id === j.id)) };
  };
  const BAD = ['failed', 'late', 'unknown', 'changed'];
  let panel, awake;
  async function refresh() {
    let got;
    try { got = await load(); } catch (e) { return; }
    const open = got.jobs.filter(j => j.state !== 'sent'), away = W.app.user.uid > 0 ? got.soon : [...got.soon, ...got.others];
    badge(open.length + away.length, away.length > 0 || open.some(j => BAD.includes(j.state)));
    if (panel && panel.isConnected && !panel.editing && panel.key !== JSON.stringify(got)) draw(got);
    // מבקש מהדפדפן לא להרדים את הלשונית כל עוד יש ממתינים
    if (!ext && navigator.locks) {
      const timed = open.some(j => j.state === 'wait' || j.state === 'sending');
      if (timed && !awake) navigator.locks.request('nb-later-' + crypto.randomUUID(), () => new Promise(f => { awake = f; }));
      else if (!timed && awake) { awake(); awake = null; }
    }
  }
  async function showList() {
    panel = dialog(); panel.showModal();
    try { draw(await load()); } catch (e) { panel.append(e.message); }
  }
  function draw(got) {
    const p = panel, { jobs, others, soon: early } = got;
    p.editing = false; p.key = JSON.stringify(got);
    const act = (text, fn, cls) => h('button', { type: 'button', textContent: text, className: 'b ' + (cls || ''), onclick: async e => {
      const b = e.currentTarget;
      b.disabled = true;
      try { await fn(b); } catch (x) { toast(x.message); }
      b.disabled = false;
    } });
    // הגיעה שעתם: יוצאים לבד. מי שהפורום סירב לו מחכה לניסיון הבא, ולא בתור
    const line1 = queueOf(jobs, Date.now()).filter(j => j.slow || !(j.hold > Date.now()));
    const turn = j => {
      const i = line1.indexOf(j);
      if (j.state === 'sending') return 'בשליחה עכשיו';
      if (i < 0) return j.state === 'wait' && j.hold > Date.now() ? `ינסה שוב לבד ב-${clock(j.hold)}` : '';
      if (j.note) return 'מחכה, ויוצא לבד';
      return i === 0 ? 'הבא בתור, יוצא לבד בעוד רגע' : `מספר ${i + 1} בתור, יוצא לבד`;
    };
    const line = (j, shut) => {
      const state = { editing: 'פתוח בעורך. לא יישלח עד שתתזמן שוב או תסגור את העורך', sent: 'נשלח', failed: 'השליחה נכשלה', late: 'השעה עברה, והפוסט לא נשלח', unknown: 'לא ברור אם נשלח. בדוק בפורום לפני שליחה נוספת', changed: 'הפוסט השתנה בפורום אחרי שתזמנת, ולכן התיקון לא נשלח' }[j.state] || (shut === true ? '' : turn(j));
      const bad = BAD.includes(j.state), t = j.sentAt || j.at;
      const row = h('div', { className: 'row' });
      if (shut === true) row.hidden = true;
      else if (j.state === 'sent') {
        if (j.url) row.append(h('a', { className: 'b', href: j.url, textContent: 'פתיחה בפורום' }));
        row.append(act('הסרה מהרשימה', async () => { await be('del', j.id); await refresh(); }));
      } else if (j.state === 'editing') {
        const open = [...linked].find(([, x]) => x.id === j.id);
        if (open) row.append(act('חזרה לעורך', async () => { p.close(); (await W.app.require('composer')).load(open[0]); }));
      } else if (!busy(j)) {
        const held = j.state === 'held';
        if (held) {
          row.append(act('קביעת שעה', () => askTime(at => be('edit', j.id, { at, title: j.title, content: j.data.content }).then(ok => {
            toast(ok ? 'נשמר. יישלח ' + when(at) : 'הפוסט כבר נשלח או בשליחה'); refresh();
          }, e => toast(e.message)), true)));
        }
        if (isEdit(j)) row.append(h('a', { className: 'b', href: `${base}/post/${pidOf(j)}`, target: '_blank', textContent: 'הפוסט בפורום' }));
        row.append(act('עורך מלא ותמונות', () => full(j)), act(held ? 'עריכה' : 'עריכה ושינוי שעה', () => edit(j)), line1.includes(j) ? '' : act('שליחה עכשיו', async b => {
          if (j.state === 'changed' && !b.sure) { b.sure = true; b.classList.add('sure'); b.textContent = 'להחליף את מה שבפורום?'; return; }
          b.textContent = 'נכנס לתור'; await be('now', j.id); await refresh(); safeBeat(); }),
          act('ביטול', async b => {
            if (!b.sure) { b.sure = true; b.classList.add('sure'); b.textContent = 'לבטל ולמחוק את הטקסט?'; return; }
            if (!await be('del', j.id)) toast('כבר בשליחה, אי אפשר לבטל');
            await refresh();
          }, 'quiet'));
      }
      return h('div', { className: 'job' + (bad ? ' warn' : '') }, t ? h('div', { className: 'at' }, h('b', { textContent: clock(t) }), h('span', { textContent: date(t) })) : h('div', { className: 'at' }, h('span', { textContent: 'בלי שעה' })),
        h('div', {}, h('div', { className: 'kind', textContent: (isEdit(j) ? 'תיקון לפוסט קיים' : j.route === '/topics' ? 'נושא חדש' : 'תגובה בנושא') + (shut === true ? ', בחשבון ' + j.slug : '') }), h('div', { className: 'title', textContent: j.title }),
          j.data && shut !== true && h('div', { className: 'text', textContent: clean(j.data.content) }),
          state || j.note ? h('div', { className: 'state ' + (bad ? 'bad' : j.state === 'sent' ? 'good' : ''), textContent: [state, j.note].filter(Boolean).join('. ') }) : null, row));
    };
    const part = (name, list, shut) => (list.length ? [h('h3', { textContent: name }), ...list.map(j => line(j, shut))] : []);
    const bad = jobs.filter(j => BAD.includes(j.state)), sent = jobs.filter(j => j.state === 'sent').reverse(), held = jobs.filter(j => j.state === 'held'), open = jobs.filter(j => !bad.includes(j) && !held.includes(j) && !line1.includes(j) && j.state !== 'sent');
    const at = p.querySelector('.body') ? p.querySelector('.body').scrollTop : 0;
    const body = h('div', { className: 'body' }, ...part('דורשים החלטה שלך', bad), ...part(line1.length > 1 ? 'יוצאים עכשיו לבד, אחד אחרי השני' : 'יוצא עכשיו לבד', line1), ...part('מתוזמנים', open), ...part('בלי שעה, יישלחו רק כשתבחר', held), ...part('נשלחו', sent),
      ...part('בגיבוי, חוזרים לרשימה בעוד רגע', early, true), ...part(W.app.user.uid > 0 ? 'נשמרו בחשבון אחר' : 'צריך להתחבר לפורום כדי שיישלחו', others, true),
      jobs.length + others.length + early.length ? null : h('div', { className: 'none', innerHTML: CLOCK }, h('b', { textContent: 'אין פוסטים ממתינים' }), 'בחץ שליד "שליחה" בוחרים "שליחה מאוחר יותר".'));
    p.replaceChildren(head(p, 'ממתינים לשליחה', bad.length + line1.length + open.length + held.length), body);
    body.scrollTop = at;
  }
  function edit(j) {
    const p = panel; p.editing = true; p.key = '';
    const isTopic = j.route === '/topics' || (isEdit(j) && j.orig.main);
    const title = h('input', { value: j.title, ariaLabel: 'כותרת' });
    const text = h('textarea', { value: j.data.content, dir: 'auto', ariaLabel: 'תוכן' });
    const box = timeBox(Math.max(j.at, Date.now() + 5 * MIN));
    p.replaceChildren(head(p, isEdit(j) ? 'עריכת התיקון' : isTopic ? 'עריכת נושא' : 'עריכת תגובה'), h('div', { className: 'body' }, isTopic ? h('label', {}, 'כותרת', title) : h('div', { className: 'title', style: 'margin-bottom:12px', textContent: j.title }),
      h('label', {}, 'תוכן', text), h('label', { style: 'margin:0' }, 'מתי לשלוח', box), h('div', { className: 'row' },
      h('button', { type: 'button', className: 'b main', textContent: 'שמירה', onclick: () => { const at = readTime(box); if (at) keep(at); } }),
      h('button', { type: 'button', className: 'b', textContent: 'שמירה בלי שעה', onclick: () => keep(0) }),
      h('button', { type: 'button', className: 'b', textContent: 'חזרה', onclick: () => { p.editing = false; refresh(); } }))));
    async function keep(at) {
      if (!text.value.trim() || !title.value.trim()) return toast('הכותרת או התוכן ריקים');
      try {
        const orig = j.state === 'changed' ? await look(base, pidOf(j)) : null; // ראית שהפוסט השתנה, ובחרת להמשיך
        if (!await be('edit', j.id, { at, title: title.value.trim(), content: text.value, orig })) return toast('הפוסט כבר נשלח או בשליחה, והשינוי לא נשמר');
        const kept = await be('kept', j.id, at, text.value);
        if (!kept.db) return toast('השמירה נכשלה. העתק את הטקסט ונסה שוב');
        toast((at ? 'נשמר. יישלח ' + when(at) : 'נשמר בלי שעה') + (kept.copy ? '' : NOCOPY)); p.editing = false; await refresh();
      } catch (e) { toast(e.message); }
    }
  }

  /* ----- שדות שהפורום או תוספים אחרים מוסיפים לעורך, כמו סוג הנושא ----- */
  const SKIP = '.category-list-container,[component="category-selector"],.tags-container,.bootstrap-tagsinput,.formatting-bar,[component="composer/submit/container"],[component="composer/submit/options/container"],.quick-search-container,.mobile-navbar';
  const words = x => x.textContent.replace(/\s+/g, ' ').trim();
  const fields = el => [...el.querySelectorAll('select,input,[data-bs-toggle="dropdown"],[data-toggle="dropdown"],[role="combobox"]')]
    .filter(x => !x.closest(SKIP) && !x.matches('.title,.handle,.tags,[type="file"],[type="button"],[type="submit"]') && !x.className.includes('nb-later'));
  const keyOf = (x, uuid) => [x.tagName, x.name || (x.id || '').replace(uuid, '') || x.getAttribute('component') || ''].join('/');
  const snap = el => {
    const title = el.querySelector('input.title');
    return { title: title ? title.value : '', fields: fields(el).map(x => ({ k: keyOf(x, el.dataset.uuid), tag: x.tagName, v: x.value || '', on: !!x.checked,
      t: x.tagName === 'SELECT' ? (x.selectedOptions[0] ? words(x.selectedOptions[0]) : '') : words(x) })) };
  };
  const fire = x => { for (const t of ['input', 'change']) x.dispatchEvent(new Event(t, { bubbles: true })); };
  const same = (x, f) => (x.tagName === 'SELECT' ? x.value === f.v : x.matches('[type="checkbox"],[type="radio"]') ? x.checked === f.on : x.tagName === 'INPUT' ? x.value === f.v : words(x) === f.t);
  const clickable = (area, text) => [...area.querySelectorAll('a,button,li,label,option,[role="option"],[role="menuitem"],.dropdown-item')].filter(x => !x.closest(SKIP) && words(x) === text).pop();
  // מחזיר את השדות למצבם. true כשהכול במקום
  const refill = (el, saved) => {
    const now = fields(el), used = new Set();
    return saved.map((f, i) => {
      const x = now.find(y => !used.has(y) && keyOf(y, el.dataset.uuid) === f.k) || (now.length === saved.length && now[i].tagName === f.tag ? now[i] : null);
      if (!x) return false;
      used.add(x);
      if (same(x, f)) return true;
      if (x.tagName === 'SELECT') {
        const o = [...x.options].find(y => y.value === f.v) || [...x.options].find(y => words(y) === f.t);
        if (o) { x.value = o.value; fire(x); }
      } else if (x.matches('[type="checkbox"],[type="radio"]')) x.click();
      else if (x.tagName === 'INPUT') { x.value = f.v; fire(x); } else {
        const item = f.t && clickable(x.parentElement, f.t);
        if (item) item.click();
      }
      return same(x, f);
    }).every(Boolean);
  };
  // הדרך לבחור את הסוג בבורר של העורך, או null כשאין בורר כזה
  const typePick = (el, type) => {
    for (const x of fields(el)) {
      if (x.tagName !== 'SELECT') continue;
      const o = [...x.options].find(y => words(y) === type || y.value === type);
      if (o) return () => { x.value = o.value; fire(x); };
    }
    const item = clickable(el, type);
    return item ? () => item.click() : null;
  };
  // מה שהיה בפוסט המקורי ולא נמצא בבקשה החדשה, אלא אם המשתמש שינה בעצמו
  const OURS = ['uuid', 'handle', 'title', 'content', 'thumb', 'cid', 'tid', 'toPid', 'tags', 'thumbs', 'timestamp', 'isQuestion'];
  const complete = (data, link) => {
    const out = { ...data };
    if (link && !link.touched) {
      for (const [k, v] of Object.entries(link.data)) if (!OURS.includes(k) && (out[k] === undefined || out[k] === null || out[k] === '')) out[k] = v;
      const type = typeOf(link.data.title);
      if (link.byControl && type && out.title && !typeOf(out.title)) out.title = `${type} | ${out.title}`;
    }
    if (out.title) out.title = once(out.title);
    return out;
  };

  /* ----- החזרה לעורך המלא של הפורום ----- */
  const linked = new Map(); // העורך הפתוח -> הפוסט הממתין
  const me = crypto.randomUUID();
  async function full(j) {
    const C = await W.app.require('composer');
    const { data } = j, isTopic = j.route === '/topics', fix = isEdit(j);
    const key = fix ? 'pid' : isTopic ? 'cid' : 'tid', target = fix ? pidOf(j) : data[key];
    if (Object.values(C.posts).some(x => x && x[key] !== undefined && String(x[key]) === String(target))) return toast('יש כבר עורך פתוח באותו מקום. שלח או סגור אותו קודם');
    if (!await be('hold', j.id, me)) return toast('הפוסט כבר נשלח, בשליחה, או פתוח בעורך בלשונית אחרת');
    if (panel) panel.close();
    const had = new Set(Object.keys(C.posts));
    const wait = async fn => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise(f => setTimeout(f, 100)); } return null; };
    try {
      const orig = fix ? await look(base, target) : null;
      if (fix) C.editPost({ pid: target, body: data.content, ...(orig.main ? { title: data.title } : {}) });
      else if (isTopic) C.newTopic({ cid: data.cid, title: data.title, body: data.content, tags: (data.tags || []).map(t => (t && t.value) || t), thumbs: data.thumbs || [] });
      else C.newReply({ tid: data.tid, toPid: data.toPid, title: j.title, body: data.content });
      const uuid = await wait(() => Object.keys(C.posts).find(u => !had.has(u) && String(C.posts[u][key]) === String(target)));
      if (!uuid) throw new Error('no composer');
      linked.set(uuid, { id: j.id, at: j.at, data, orig });
      const el = await wait(() => document.querySelector(`.composer[data-uuid="${uuid}"][data-nb-later]`));
      if (!el) throw new Error('no composer');
      toast(fix && !alike(orig, j.orig) ? 'הפוסט השתנה בפורום מאז שתזמנת. אם תשלח, התיקון שלך יחליף את הגרסה שם' : 'הפוסט מושהה בזמן העריכה. לסיום: שליחה מאוחר יותר, או שליחה', 12e3);
      const text = el.querySelector('textarea'), title = el.querySelector('input.title');
      if (text.value !== data.content) { text.value = data.content; W.jQuery(text).trigger('input'); }
      if (fix && orig.main) { // העורך עולה עם התגיות והתמונות שבפורום, ולא עם אלה שבתיקון
        const box = W.jQuery(el).find('.tags').first();
        if (box.tagsinput && Array.isArray(data.tags) && tagsOf(box.tagsinput('items')) !== tagsOf(data.tags)) { box.tagsinput('removeAll'); data.tags.forEach(t => box.tagsinput('add', (t && t.value) || t)); }
        if (data.thumbs && C.posts[uuid]) C.posts[uuid].thumbs = data.thumbs;
      }
      if (title && (!fix || orig.main)) {
        const type = typeOf(data.title), form = j.form;
        // אחרי עריכה ברשימה הכותרת העדכנית היא זו שבפוסט, ולא זו שבתמונת המצב
        const raw = form && typeOf(form.title) !== type ? bare(data.title) : data.title;
        title.value = raw;
        // השדות הנוספים עולים לפעמים רגע אחרי העורך
        if (form && form.fields.length) for (let i = 0; i < 25 && !refill(el, form.fields); i++) await new Promise(f => setTimeout(f, 100));
        title.value = raw;
        const shown = form && fields(el).some(x => (x.tagName === 'SELECT' ? x.selectedOptions[0] && words(x.selectedOptions[0]) : words(x)) === type);
        if (type && !shown) {
          let pick = null; // עד שנמצא בורר, הסוג נשאר גלוי בכותרת
          for (let i = 0; i < 25 && !pick; i++) { pick = typePick(el, type); if (!pick) await new Promise(f => setTimeout(f, 100)); }
          if (pick) {
            if (typeOf(title.value) === type) title.value = bare(title.value);
            if (linked.has(uuid)) linked.get(uuid).byControl = true;
            pick();
          }
        } else if (shown && linked.has(uuid)) linked.get(uuid).byControl = true;
      }
      const link = linked.get(uuid);
      const mark = e => { if (link && e.isTrusted && e.target.closest && !e.target.closest(SKIP) && !e.target.matches('textarea,input.title')) link.touched = true; };
      el.addEventListener('change', mark, true);
      el.addEventListener('click', e => { if (e.target.closest && e.target.closest('.dropdown-item,option,[role="option"],label,li a')) mark(e); }, true);
      const ask = data.isQuestion && el.querySelector('[data-action="ask-as-question"]');
      if (ask && !ask.querySelector('.fa-circle-check')) ask.click();
      if (C.posts[uuid]) C.posts[uuid].modified = true;
    } catch (e) {
      for (const [u, x] of linked) if (x.id === j.id) linked.delete(u);
      await be('free', j.id); toast('העורך לא נפתח. הפוסט נשאר ברשימה כמו שהיה');
    }
    refresh();
  }
  const letGo = async uuid => { const x = linked.get(uuid); if (!x) return; linked.delete(uuid); await be('free', x.id); refresh(); };
  W.jQuery(W).on('action:composer.discard', (e, d) => { if (d) letGo(d.post_uuid); });
  W.addEventListener('pagehide', () => { for (const x of linked.values()) be('free', x.id); });
  // שליחה רגילה מתוך העורך: הרשומה הממתינה מסומנת לפני הבקשה, כדי שלא יישלח פעמיים
  const direct = async (uuid, data, go) => {
    const { id } = linked.get(uuid);
    if (!(await be('list')).some(j => j.id === id)) { linked.delete(uuid); return go(); }
    if (!await be('leave', id, data)) { linked.delete(uuid); throw new Error('הגרסה הקודמת של הפוסט כבר נשלחה. לחיצה נוספת על שליחה תשלח גם את זו'); }
    let res;
    try { res = await go(); } catch (e) { await be('left', id, 'doubt'); throw e; }
    const body = await res.clone().json().catch(() => null), r = body && body.response;
    if (res.ok && r) { linked.delete(uuid); await be('left', id, 'sent', r.queued ? '' : base + (data.tid || data.pid ? `/post/${r.pid}` : `/topic/${r.slug || r.tid}`)); }
    else await be('left', id, res.status >= 400 && res.status < 500 && body && body.status ? 'refused' : 'doubt');
    refresh();
    return res;
  };

  /* ----- חיבור לעורך: לוחצים "שליחה" בשביל המשתמש, ותופסים את הבקשה לפני שהיא יוצאת ----- */
  let armed = null; // { uuid, take }
  const target = (url, method) => {
    const path = new URL(url, location.href).pathname, kind = String(method || '').toLowerCase();
    const m = kind === 'post' ? /\/api\/v3(\/topics(?:\/[^/]+)?)$/.exec(path) : kind === 'put' ? /\/api\/v3(\/posts\/\d+)$/.exec(path) : null;
    return m && m[1];
  };
  const grab = (url, method, body) => {
    const m = armed && target(url, method);
    if (!m || m.startsWith('/posts/') !== armed.fix) return null;
    let data;
    try { data = JSON.parse(body); } catch (e) { return Promise.reject(new Error('התזמון נכשל, ודבר לא נשלח')); }
    if (data.uuid && data.uuid !== armed.uuid) return null;
    const { take } = armed; armed = null;
    return take(m, data);
  };
  const realFetch = W.fetch;
  W.fetch = function (u, o) {
    const url = String((u && u.url) || u);
    const caught = armed && o && grab(url, o.method, o.body);
    if (caught) return caught;
    const go = () => realFetch.apply(this, arguments);
    if (linked.size && o && target(url, o.method)) {
      let data;
      try { data = JSON.parse(o.body); } catch (e) { /* לא פוסט */ }
      if (data && linked.has(data.uuid)) {
        const full = complete(data, linked.get(data.uuid));
        return direct(data.uuid, full, () => realFetch.call(this, u, { ...o, body: JSON.stringify(full) }));
      }
    }
    return go();
  };
  const realAjax = W.jQuery.ajax; // גרסה 2 של נודביבי
  W.jQuery.ajax = function (o) {
    const p = armed && o && typeof o === 'object' && grab(o.url, o.method || o.type, o.data);
    if (!p) return realAjax.apply(this, arguments);
    const x = { done: () => x, fail: f => { p.catch(e => f({ responseJSON: { error: e.message } })); return x; } };
    return x;
  };
  document.addEventListener('click', e => { if (e.isTrusted && e.target.closest && e.target.closest('.composer-submit')) armed = null; }, true);

  const origs = new Map(); // עורך של פוסט קיים -> מה שהיה בפורום כשנפתח
  // הפורום יכול להגביל את הזמן שמותר לערוך בו פוסט
  const lastEdit = post => {
    const d = W.ajaxify.data, sec = Number(d.postEditDuration);
    return sec > 0 && post.timestamp && !(d.privileges && d.privileges.isAdminOrMod) ? Number(post.timestamp) + sec * 1000 : Infinity;
  };
  function later(C, uuid, btn) {
    const link = linked.get(uuid);
    askTime(at => {
      const post = C.posts[uuid];
      if (!post || btn.disabled) return toast('העורך עסוק. נסה שוב');
      const fix = post.action === 'posts.edit';
      if (fix && at > lastEdit(post)) return toast(`בפורום הזה אפשר לערוך את הפוסט רק עד ${when(lastEdit(post))}, אז התיקון לא יתקבל בשעה שבחרת`, 12e3);
      const form = snap(btn.closest('.composer'));
      armed = { uuid, fix, take: async (route, sent) => {
        const data = complete(sent, link);
        const mobile = ['xs', 'sm'].includes(C.bsEnvironment) || (W.ajaxify.data.template && W.ajaxify.data.template.compose);
        try {
          const orig = fix ? (link && link.orig) || await origs.get(uuid) || await look(base, post.pid) : null;
          await save(route, data, plain(data.title || post.title), at, link && link.id, form, orig);
        } catch (e) { throw new Error(e.message === GONE ? GONE : 'התזמון נכשל, ודבר לא נשלח'); }
        linked.delete(uuid);
        // סוגרים את העורך בלי למחוק תמונות ממוזערות שהפוסט עוד צריך
        const T = await W.app.require('topicThumbs').catch(() => null) || {};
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
    }, false, link && link.at);
  }

  function decorate() {
    const boxes = document.querySelectorAll('.composer[data-uuid]:not([data-nb-later])');
    if (boxes.length) {
      W.app.require('composer').then(C => boxes.forEach(el => {
        const uuid = el.dataset.uuid, post = C.posts[uuid];
        if (!post || el.dataset.nbLater) return;
        el.dataset.nbLater = '1';
        if (post.action === 'posts.edit') {
          if (!/^\d+$/.test(post.pid)) return;
          origs.set(uuid, look(base, post.pid).catch(() => null));
          be('list').then(l => { if (!linked.has(uuid) && l.some(j => isEdit(j) && pidOf(j) === String(post.pid) && !['sent', 'editing'].includes(j.state))) toast('כבר מחכה תיקון לפוסט הזה. אפשר לפתוח אותו מרשימת הממתינים', 12e3); }).catch(() => {});
        }
        el.querySelectorAll('.composer-submit').forEach(btn => {
          const go = e => { e.preventDefault(); later(C, uuid, btn); };
          const mark = () => h('i', { className: 'fa fa-fw fa-clock-o' });
          const menu = !btn.closest('.mobile-navbar') && btn.parentElement.querySelector('.dropdown-menu');
          if (menu) {
            menu.append(h('li', {}, h('a', { className: 'dropdown-item rounded-1 nb-later-item', href: '#', role: 'menuitem', onclick: go }, mark(), ' שליחה מאוחר יותר')));
            for (let x = menu; x !== btn.parentElement; x = x.parentElement) x.classList.remove('hidden');
            btn.classList.remove('rounded-1');
          } else {
            btn.after(h('button', { type: 'button', className: btn.className.replace('composer-submit', 'nb-later-item'), title: 'שליחה מאוחר יותר', onclick: go }, mark()));
          }
        });
      }));
    }
    // תיבת התגובה המהירה בתחתית נושא
    const qb = document.querySelector('[component="topic/quickreply/button"]:not([data-nb-later])');
    if (qb && W.ajaxify.data.tid) {
      qb.dataset.nbLater = '1';
      const { tid } = W.ajaxify.data;
      const title = plain(W.ajaxify.data.titleRaw || W.ajaxify.data.title);
      qb.before(h('button', { type: 'button', className: 'btn btn-sm btn-primary nb-later-item', title: 'שליחה מאוחר יותר', onclick: () => {
        const text = document.querySelector('[component="topic/quickreply/text"]');
        const content = text.value.trimEnd();
        if (content.trim().length < Math.max(1, Number(W.config.minimumPostLength))) return toast('התגובה קצרה מדי');
        if (content.length > Number(W.config.maximumPostLength)) return toast('התגובה ארוכה מדי');
        askTime(at => save('/topics/' + tid, { tid, content }, title, at).then(() => { text.value = ''; W.jQuery(text).trigger('keyup'); }, () => toast('התזמון נכשל, ודבר לא נשלח')));
      } }, h('i', { className: 'fa fa-fw fa-clock-o' })));
    }
  }
  /* ----- הפעלה ----- */
  tell = j => {
    const [t, more] = said(j);
    toast(`${t}: ${j.title}${more ? '. ' + more : ''}`, 15e3);
    if (W.Notification && W.Notification.permission === 'granted') { try { new W.Notification(t, { body: j.title }); } catch (e) { /* אין הודעות */ } }
  };
  const move = async () => { // מי שעבר מהסקריפט לתוסף: הממתינים עוברים איתו, ונמחקים כאן רק אחרי שהגיעו
    for (const j of await all(base)) {
      const m = j.state === 'moving' ? j : await change(base, j.id, x => (busy(x) || x.state === 'editing' ? undefined : { ...x, state: 'moving', was: x.state }));
      if (!m) continue;
      try { await be('add', calm(m)); } catch (e) { await change(base, j.id, x => (x.state === 'moving' ? calm(x) : undefined)); continue; }
      await ops.del(base, j.id);
    }
  };
  const beat = async () => {
    try {
      const got = await heal(base).catch(() => ({ back: [], soon: [] })); // תקלה בגיבוי לא עוצרת שליחה
      soon = got.soon;
      if (got.back.length) toast(got.back.length === 1 ? 'פוסט אחד שוחזר מהגיבוי' : `${got.back.length} פוסטים שוחזרו מהגיבוי`, 15e3);
      for (const x of linked.values()) await be('hold', x.id, me);
      if (ext) await move();
      else {
        const many = queueOf((await all(base)).filter(mine), Date.now()).length;
        if (many > 1 && !told) toast(`${many} פוסטים יוצאים עכשיו לבד, אחד אחרי השני`, 12e3);
        told = many > 1;
        for (const j of await all(base)) if (j.state === 'moving') await change(base, j.id, x => (x.state === 'moving' ? { ...calm(x), check: x.born || 1 } : undefined));
        moving = await tick(base);
      }
    } catch (e) { console.warn('nb-later', e); }
    refresh();
  };
  let beating = false, moving = false, told = false;
  const safeBeat = async () => { if (beating) return; beating = true; moving = false; try { await beat(); } finally { beating = false; } if (moving) setTimeout(safeBeat, 3000); };
  setInterval(safeBeat, 15e3);
  W.addEventListener('resize', () => setTimeout(place, 300));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) safeBeat(); });
  safeBeat().then(async () => {
    if (W.app.user.uid > 0) return;
    const n = (await be('list')).filter(j => j.state === 'wait').length;
    if (n) toast(`${n === 1 ? 'פוסט אחד מחכה' : n + ' פוסטים מחכים'} לשליחה. צריך להתחבר לפורום כדי שיישלחו`, 15e3);
  }).catch(() => {});

  /* ----- תצוגה, אחרי שהשליחה כבר פועלת ----- */
  const show = () => { for (const f of [place, decorate]) { try { f(); } catch (e) { console.warn('nb-later', e); } } };
  let due;
  new MutationObserver(() => { if (!due) due = setTimeout(() => { due = 0; show(); }, 200); }).observe(document.body, { childList: true, subtree: true });
  show();
}
})();
