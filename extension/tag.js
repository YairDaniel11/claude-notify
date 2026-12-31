// ==UserScript==
// @name         תיוג מפתחי תוספים - פורום אוצריא
// @namespace    otzaria-plugin-tag
// @version      1.2
// @description  כותבים @ ושם של תוסף לאוצריא, והמפתח שלו מתויג
// @match        https://otzaria.org/forum*
// @run-at       document-idle
// @noframes
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @downloadURL  https://raw.githubusercontent.com/YairDaniel11/claude-notify/otzaria-tag/otzaria-tag.user.js
// @updateURL    https://raw.githubusercontent.com/YairDaniel11/claude-notify/otzaria-tag/otzaria-tag.user.js
// ==/UserScript==

// אותו קובץ משמש גם כסקריפט טמפרמונקי וגם כתוסף לדפדפן.
(() => {
'use strict';
const VERSION = '1.2';
const W = typeof unsafeWindow === 'undefined' ? window : unsafeWindow; // הדף עצמו
const root0 = document.documentElement;
if (!W.jQuery || root0.dataset.otzariaTag) return; // הסקריפט והתוסף מותקנים יחד: רק אחד פועל
root0.dataset.otzariaTag = '1';
const LIST = 'https://raw.githubusercontent.com/YairDaniel11/claude-notify/otzaria-tag/developers.txt';
const EDIT = 'https://github.com/YairDaniel11/claude-notify/edit/otzaria-tag/developers.txt';
const STALE = 3 * 3600e3;
const BUILTIN = `6b2ccbd3f912a85d8a814d32 | מחשבון לימוד | | בחנות: Rivka-Or
6b202f0331547d8d204e6050 | גלילה אוטומטית | | בחנות: חיים מנדלסון
6b191aefa61995c401bc8021 | הספרייה שלי | | בחנות: חיים מנדלסון
6aff4e5f478593343c5c5e35 | חידושים אישיים | | בחנות: חיים מנדלסון
6b20458a31547d8d204e72fe | שינון חזותי | | בחנות: חיים מנדלסון
6b1edbb1496767f325ef04fa | אנצ׳ תורנית | | בחנות: חיים מנדלסון
6b28e8fcfc599f634c5f0320 | עיון ההלכה | | בחנות: חיים מנדלסון, על בסיס של יאיר דניאל
6b057e56cac288ea4d0f3d52 | רשימת הספרים | | בחנות: יוצר התוסף
6b035e4973254e78d661e235 | סדורה | | בחנות: סדורה
6aed952f3cbc08d9e57dd4b5 | מקשר | | בחנות: מ. ל.
6aa319a66c625da22c9f4277 | פתחי תורה | | בחנות: מ. ל.
6b192104a61995c401bc8533 | ויקי אוצריא | | בחנות: מ.ל.
6af0784483a61cf29bdb5486 | זית לאוצריא | | בחנות: מ. ל.
6ade2397afc55cf35f0568ca | סיום מסכתות | | בחנות: מחבר התוסף
6b2d69a458df61e7c8f64e01 | צורת הדף חיה | | בחנות: ש.ל.; אולי SHIMI (נושא 3482)
6b2bc533f912a85d8a80c0ac | ממשק לאוצריא | | בחנות: ש.ל.
6b27dbf29378dc6fd200a2f7 | בקיא ועקבי | | בחנות: Otzaria Smooth Reader
6b2478f70d099b60a308834c | דורות הנבואה | | בחנות: דורות הנבואה
6b1dce85a61995c401be56eb | כרטסת | | בחנות: יוסף
6b04871873254e78d662495c | עורך עלונים | | בחנות: bookeditor
6af3b7b03d1fe1481c661b49 | ושננתם | | בחנות: ושננתם
6af261e73d1fe1481c65a536 | לפי מחבר | | בחנות: משתמש אוצריא
6ae396c2cf10ac6e58b7b4b0 | עורך ספרים | | בחנות: עורך ספרים
6a9342ce60ff32edf765ec31 | וורד לאוצריא = וורד | י. פל., נתנאל_26 | חנות; נושא 2297
6a6069b8dd175558ae6e4071 | מרקר | מיכאלוש | חנות; נושא 2057
6b153c1b749f0a2a342b0ef5 | סימניה ללימוד | לב טוב | חנות; נושא 3280
6b30520fdfb74eed7526868c | צורת הדף וילנא | עירא היאירי | חנות
6b2ffb2cdfb74eed75262781 | גישה מהירה | שערי בינה | חנות
6b2abed3f0af0c773d0c3078 | פתיחה בצילום | צבי דורש ציון | חנות; נושא 3458
6b2a9e84f0af0c773d0c1b1f | סימניה פשוטה | צבי דורש ציון | חנות
6b1ffe0931547d8d204e3dbb | אליבא דגמרא | פשוט אני | חנות; נושא 3364
6b1e8ab8b58239433f010490 | מחברת עירובין | מיכאל א | חנות; נושא בדיונים
6b1d7fdca61995c401be0675 | הבוחן | אליבא דקוד | נושא 3332
6b1a8c09a61995c401bd4a9d | דף ומפרשיו | אליבא דקוד | נושא 3325
6b195552a61995c401bca55e | מפרשים בגלילה | זונדל | חנות; נושא 3143
6b0b272709fee7cddff206b9 | מיקוד ללימוד | סנאי | חנות; נושא 3217
6b0680234b9f41b9c7e77644 | טבלת מחלוקות | צ'יקאבער | נושא 3196
6b0610704b9f41b9c7e75922 | סייר קבצים | חד בדרא, יאיר דניאל | חנות; נושא 2697
6b0222a773254e78d66156b5 | חלקי בתורה | איש־שלו' | נושא 3139
6b000a8716c01fd12659be73 | ועתה כתבו | יאיר 25 | נושא 3125
6affa59e478593343c5c9529 | מבנה הסוגיא | לב טוב | נושא 3122
6aff68a7478593343c5c7290 | טבלת שיטות | אליבא דקוד | חנות
6afda82a14ebe0bef1e24b6a | אליבא דהלכתא | פשוט אני | נושא 3099
6afcc46f72f05627e2836a9d | מי מביא? | הקלדתי וברחתי, עבדא דקוב"ה | נושאים 3155, 3441
6aed2b913cbc08d9e57dbc92 | מוסיף+ | אברהם mch | חנות; נושא 3001
6aebaa28b29cb6b885e329a7 | צורת הדף | u88 | חנות; נושא 2969
6ae97c22adbd68bf1506932e | קורא קטן | סנאי | נושא 2941
6ae7d6d59f8b919ec601bb14 | בית המקדש | יוני מאיר, יוסי כהן | חנות; נושא 3361
6ae7b0d99f8b919ec601ae06 | מעקב שעות | הקלדתי וברחתי, עבדא דקוב"ה | חנות; נושא 3006
6adb6c172917198d73997cab | משפחות יבמות | dakulefsky | חנות (DanTheMan); נושא 3071
6ad506140cdf81fe86356ebb | פרק-פרק | בינו נא זאת | נושא 2789
6ad1dbbcb9775d9e1a5d7ea4 | מצב קריאה | חד בדרא | נושא 2763
6ad16094b9775d9e1a5d753e | ישלים פרשיותיו | יאיר 25 | חנות; נושא 2682
6acaaea3b9775d9e1a5c4a9f | בית אוצריא שלי | אברהם mch | חנות
6ac8e610c5408f26b6a7b465 | ציר זמן | אברהם mch | חנות
6ac6d312ee55baf8160bd90c | תיקוני ספרים | יהודה זקש | חנות; נושא 2659
6ac38f9d9c1db72cdfc7b781 | סרגל פוקוס | מעמע | חנות (lodbig); נושא 2553
6abfbb96f4aadb0d88fd755a | בר אילן | מיכאלוש | חנות; נושא 2592
6abac8b183e20a456bbcd949 | מקשר מקורות | u88 | חנות; נושא 2511
6ab67659325e18d8b6fe3fc6 | כתובה ומסורה | איש־שלו' | נושא 2501
6a99d30f45c872077744587e | שמירת סדרים | יעקבישראל | חנות
6a968d512015010b42b0c6f9 | דף הבית | shishko | חנות; נושא 2324
6a79d319995edd3bf893cb7d | שערי תורה | shishko | חנות; נושא 2203
6a746e36f839853ad1437266 | קניין הרגלים | הלומד | חנות; נושא 1737
6a6be00af839853ad1434845 | שני טורים | D9, חד צורבא, חד בדרא | חנות; נושאים 1231, 2039
6a673fa6dd175558ae6f341d | תוכן עניינים | יאיר | חנות; נושא 2027
6a498b2291e0549779732e18 | על הדף | סנאי | חנות (בית היוצר); נושא 1787
6a3b41de42427e3be09afcba | ביוגרפיות | יאיר דניאל | חנות; נושא 1688
6a313ffbb3f53b688248fa40 | קידוש החודש | פלמנמוני | חנות; נושא 1629
6a13825361e95da124c2998a | שומר השם | יוסי כהן | חנות; נושא 1406
6a12e6f861e95da124c2706e | שיטת המזומנים | נתנאל_26 | חנות
6a065bf973017aa99d98e4a1 | מעקב לימוד + | יאיר דניאל, יוסי כהן, סנאי | חנות; נושאים 1317, 1332
69f7352651cbea51b5a175a5 | שעון נוכחות | מעמע | חנות (lodbig)
69f734cd51cbea51b5a17588 | מראי מקומות | מעמע | חנות (lodbig); נושא 1111
69f7348851cbea51b5a17575 | דפי מקורות | מעמע | חנות (lodbig); נושא 1099
69f7341d51cbea51b5a1755c | הקפאת לימוד | מעמע | חנות (lodbig)
69f733c051cbea51b5a17512 | מעשר כספים | מעמע | חנות (lodbig); נושא 1156
6b2e3c5fe94b8dc57dd1c3f9 | כרטיסייה חדשה | פשוט אני | חנות
6b2c0f5cf912a85d8a80f1b9 | קונקורדנציה | חד בדרא | חנות (Hadabadra); נושא 2888
6b2a1d67e9e3c241d56ad703 | אברך | חד בדרא | חנות (Hadabadra); נושא 3490
6b281345fc599f634c5e8242 | יסודות התפילין | אריאל גולדפרב | חנות; נושא 3428
6b2739457af99857b8f98872 | האויצר = האוצר | איש־שלו' | חנות (Bshlomecha); נושא 3430
6b26cf95e67ffd0d9eee3193 | הדפסה משודרגת | Motele | נושא 3388
6b21891582d3c9caf0e4162f | כתבן | chaimeisen, חד בדרא | חנות; נושא 3323
6b2084c131547d8d204eab63 | הלוח היהודי | דנדי | נושא 3322
6b0c8c47a2f0c9ab8cec1dce | הספקים | האלפסי | חנות; נושא 3229
6b08797be4df3de605b14b55 | שתי הלכות ביום | צ'יקאבער | נושא 3213
6b05ad174b9f41b9c7e71a9c | מראות תורה | פשוט אני | חנות; נושא 3190
6b00280273254e78d661035e | חיפוש בדיבור | יעקבישראל | חנות; נושא 2916
6aff5d64478593343c5c6c63 | בונה סוגיות | אליבא דקוד | חנות; נושא 3115
6afac5c2d50489242e947494 | המשנה המסורה | איש־שלו' | חנות (Bshlomecha); נושא 3064
6af8c3b6f7bcfdec688ec5d0 | שינון משניות | אריאל גולדפרב | חנות; נושא 3052
6af5c07506096e8fb9b1aaa1 | טהרת כהנים | חד בדרא | חנות (כמו במקוואות)
6af237493d1fe1481c6588fe | שומר מסך | חד בדרא | חנות; נושא 2986
6aeba189b29cb6b885e32432 | ברכת המזון | א.מ.ש.ט. | חנות (שיח רינה); נושא 2918
6aeb8837b29cb6b885e31648 | מבנים | יצחק בן צבי | חנות
6ae7cc6a9f8b919ec601ba2a | חיפוש טבלאי | סנאי, י. פל. | חנות
6ae1ecaaa5b2895a3ed488cf | מה אשיב | סנאי | חנות (בית היוצר); נושא 2900
6add35e32917198d739993b1 | ערכי המקדש | סנאי | חנות (בית היוצר); נושא 2843
6ad9c9c92917198d739939b7 | מקוואות | חד בדרא | נושא 2824
6ad93b5d2917198d73992a9d | גבולות עירוב | חד בדרא | נושא 2825
6ad5db0ee10acf2cfe1d42cb | המקרא כמסורה = מקרא כמסורה | איש־שלו' | חנות (Bshlomecha); נושא 2787
6ad523b80cdf81fe86357607 | מבואות הש״ס | dakulefsky | חנות (DanTheMan)
6ad4c9950cdf81fe863560ab | ארמית לעברית | dakulefsky | חנות (DanTheMan); נושא 3071
6ace80f3b9775d9e1a5d0a69 | ארמית לאנגלית | dakulefsky | חנות (DanTheMan); נושא 3071
6acd7405b9775d9e1a5cea82 | גימטריא מתקדמת | dvdhll | חנות (לשקוד); נושא 2773
6acd7058b9775d9e1a5ce96d | לשקוד | dvdhll | חנות; נושא 2773
6acc0723b9775d9e1a5ca0fd | ספריית PDF+OCR | חד בדרא, מעמע | חנות
6ac80057bd083fcc18562fa0 | כיוון תפילה | חד בדרא | חנות (Hadabadra); נושא 2662
6ac79e8bbd083fcc18561dce | מקורות ונושאים | סנאי | נושא 2676
6ac4d771622f49019c702f1b | כלי עתים לבינה = לוח עתים לבינה | יוסי | חנות; נושא 2574
6ac3818b9c1db72cdfc7b428 | תמונות MDY | יאיר | חנות; נושא 2566
6abd962f389aca5084243bda | איסור והיתר | u88 | חנות
6abb760983e20a456bbcdf76 | מועדי ישראל | יעקבישראל | חנות; נושא 2498
6ab6731d325e18d8b6fe3fb5 | השמועה ממקורה | איש־שלו' | חנות (Bshlomecha)
6a9746967357145774f910df | קטלוג הספרים | shishko | חנות; נושא 2431
6a7c8f8e0fed41559660acd7 | ביוגרפיות+ | יאיר דניאל | חנות
6a759687995edd3bf893afa4 | פרפראות לתנ״ך | צור | חנות; נושא 2144
6a750599995edd3bf893ac50 | לוח לנשואים = מעקב וסתות | צור | חנות; נושא 2141
6a671db1dd175558ae6f20ac | עינים למקרא | חד בדרא | חנות (Hadabadra); נושא 2200
6a5e6031dd175558ae6dc00b | מקומות בתנ״ך+ | חד בדרא, נתנאל_26 | חנות
6a5a22be770bde37d823b70c | יוצר דפי תפילה | יאיר | חנות; נושא 1932
6a57b284db5dcef1977677d1 | צופה PDF+OCR | חד בדרא | חנות; נושא 2706
6a5110052dbf0d7bcb08ab8e | יומא דהילולא | יאיר דניאל | נושא 1851
6a37deea215070f0c10c7b01 | סידורון | י. פל., יאיר דניאל | חנות; נושא 1613
6a065caa73017aa99d98e4d9 | דיווח באגים | יאיר דניאל | חנות; נושא 1312
6a046c40ac3cf8ffe1582035 | קורא ZIM | האדם החושב, יאיר דניאל | חנות; נושאים 1327, 1919
6a00995054ae49eaed8d7033 | ניקוד אוטומטי | יאיר דניאל | חנות; נושא 1287
6a0081ae54ae49eaed8d6a73 | הורדת ספרים | יאיר דניאל | חנות; נושא 1288
6af8fa982cf13fc3ec93ff45 | פתקים ותזכורות | יהודי צדיקY | חנות; נושא 3086
6acd86e8b9775d9e1a5ceaa9 | ייצוא EPUB | האדם החושב | חנות (zevisvei); נושא 1361
6ad1d411b9775d9e1a5d7c5e | מחלוקות התנאים | האדם החושב | חנות (zevisvei); נושא 1361
6ad1d396b9775d9e1a5d7c51 | מניין המצוות | האדם החושב | חנות (zevisvei); נושא 1361
6b28244bfc599f634c5e9b33 | ש״ס צורת הדף | משה | נושא 3427
6b117b55749f0a2a342a33d7 | מקדש בתלת ממד | yoirchalk | חנות (yoir chalk)
6a16035928bb0eda20a67f53 | שנים מקרא | מיתר 33 | חנות; נושא 1183
6ac8e189c5408f26b6a7b362 | הדרנא | ביוס | נושא 2679
6a73df35f839853ad1436c4e | גבולות הארץ | יאיר דניאל | תיוג זמני
6a01cd9954ae49eaed8dab2a | חנות תוספים = חנות התוספים | פלמנמוני | אושר ידנית
6b0c79e4a2f0c9ab8cec09f0 | חישוב וסתות | הבל הבלים | כתב בפורום שהתוסף שלו`;

/* ---------- הרשימה: מזהה | שם (= שם נוסף) | ניק, ניק | מקור ---------- */
// בלי ניקוד, גרשיים ומקפים, כדי ש"בר-אילן" ו"בר אילן" יהיו אותו שם
const norm = s => s.replace(/[\u05BE\u2010-\u2015_-]/g, ' ').normalize('NFKD').replace(/[\u0591-\u05C7]/g, '')
  .replace(/["'`\u05F3\u05F4\u2018-\u201F.,!?:;()]/g, '').replace(/\s+/g, ' ').replace(/^ /, '').toLowerCase();
const parse = text => text.split(/\r?\n/).flatMap(line => {
  if (/^\s*(#|$)/.test(line)) return [];
  const [id, names, nicks = ''] = line.split('|').map(x => x.trim());
  if (!names) return [];
  const all = names.split('=').map(x => x.trim()).filter(Boolean);
  return [{ id, name: all[0], keys: all.map(n => norm(n).trim()).filter(k => k.length > 1), devs: nicks.split(',').map(x => x.trim().replace(/^@/, '')).filter(Boolean) }];
}).filter(p => p.keys.length);
let list = [];
const gm = typeof GM_setValue === 'function';
const KEY = 'otzaria-tag-list'; // בתוסף: עותק באחסון של הפורום בדפדפן
const saved = () => { try { return JSON.parse(gm ? GM_getValue('list') : localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
const save = v => { try { if (gm) GM_setValue('list', v); else localStorage.setItem(KEY, v); } catch (e) { /* אין מקום: הרשימה בזיכרון */ } };
const load = async force => {
  const s = saved();
  list = parse(s.v === VERSION ? s.text : BUILTIN);
  if (!force && s.v === VERSION && Date.now() - s.at < STALE) return true;
  try {
    const r = await W.fetch(LIST + '?t=' + Math.floor(Date.now() / 6e4), { credentials: 'omit' });
    const text = r.ok ? await r.text() : '';
    const fresh = parse(text);
    if (!fresh.length) return false;
    list = fresh;
    save(JSON.stringify({ v: VERSION, at: Date.now(), text }));
    return true;
  } catch (e) { return false; }
};

/* ---------- ניקים: הצורה שהפורום מזהה, ובדיקה שהניק באמת קיים ---------- */
const base = () => (W.config && W.config.relative_path) || '/forum';
const plainSlug = s => s.trim().toLowerCase().replace(/[^\p{L}\d\s\-_.@]/gu, '-').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
const slugOf = async nick => {
  try { return (await W.app.require('slugify'))(nick) || plainSlug(nick); } catch (e) { return plainSlug(nick); }
};
const seen = new Map();
// מחזיר slug, null כשאין ניק כזה. כשאי אפשר לבדוק (אין רשת) סומכים על הרשימה
const user = nick => {
  if (!seen.has(nick)) seen.set(nick, (async () => {
    const slug = await slugOf(nick);
    try {
      const r = await W.fetch(`${base()}/api/user/${encodeURIComponent(slug)}`, { credentials: 'same-origin' });
      if (r.status === 404) return { slug: null };
      if (r.ok) return { slug: (await r.json()).userslug || slug, sure: true };
    } catch (e) { /* אין רשת */ }
    seen.delete(nick);
    return { slug };
  })());
  return seen.get(nick);
};

/* ---------- חלון וחיווי ---------- */
const CSS = `:host{all:initial}*{box-sizing:border-box;font-family:inherit}
dialog,.t{direction:rtl;font:16px/1.5 system-ui,"Segoe UI",Arial,sans-serif;color:var(--bs-body-color,#212529);background:var(--bs-body-bg,#fff);border:1px solid var(--bs-border-color,#ced4da);border-radius:12px;box-shadow:0 8px 30px #0005}
dialog{padding:18px;min-width:min(320px,90vw);max-width:90vw}dialog::backdrop{background:#0006}
h2{font-size:18px;margin:0 0 2px}p{margin:0 0 12px;opacity:.75;font-size:14px}
button{display:block;width:100%;margin:6px 0 0;padding:9px 14px;font-size:16px;text-align:start;color:inherit;background:transparent;border:1px solid var(--bs-border-color,#ced4da);border-radius:8px;cursor:pointer}
button:hover,button:focus-visible{border-color:var(--bs-primary,#0d6efd);outline:2px solid var(--bs-primary,#0d6efd);outline-offset:-1px}
.all{font-weight:600}.no{border-color:transparent;text-align:center;opacity:.75}
.t{position:fixed;z-index:2147483000;bottom:24px;left:50%;transform:translateX(-50%);padding:10px 16px;max-width:90vw}a{color:var(--bs-link-color,#0d6efd)}`;
const host = () => {
  const h = document.createElement('div');
  const root = h.attachShadow({ mode: 'open' });
  const st = document.createElement('style');
  st.textContent = CSS;
  root.append(st);
  document.body.append(h);
  return { h, root };
};
const make = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
let toast;
const say = (text, link) => {
  if (toast) toast.remove();
  const { h, root } = host();
  const box = make('div', text + ' ', 't');
  box.setAttribute('role', 'status');
  if (link) { const a = make('a', 'לעריכת הרשימה'); a.href = EDIT; a.target = '_blank'; a.rel = 'noopener'; box.append(a); }
  root.append(box);
  toast = h;
  setTimeout(() => h.remove(), link ? 12e3 : 6e3);
};
const ask = plugin => new Promise(done => {
  const { h, root } = host();
  const d = document.createElement('dialog');
  d.append(make('h2', 'את מי לתייג?'), make('p', `המפתחים של ${plugin.name}`));
  const end = v => { d.close(); h.remove(); done(v); };
  const add = (text, v, cls) => { const b = make('button', text, cls); b.type = 'button'; b.addEventListener('click', () => end(v)); d.append(b); };
  plugin.devs.forEach(n => add('@' + n, [n]));
  add(plugin.devs.length === 2 ? 'את שניהם' : 'את כולם', plugin.devs, 'all');
  add('ביטול', null, 'no');
  d.addEventListener('cancel', e => { e.preventDefault(); end(null); });
  d.addEventListener('keydown', e => {
    e.stopPropagation(); // קיצורי המקלדת של הפורום לא ייכנסו לפעולה
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const bs = [...d.querySelectorAll('button')];
    bs[(bs.indexOf(root.activeElement) + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus();
  });
  root.append(d);
  d.showModal();
  d.querySelector('button').focus();
});

/* ---------- החלפת "@שם התוסף" בתיוג ---------- */
let own = false;
const swap = (el, start, old, text) => {
  if (!el.isConnected || el.value.slice(start, start + old.length) !== old) return false; // נערך בינתיים
  const next = el.value.slice(start + old.length, start + old.length + 1);
  if (!next || /[\p{L}\d\-_.@]/u.test(next)) text += ' '; // תו צמוד היה נבלע בתיוג
  const s = el.selectionStart, want = el.value.slice(0, start) + text + el.value.slice(start + old.length);
  own = true;
  try {
    el.focus();
    el.setSelectionRange(start, start + old.length);
    try { document.execCommand('insertText', false, text); } catch (e) { /* הדרך השנייה למטה */ }
    if (el.value !== want) {
      el.value = want;
      el.dispatchEvent(new W.Event('input', { bubbles: true }));
    }
    const at = s >= start + old.length ? s + text.length - old.length : start + text.length;
    el.setSelectionRange(at, at);
  } finally { own = false; }
  if (W.jQuery) W.jQuery(el).trigger('textComplete:select'); // התצוגה המקדימה
  return true;
};
const left = new WeakMap(); // מה שהמשתמש ביטל, כדי לא לשאול שוב על אותו מקום
const running = new Set();
const tag = async (el, start, old, plugin, typed) => {
  const key = start + ':' + old;
  if (running.has(el) || (typed && left.get(el) && left.get(el).has(key))) return;
  running.add(el);
  const drop = () => { if (!left.has(el)) left.set(el, new Set()); left.get(el).add(key); };
  try {
    // הוקלד בלי לבחור מהרשימה, ויש משתמש ששמו בדיוק כך: הכוונה יכולה להיות אליו
    if (typed && (await user(old.slice(1))).sure && !plugin.devs.some(n => norm(n) === norm(old.slice(1)))) return drop();
    if (!plugin.devs.length) { drop(); return say(`המפתח של ${plugin.name} עוד לא ברשימה.`, true); }
    const pick = plugin.devs.length > 1 ? await ask(plugin) : plugin.devs;
    if (!pick) { drop(); return el.focus(); }
    const got = await Promise.all(pick.map(user));
    const miss = pick.filter((n, i) => !got[i].slug);
    const text = got.filter(u => u.slug).map(u => '@' + u.slug).join(' ');
    if (!text) drop();
    else if (!swap(el, start, old, text)) say('הטקסט השתנה בינתיים, ולכן לא נוסף תיוג.');
    if (miss.length) say(`הניק ${miss.join(', ')} לא נמצא בפורום.`, true);
  } finally { running.delete(el); }
};

/* ---------- הרשימה הנפתחת של הפורום: תוספים לצד אנשים ---------- */
const TERM = /(^|[^\p{L}\d@])@([^\s@][^\n@]{0,44})$/u; // רווח מיד אחרי ה-@: כותבים את השם בלי לתייג
const find = term => {
  const q = norm(term);
  if (q.trim().length < 2) return [];
  const rank = p => Math.min(...p.keys.map(k => (k === q.trim() ? 0 : k.startsWith(q) ? 1 : (' ' + k).includes(' ' + q) ? 2 : 9)));
  return list.map(p => [rank(p), p]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).slice(0, 8);
};
const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const join = (ev, data) => {
  const el = data.element && (data.element[0] || data.element);
  if (!el || el.tagName !== 'TEXTAREA' || !Array.isArray(data.strategies)) return;
  // ההשלמה הרגילה של הפורום לאנשים. מחפשים אותה רק בשעת הצורך, כי היא יכולה להתווסף אחרינו
  let people = null, turn = 0;
  const rest = data.strategies;
  const mine = {
    index: 1,
    match(text) {
      const m = TERM.exec(text);
      if (!m || !find(m[2]).length) return null; // אין תוסף כזה: הפורום ממשיך כרגיל
      const r = ['@' + m[2], m[2]];
      r.index = m.index + m[1].length;
      return r;
    },
    search(term, callback) {
      const n = ++turn;
      people = rest.find(s => s !== mine && typeof s.search === 'function' && Object.prototype.toString.call(s.match) === '[object RegExp]' && s.match.test('@אב')) || null;
      const found = find(term);
      const plugins = found.map(([rank, p]) => ({ p, rank }));
      const show = users => {
        if (n !== turn) return;
        const u = users.map(x => ({ u: x }));
        callback(plugins[0].rank === 0 ? [...plugins, ...u] : [...u, ...plugins]);
      };
      if (!people || /\s/.test(term)) return show([]);
      const timer = setTimeout(() => show([]), 500);
      try {
        people.search(term, users => { clearTimeout(timer); show(users || []); });
      } catch (e) { clearTimeout(timer); show([]); }
    },
    template(x, term) {
      if (x.u) return people.template ? people.template(x.u, term) : esc(String(x.u));
      return `<i class="fa fa-fw fa-puzzle-piece"></i> ${esc(x.p.name)} <small class="text-muted">· ${x.p.devs.length ? esc(x.p.devs.join(', ')) : 'המפתח לא ידוע'}</small>`;
    },
    replace(x) {
      if (x.u) return people.replace(x.u);
      const at = el.selectionStart, m = TERM.exec(el.value.slice(0, at));
      if (m) { const start = m.index + m[1].length; setTimeout(() => tag(el, start, el.value.slice(start, at), x.p)); }
      return null; // הטקסט מוחלף אצלנו, אחרי הבחירה
    },
  };
  data.strategies.unshift(mine);
};

/* ---------- שם מלא שהוקלד עד הסוף מתויג גם בלי לבחור מהרשימה ---------- */
const FIELD = '.composer textarea, textarea.write, [component="topic/quickreply/text"]';
const onInput = e => {
  const el = e.target;
  if (own || !el || el.tagName !== 'TEXTAREA' || !el.matches(FIELD)) return;
  if (!/^insert(Text|LineBreak|Paragraph|CompositionText)$/.test(e.inputType || '') || (e.data && e.data.length > 1 && e.inputType === 'insertText')) return;
  const m = /(^|[^\p{L}\d@])@([^\s@][^\n@]{1,44}\n?)$/u.exec(el.value.slice(0, el.selectionStart));
  if (!m) return;
  const t = m[2], start = m.index + m[1].length, whole = norm(t);
  for (let end = t.length - 1; end > 1; end--) {
    if (!/[\p{L}\d+]/u.test(t[end - 1]) || /[\p{L}\d+"'\u05F3\u05F4]/u.test(t[end])) continue; // רק בגבול מילה
    const q = norm(t.slice(0, end)).trim();
    const p = list.find(x => x.keys.includes(q));
    if (!p) continue;
    // אולי זו רק ההתחלה של שם ארוך יותר ("מחברת" ואז "מחברת עירובין")
    if (!t.endsWith('\n') && list.some(x => x.keys.some(k => k.length > q.length && k.startsWith(whole)))) return;
    if (p.devs.length) tag(el, start, '@' + t.slice(0, end), p, true);
    return;
  }
};

W.jQuery(W).on('composer:autocomplete:init', join);
document.addEventListener('input', onInput, true);
const refresh = async () => say(await load(true) ? `הרשימה התעדכנה: ${list.length} תוספים.` : 'אין גישה לרשימה בגיטהאב.');
document.addEventListener('otzaria-tag:refresh', refresh); // מהחלונית של התוסף
if (typeof GM_registerMenuCommand === 'function') {
  GM_registerMenuCommand('לעריכת רשימת המפתחים', () => W.open(EDIT, '_blank', 'noopener'));
  GM_registerMenuCommand('לרענון הרשימה עכשיו', refresh);
}
load();
})();
