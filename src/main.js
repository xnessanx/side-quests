// Side Quests — uppdrag & önskelista för två, synkat via Firebase Firestore.
import './style.css';
import { hasCloud, fb, enablePush, uploadImg, imgUrl, delImg, shrink } from './firebase.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const CATS = {
  hem: { i: '🏠', n: 'Hemmet' },
  handla: { i: '🛒', n: 'Handla' },
  mat: { i: '☕', n: 'Mat & fika' },
  arende: { i: '👕', n: 'Ärenden' },
  hamta: { i: '📦', n: 'Hämta/lämna' },
  fix: { i: '🔧', n: 'Fixa' },
  karlek: { i: '🎁', n: 'Kärlek' },
};

// ---------- Profil (lokalt per telefon) ----------
const P_KEY = 'sq-profile';
let profile = JSON.parse(localStorage.getItem(P_KEY) || 'null');
if (profile && !profile.hh) profile = null; // gammal crew/roll-profil från demon
const saveProfile = () => localStorage.setItem(P_KEY, JSON.stringify(profile));

// ---------- Utseende (B4): tema och textstorlek, per telefon ----------
const UI_KEY = 'sq-ui';
let ui = JSON.parse(localStorage.getItem(UI_KEY) || '{}');
const darkMq = matchMedia('(prefers-color-scheme: dark)');
function applyUi() {
  const d = document.documentElement, dark = ui.theme === 'dark' || (ui.theme !== 'light' && darkMq.matches);
  d.dataset.theme = dark ? 'dark' : 'light';
  if (ui.text === 'lg') d.dataset.text = 'lg'; else delete d.dataset.text;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#141a3d' : '#ffffff');
}
applyUi();
darkMq.addEventListener?.('change', applyUi);

// Hushållskod: 12 tecken utan förväxlingsbara tecken (32^12 ≈ 60 bitar).
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const genCode = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => ABC[b & 31]).join('');
const normCode = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const fmtCode = c => c.match(/.{1,4}/g)?.join('-') ?? c;

// ---------- Datalager ----------
let data = { quests: [], wishes: [], comments: [], templates: [], rewards: [], redeemed: [], purchases: {}, secrets: {}, meta: {} };
let store = null;

function localStore(hh) {
  const key = 'sq-data-' + hh;
  const me = profile.uid || 'me-' + uid();
  const read = () => ({ quests: [], wishes: [], comments: [], templates: [], rewards: [], redeemed: [], purchases: {}, secrets: {}, meta: {}, ...JSON.parse(localStorage.getItem(key) || '{}') });
  const write = d => { localStorage.setItem(key, JSON.stringify(d)); emit(); };
  let cb = () => {};
  const emit = () => cb(read());
  addEventListener('storage', e => e.key === key && emit());
  return {
    mode: 'demo', uid: me,
    async enter(name) {
      const d = read(); const m = d.meta;
      m.members = [...new Set([...(m.members || []), me])]; m.names = { ...m.names, [me]: name }; m.locked ??= false;
      write(d);
    },
    subscribe(f) { cb = f; emit(); },
    add(kind, obj, id = uid()) { const d = read(); d[kind].push({ id, ...obj }); write(d); },
    setSecret(id, x) { const d = read(); if (x) d.secrets[id] = x; else delete d.secrets[id]; write(d); },
    put(kind, id, obj) { const d = read(); if (!d[kind].some(o => o.id === id)) d[kind].push({ id, ...obj }); write(d); },
    update(kind, id, patch) { const d = read(); const x = d[kind].find(o => o.id === id); if (x) Object.assign(x, patch); write(d); },
    remove(kind, id) { const d = read(); d[kind] = d[kind].filter(o => o.id !== id); write(d); },
    setName(name) { const d = read(); d.meta.names[me] = name; write(d); },
    setLocked(v) { const d = read(); d.meta.locked = v; write(d); },
    removeMember(u) {
      const d = read(); d.meta.members = d.meta.members.filter(x => x !== u); delete d.meta.names[u]; d.meta.locked = false;
      d.quests.forEach(q => { if (q.to === u) q.to = 'both'; }); d.wishes = d.wishes.filter(w => w.owner !== u); write(d);
    },
    setBought(id, v) { const d = read(); if (v) d.purchases[id] = true; else delete d.purchases[id]; write(d); },
  };
}

async function firebaseStore(hh) {
  const { fs, db, uid: me } = await fb();
  const root = fs.doc(db, 'households', hh);
  const col = k => fs.collection(root, k);
  return {
    mode: 'cloud', uid: me,
    async enter(name, creating) {
      if (creating) return fs.setDoc(root, { members: [me], names: { [me]: name }, locked: false, created: fs.serverTimestamp() });
      const s = await fs.getDoc(root);
      if (!s.exists()) throw new Error('not-found');
      const m = s.data();
      if (m.members.includes(me)) { if (m.names?.[me] !== name) await fs.updateDoc(root, { ['names.' + me]: name }); return; }
      await fs.updateDoc(root, { members: fs.arrayUnion(me), ['names.' + me]: name });
    },
    subscribe(f) {
      const d = { quests: [], wishes: [], comments: [], templates: [], rewards: [], redeemed: [], purchases: {}, secrets: {}, meta: {} };
      const push = () => f({ ...d, secrets: { ...d.secrets }, quests: [...d.quests], wishes: [...d.wishes], comments: [...d.comments], templates: [...d.templates], rewards: [...d.rewards], redeemed: [...d.redeemed] });
      for (const k of ['quests', 'wishes', 'comments', 'templates', 'rewards', 'redeemed'])
        fs.onSnapshot(col(k), s => { d[k] = s.docs.map(x => ({ id: x.id, ...x.data() })); push(); if (k === 'quests') reveal(); });
      // A7: egna hemligheter live; partnerns hämtas en gång när deadline-dagen kommit (rules nekar innan).
      const sec = x => ({ title: x.title, desc: x.desc || '', reveal: x.reveal.toMillis() });
      fs.onSnapshot(fs.query(col('secrets'), fs.where('by', '==', me)), s => {
        for (const [k, v] of Object.entries(d.secrets)) if (v.mine) delete d.secrets[k];
        s.docs.forEach(x => { d.secrets[x.id] = { ...sec(x.data()), mine: true }; }); push();
      });
      const busy = new Set();
      const reveal = () => d.quests.filter(q => q.sec && q.from !== me && q.due && !d.secrets[q.id] && !busy.has(q.id) && revealAt(q.due) <= Date.now())
        .forEach(q => { busy.add(q.id); fs.getDoc(fs.doc(col('secrets'), q.id)).then(x => { if (x.exists()) { d.secrets[q.id] = sec(x.data()); push(); } }).catch(() => {}).finally(() => busy.delete(q.id)); });
      setInterval(reveal, 6e4);
      fs.onSnapshot(fs.query(col('purchases'), fs.where('viewer', '==', me)),
        s => { d.purchases = Object.fromEntries(s.docs.map(x => [x.id, true])); push(); });
      fs.onSnapshot(root, s => { d.meta = s.data() || {}; push(); }, () => kicked());
    },
    add(kind, obj, id = uid()) { return fs.setDoc(fs.doc(col(kind), id), obj); },
    setSecret(id, x) {
      const ref = fs.doc(col('secrets'), id);
      return x ? fs.setDoc(ref, { by: me, title: x.title, desc: x.desc || '', reveal: fs.Timestamp.fromMillis(x.reveal) }) : fs.deleteDoc(ref).catch(() => {});
    },
    // Deterministiskt id: finns det redan (partnern hann först) nekar rules ändring av from → ignorera.
    put(kind, id, obj) { return fs.setDoc(fs.doc(col(kind), id), obj).catch(() => {}); },
    update(kind, id, patch) { return fs.updateDoc(fs.doc(col(kind), id), patch); },
    remove(kind, id) { return fs.deleteDoc(fs.doc(col(kind), id)); },
    setName(name) { return fs.updateDoc(root, { ['names.' + me]: name }); },
    setLocked(v) { return fs.updateDoc(root, { locked: v }); },
    // Ta bort partnern (förlorad enhet): platsen blir ledig och koden fungerar igen.
    async removeMember(u) {
      await fs.updateDoc(root, { members: [me], ['names.' + u]: fs.deleteField(), locked: false });
      const ops = [fs.deleteDoc(fs.doc(col('tokens'), u))];
      for (const q of (await fs.getDocs(fs.query(col('quests'), fs.where('to', '==', u)))).docs) ops.push(fs.updateDoc(q.ref, { to: 'both' }));
      for (const w of (await fs.getDocs(fs.query(col('wishes'), fs.where('owner', '==', u)))).docs) ops.push(fs.deleteDoc(w.ref));
      await Promise.allSettled(ops);
    },
    setBought(id, v) {
      const ref = fs.doc(col('purchases'), id);
      return v ? fs.setDoc(ref, { viewer: me, at: fs.serverTimestamp() }) : fs.deleteDoc(ref);
    },
  };
}

const loading = () => { $('#app').innerHTML = `<div class="loading" role="status"><div class="title">SIDE QUESTS</div><span class="spin" aria-hidden="true"></span>Ansluter till hushållet…</div>`; };
async function connect() {
  loading();
  try {
    store = hasCloud() ? await firebaseStore(profile.hh) : localStore(profile.hh);
    profile.uid = store.uid;
    await store.enter(profile.name, profile.creating);
  } catch (e) {
    console.error(e);
    toast(profile.creating ? 'Kunde inte skapa hushållet – försök igen' : 'Hittade inget öppet hushåll med den koden');
    profile = null; localStorage.removeItem(P_KEY); return render();
  }
  delete profile.creating; saveProfile();
  let first = true;
  store.subscribe(d => {
    if (!first) notifyNew(data, d);
    first = false;
    data = d;
    render();
    refreshThread();
    checkReminders();
  });
}

// Den här enheten har tagits bort ur hushållet (eller koden finns inte längre).
function kicked() {
  if (!profile) return;
  profile = null; localStorage.removeItem(P_KEY);
  toast('Du är inte längre med i hushållet'); render();
}

function notifyNew(prev, next) {
  const seen = new Set(prev.quests.map(q => q.id));
  const fresh = next.quests.filter(q => !seen.has(q.id) && isMine(q) && q.from !== me());
  if (fresh.length) { toast('📍 NYTT UPPDRAG: ' + fresh[0].title); navigator.vibrate?.([80, 40, 80]); }
  const cseen = new Set(prev.comments.map(c => c.id));
  const c = next.comments.find(c => !cseen.has(c.id) && c.by !== me() && c.q !== thread);
  if (c) toast('💬 ' + nameOf(c.by) + ': ' + c.text.slice(0, 60));
}

// ---------- Påminnelser (medan appen är öppen) ----------
const deadline = due => new Date(due + 'T23:59').getTime();
const localDT = ms => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const askNotify = () => window.Notification?.permission === 'default' && Notification.requestPermission();

function checkReminders() {
  if (!profile || !store) return;
  const now = Date.now();
  for (const q of data.quests) {
    if (q.done) continue;
    for (const r of q.rem || []) {
      const k = `sq-rem-${profile.hh}-${q.id}-${r.at}`;
      if (r.to !== me() || r.at > now || localStorage.getItem(k)) continue;
      localStorage.setItem(k, 1);
      const msg = '⏰ ' + q.title + (q.due ? ' (senast ' + q.due + ')' : '');
      toast(msg); navigator.vibrate?.([200, 100, 200]);
      if (window.Notification?.permission === 'granted')
        navigator.serviceWorker?.ready.then(reg => reg.showNotification('Side Quests', { body: msg, icon: '/icon-192.png', tag: k }))
          .catch(() => new Notification('Side Quests', { body: msg }));
    }
  }
}
setInterval(checkReminders, 30e3);

// ---------- Kommentarer ----------
let thread = null; // id för uppdraget vars kommentarsheet är öppen
const readKey = qid => `sq-read-${profile.hh}-${qid}`;
const commentsOf = qid => data.comments.filter(c => c.q === qid).sort((a, b) => a.at - b.at);
const unread = qid => { const t = +localStorage.getItem(readKey(qid)) || 0; return commentsOf(qid).filter(c => c.by !== me() && c.at > t).length; };

function openThread(q) {
  thread = q.id;
  sheet(`<h2>💬 ${esc(q.title)}</h2><div class="thread"></div>
    <input name="text" required maxlength="500" placeholder="Skriv en kommentar…" autocomplete="off">`, f => {
    const text = f.get('text').trim();
    if (text) store.add('comments', { q: q.id, by: me(), text, at: Date.now() });
    document.querySelector('.sheet input[name=text]').value = '';
    return false;
  }, 'Skicka');
  refreshThread();
}

function refreshThread() {
  const el = document.querySelector('.thread');
  if (!el) return void (thread = null);
  const list = commentsOf(thread);
  el.innerHTML = list.length ? list.map(c => `<div class="cmt ${c.by === me() ? 'me' : ''}"><b>${esc(nameOf(c.by))}</b> ${esc(c.text)}<span class="small">${new Date(c.at).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })}</span></div>`).join('')
    : '<p class="small">Inga kommentarer än.</p>';
  el.scrollTop = el.scrollHeight;
  localStorage.setItem(readKey(thread), Date.now());
  render();
}

// ---------- UI-state ----------
let tab = 'today';
let filter = '';
let more = 'plan'; // B1: senaste vy under Mer
const openQ = new Set(); // B2: expanderade kort
const MORE = ['plan', 'rewards', 'settings'];
const me = () => profile.uid;
// Partnerns uid, eller null tills hen gått med (demo-läget har en låtsaspartner).
const isMine = q => (q.to === me() || q.to === 'both') && (!q.takenBy || q.takenBy === me());
const isFree = q => q.kind === 'free';
const pts = q => (+q.reward || 1) + (isFree(q) ? 1 : 0);
// A6: vem tjänade ♥ på ett klart uppdrag. Gamla 'both' utan doneBy/takenBy räknas båda.
const earned = (q, u) => q.done && (q.doneBy ? q.doneBy === u : q.to === 'both' ? !q.takenBy || q.takenBy === u : q.to === u);
const balance = u => data.quests.filter(q => earned(q, u)).reduce((s, q) => s + pts(q), 0)
  - data.redeemed.filter(r => r.by === u).reduce((s, r) => s + (+r.cost || 0), 0);
const partnerId = () => (data.meta.members || []).find(u => u !== me()) || (store?.mode === 'demo' ? 'demo-partner' : null);
const nameOf = u => data.meta.names?.[u] || (u === me() ? profile.name : 'Partner');

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3000);
}

function dueLabel(d) {
  if (!d) return '';
  const days = Math.round((new Date(d + 'T00:00') - new Date(new Date().toDateString())) / 864e5);
  if (days < 0) return 'FÖRSENAD';
  if (days === 0) return 'IDAG';
  if (days === 1) return 'IMORGON';
  return days + ' DGR';
}

// ---------- Render ----------
function render() {
  if (!profile) return renderSetup();
  const hearts = balance(me());
  const open = data.quests.filter(q => !q.done && isMine(q)).length;

  let body = '';
  if (tab === 'today') body = renderToday();
  else if (tab === 'home') body = renderHome();
  else if (tab === 'quests') body = renderQuests();
  else if (tab === 'wishes') body = renderWishes();
  else if (tab === 'rewards') body = renderRewards();
  else if (tab === 'plan') body = renderPlan();
  else body = renderSettings();
  if (mapInst) { mapInst.remove(); mapInst = null; }

  $('#app').innerHTML = `
    <div class="hud">
      <div class="brand">SIDE QUESTS</div>
      <div class="stats"><span aria-label="Ditt saldo: ${hearts} hjärtan"><b aria-hidden="true">♥</b> ${hearts}</span><span aria-label="${open} öppna uppdrag till dig"><b aria-hidden="true">📍</b> ${open}</span></div>
    </div>
    ${MORE.includes(tab) ? moreSeg() : ''}${body}
    ${tab !== 'settings' ? `<button class="fab" data-act="new" aria-label="Nytt uppdrag">+</button>` : ''}
    <nav class="tabs" aria-label="Huvudmeny">
      ${[['today', '☀️', 'Idag'], ['quests', '📍', 'Uppdrag'], ['home', '🏠', 'Hemmet'], ['wishes', '🎁', 'Önskelista'], ['more', '☰', 'Mer']]
        .map(([k, i, n]) => `<button data-tab="${k}" class="${tab === k || (k === 'more' && MORE.includes(tab)) ? 'on' : ''}"><span class="i" aria-hidden="true">${i}</span>${n}</button>`).join('')}
    </nav>`;
  showImgs();
  if (tab === 'plan' && filter === 'map') drawPlanMap();
}

// ---------- Adressökning (Nominatim/OpenStreetMap) ----------
// Bara på knapptryck (ingen autocomplete) och max en sökning per sekund enligt Nominatims användningsregler.
let geoLast = 0;
async function geocode(text) {
  const wait = geoLast + 1100 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
  geoLast = Date.now();
  const u = new URL('https://nominatim.openstreetmap.org/search');
  Object.entries({ format: 'jsonv2', q: text, countrycodes: 'se', viewbox: '17.2,60.2,19.5,58.7', bounded: 1, limit: 5, 'accept-language': 'sv' })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  try {
    const r = await fetch(u); if (!r.ok) return null;
    return (await r.json()).map(h => ({ lat: +(+h.lat).toFixed(5), lng: +(+h.lon).toFixed(5), name: h.display_name.split(', ').slice(0, 3).join(', ') }));
  } catch { return null; }
}

// ---------- Kalender och karta (A9) ----------
let calM = null, calSel = null, mapView = null, mapInst = null;
const qTitle = q => q.sec ? (secretOf(q) ? '🎁 ' + secretOf(q).title : SECRET) : q.title;
function renderPlan() {
  const seg = ''; // B1: Kalender/Karta väljs i Mer-raden
  if (filter === 'map') {
    const n = data.quests.filter(q => q.geo && !q.done).length;
    return seg + `<div id="qmap" class="qmap"></div><p class="small hint">${n ? `${n} öppna uppdrag på kartan.` : 'Inga uppdrag har en nål än – välj plats på kartan i uppdragsformuläret.'}</p>`;
  }
  const now = new Date();
  calM ||= new Date(now.getFullYear(), now.getMonth(), 1);
  const y = calM.getFullYear(), m = calM.getMonth(), td = today();
  const by = {};
  data.quests.forEach(q => { if (q.due) (by[q.due] ||= []).push(q); });
  const cells = Array((calM.getDay() + 6) % 7).fill('<span></span>');
  for (let d = 1, len = new Date(y, m + 1, 0).getDate(); d <= len; d++) {
    const k = ymd(new Date(y, m, d)), qs = by[k] || [], open = qs.filter(q => !q.done).length;
    cells.push(`<button data-act="calday" data-id="${k}" class="${k === td ? 'today' : ''} ${k === calSel ? 'on' : ''} ${open && k < td ? 'late' : ''}">${d}${qs.length ? `<i>${open || '✓'}</i>` : ''}</button>`);
  }
  const sel = calSel ? by[calSel] || [] : null;
  return seg + `<div class="cal">
    <div class="calhead"><button class="btn ghost small" data-act="calm" data-id="-1" aria-label="Föregående månad">‹</button>
      <b>${calM.toLocaleDateString('sv-SE', { month: 'long', year: 'numeric' })}</b>
      <button class="btn ghost small" data-act="calm" data-id="1" aria-label="Nästa månad">›</button></div>
    <div class="calgrid">${[1, 2, 3, 4, 5, 6, 0].map(x => `<small>${DAYS[x]}</small>`).join('')}${cells.join('')}</div></div>
    ${sel ? `<h3 class="calsel">${esc(calSel)}</h3>` + (sel.length ? sel.map(questCard).join('') : '<div class="empty">Inget den dagen. Tryck + för att lägga till.</div>')
      : '<p class="small hint">Tryck på en dag för att se uppdragen.</p>'}`;
}
function drawPlanMap() {
  const el = $('#qmap'); if (!el) return;
  import('./map.js').then(({ showMap }) => {
    if (!el.isConnected) return;
    const pins = data.quests.filter(q => q.geo && !q.done).map(q => ({ ...q.geo, i: (CATS[q.cat] || CATS.hem).i,
      html: `<b>${esc(qTitle(q))}</b>${q.due ? `<br>⏱ ${esc(q.due)}` : ''}<br>Till: ${esc(q.to === 'both' ? 'Båda' : q.to === me() ? 'Mig' : nameOf(q.to))}` }));
    mapInst = showMap(el, pins, mapView, v => { mapView = v; });
  }).catch(() => toast('Kunde inte ladda kartan'));
}

// ---------- Bilder (A5) ----------
// <img data-img="sökväg"> får src när nedladdnings-URL:en är hämtad (cachas i firebase.js).
function showImgs() {
  document.querySelectorAll('img[data-img]:not([src])').forEach(el => imgUrl(el.dataset.img).then(u => { if (u) el.src = u; else el.remove(); }));
}
async function upload(file) {
  if (!file?.size) return null;
  if (store?.mode !== 'cloud') { toast('📷 Bilder kräver molnläge'); return null; }
  if (!file.type.startsWith('image/')) { toast('Välj en bild'); return null; }
  toast('📷 Laddar upp…');
  try { return await uploadImg(profile.hh, await shrink(file)); } catch { toast('Uppladdningen misslyckades'); return null; }
}
const imgTag = (path, lbl) => path ? `<figure class="qimg"><img data-img="${esc(path)}" alt="${lbl}"><figcaption>${lbl}</figcaption></figure>` : '';

// ---------- Återkommande ----------
const REPS = { day: 'Varje dag', week: 'Varje vecka', '2week': 'Varannan vecka', month: 'Varje månad' };
const DAYS = ['Sön', 'Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör'];
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => ymd(new Date());
// A7: hemligt uppdrag. Titeln i questen är bara en platshållare; riktig text i data.secrets.
const SECRET = '🎁 Hemligt uppdrag';
const revealAt = due => new Date(due + 'T00:00').getTime();
const secretOf = q => {
  const s = q.sec && data.secrets[q.id];
  return s && (q.from === me() || s.reveal <= Date.now()) ? s : null;
};
const hidden = q => q.sec && !secretOf(q);
function nextDue(due, rep) {
  const [y, m, dd] = due.split('-').map(Number), d = new Date(y, m - 1, dd);
  const days = rep.days?.length ? rep.days : null;
  if (rep.every === 'day') d.setDate(d.getDate() + 1);
  else if (rep.every === 'month') { const t = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(t, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
  else if (!days) d.setDate(d.getDate() + (rep.every === '2week' ? 14 : 7));
  else {
    const wd = d.getDay(), mon = x => (x + 6) % 7; // måndag först
    const later = days.filter(x => mon(x) > mon(wd)).sort((a, b) => mon(a) - mon(b))[0];
    if (later != null) d.setDate(d.getDate() + mon(later) - mon(wd));
    else { const first = [...days].sort((a, b) => mon(a) - mon(b))[0]; d.setDate(d.getDate() + 7 - mon(wd) + mon(first) + (rep.every === '2week' ? 7 : 0)); }
  }
  return ymd(d);
}
// Skapa nästa förekomst när en återkommande blir klar. Id {serie}-{due} → ingen dubblett om båda klickar.
function spawnNext(q) {
  if (!q.rep || !q.due || q.sec) return;
  const due = nextDue(q.due, q.rep), ser = q.ser || q.id;
  const to = q.rot && q.to !== 'both' ? (q.to === me() ? partnerId() : me()) || q.to : q.to;
  const n = { title: q.title, cat: q.cat || 'hem', reward: q.reward || 1, kind: q.kind || 'must', to, due, rep: q.rep, ser,
    from: me(), done: false, status: 'new', created: Date.now() };
  for (const k of ['desc', 'loc', 'list', 'geo']) if (q[k]) n[k] = q[k];
  if (q.rot) n.rot = true;
  if (q.items) n.items = q.items.map(i => ({ ...i, d: false }));
  const rem = (q.rem || []).filter(r => r.h).map(r => ({ ...r, at: deadline(due) - r.h * 36e5 }));
  if (rem.length) n.rem = rem;
  store.put('quests', `${ser}-${due}`, n);
}
const repLabel = r => (REPS[r.every] || '') + (r.days?.length ? ' ' + [...r.days].sort((a, b) => (a + 6) % 7 - (b + 6) % 7).map(x => DAYS[x]).join(' ') : '');

function questCard(q) {
  const cat = CATS[q.cat] || CATS.hem;
  const from = nameOf(q.from);
  const isNew = !q.done && Date.now() - q.created < 864e5;
  const s = secretOf(q), hid = hidden(q);
  const mine = isMine(q) && !hid;
  const title = q.sec ? (s ? '🎁 ' + s.title : SECRET) : q.title, desc = q.sec ? s?.desc : q.desc;
  const secl = !q.sec || q.done ? '' : hid ? `<span>🤫 Avslöjas ${esc(q.due || '')}</span>`
    : q.from === me() && q.due && revealAt(q.due) > Date.now() ? `<span>🤫 Hemligt till ${esc(q.due)}</span>` : '';
  const toLbl = q.to === 'both' ? 'Båda' : q.to === me() ? 'Mig' : nameOf(q.to);
  const loc = q.loc ? `<span>📍 <a target="_blank" rel="noopener" href="https://maps.google.com/?q=${encodeURIComponent(q.loc)}">${esc(q.loc)}</a></span>` : '';
  const due = q.due ? `<span>⏱ ${esc(q.due)}</span>` : '';
  const geo = q.geo && !q.done ? `<span>🗺️ <a data-act="mapgo" data-id="${q.id}">Karta</a></span>` : '';
  const repl = q.rep ? `<span>🔁 ${esc(repLabel(q.rep))}${q.rot ? ' · turas om' : ''}</span>` : '';
  const r = !q.done && q.rem?.find(r => r.at > Date.now());
  const took = !q.done && q.takenBy ? `<span>🙋 ${q.takenBy === me() ? 'Jag tar den' : esc(nameOf(q.takenBy)) + ' tar den'}</span>` : '';
  const p = !q.done && q.prop;
  const prop = p ? `<div class="prop">📅 ${p.by === me() ? 'Du föreslår' : esc(nameOf(p.by)) + ' föreslår'} ${esc(p.due)}
    ${p.by === me() ? `<button class="btn ghost small" data-act="pno" data-id="${q.id}">Dra tillbaka</button>`
      : `<button class="btn small" data-act="pyes" data-id="${q.id}">Godkänn</button><button class="btn ghost small" data-act="pno" data-id="${q.id}">Neka</button>`}</div>` : '';
  const rem = r ? `<span>⏰ ${new Date(r.at).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })}${r.to !== me() ? ' → ' + esc(nameOf(r.to)) : ''}</span>` : '';
  // B2: kompakt kort med chips, expandera för detaljer
  const open = openQ.has(q.id), n = commentsOf(q.id).length, u = unread(q.id), its = q.items || [];
  const dl = q.due ? dueLabel(q.due) : '', dcls = q.done ? '' : dl === 'FÖRSENAD' ? 'late' : dl === 'IDAG' ? 'today' : '';
  const status = q.done ? '<span class="tag ok">✓ Klar</span>' : q.takenBy ? `<span class="tag on">🙋 ${q.takenBy === me() ? 'Jag tar den' : esc(nameOf(q.takenBy))}</span>` : isNew ? '<span class="tag new">Ny</span>' : '';
  const tags = `<div class="tags">${status}<span class="tag">→ ${esc(toLbl)}</span>${isFree(q) ? '<span class="tag kind free">Om du hinner</span>' : '<span class="tag kind must">Måste</span>'}
    ${q.due ? `<span class="tag due ${dcls}">⏱ ${q.done ? esc(q.due) : dl === 'FÖRSENAD' || dl === 'IDAG' || dl === 'IMORGON' ? dl.toLowerCase() : esc(q.due)}</span>` : ''}
    <span class="tag heart">♥ ${pts(q)}</span>${q.rep ? '<span class="tag">🔁</span>' : ''}${its.length ? `<span class="tag">🛒 ${its.filter(i => i.d).length}/${its.length}</span>` : ''}
    ${!open && n ? `<span class="tag${u ? ' on' : ''}">💬 ${n}</span>` : ''}</div>`;
  const doneBtn = q.done || !mine ? '' : `<button class="btn" data-act="done" data-id="${q.id}">✓ Klart</button>`;
  return `
  <div class="quest" data-q="${q.id}">
    <div class="pin">
      <div class="drop"><span>${cat.i}</span></div><div class="heart">♥</div>
      ${!q.done && q.due ? `<div class="dist">${dueLabel(q.due)}</div>` : ''}
    </div>
    <div class="card ${q.done ? 'done' : ''} ${open ? 'open' : ''}">
      ${isNew ? '<div class="badge-new">NEW QUEST</div>' : ''}
      <button class="head" data-act="open" data-id="${q.id}" aria-expanded="${open}"><span class="letter">${esc(from[0] || '?').toUpperCase()}</span><h3>${esc(title)}</h3><span class="chev" aria-hidden="true">${open ? '▴' : '▾'}</span></button>
      ${tags}
      ${prop}
      ${!open ? (doneBtn ? `<div class="actions">${doneBtn}</div>` : '') : `
      <p class="appr"><span class="p">+${'♥'.repeat(Math.min(pts(q), 5))}</span> ${esc(from)} kommer uppskatta detta</p>
      ${desc ? `<p class="desc">${esc(desc)}</p>` : ''}
      ${q.img || q.doneImg ? `<div class="imgs">${imgTag(q.img, 'Bild')}${imgTag(q.doneImg, 'Klart-bild')}</div>` : ''}
      ${secl || loc || geo || due || rem || repl || took ? `<div class="meta">${secl}${took}${loc}${geo}${due}${repl}${rem}</div>` : ''}
      ${q.list || its.length ? itemList(q) : ''}
      <div class="actions">
        ${doneBtn}${q.done || !mine || store?.mode !== 'cloud' ? '' : `<label class="btn ghost" aria-label="Klart med bild">📷<input type="file" accept="image/*" hidden data-doneimg="${q.id}"></label>`}
        ${q.done ? `<button class="btn ghost" data-act="undo" data-id="${q.id}">Ångra</button>` : ''}
        <button class="btn ghost" data-act="comments" data-id="${q.id}" aria-label="Kommentarer: ${n}${u ? `, ${u} olästa` : ''}">💬 ${n}${u ? ` <span class="unread">${u}</span>` : ''}</button>
        ${!q.done && mine ? `<button class="btn ghost" data-act="${q.takenBy ? 'drop' : 'take'}" data-id="${q.id}">${q.takenBy ? 'Släpp' : '🙋 Jag tar den'}</button>` : ''}
        ${!q.done && mine && q.from !== me() && !q.prop ? `<button class="btn ghost" data-act="prop" data-id="${q.id}">📅 Annan dag</button>` : ''}
        ${q.sec ? '' : `<button class="btn ghost" data-act="tpl" data-id="${q.id}" aria-label="Spara som mall">📋</button>`}
        ${q.from === me() ? `<button class="btn ghost" data-act="edit" data-id="${q.id}">Ändra</button>` : ''}
        ${q.from === me() || q.done ? `<button class="btn ghost" data-act="del" data-id="${q.id}">Ta bort</button>` : ''}
      </div>`}
    </div>
  </div>`;
}

function itemList(q) {
  const items = q.items || [];
  return `<ul class="items">${items.map((it, i) => `<li class="${it.d ? 'on' : ''}">
    <button class="tick" data-act="tick" data-id="${q.id}" data-i="${i}" aria-pressed="${!!it.d}" aria-label="${it.d ? 'Avbocka' : 'Bocka av'}: ${esc(it.t)}">${it.d ? '☑' : '☐'}</button><span>${esc(it.t)}</span>
    <button class="x" data-act="rmitem" data-id="${q.id}" data-i="${i}" aria-label="Ta bort ${esc(it.t)}">✕</button></li>`).join('')}</ul>
    ${!q.done && items.length < 50 ? `<button class="btn ghost small" data-act="additem" data-id="${q.id}">+ Rad</button>` : ''}`;
}

function propForm(q) {
  sheet(`<h2>📅 Föreslå annan dag</h2><p class="desc">${esc(q.title)}${q.due ? ' · nu ' + esc(q.due) : ''}</p>
    <label>Ny dag</label><input type="date" name="due" required>`, f => {
    const due = f.get('due'); if (!due || due === q.due) return false;
    store.update('quests', q.id, { prop: { due, by: me() } });
    toast('Förslag skickat');
  }, 'Föreslå');
}

function itemForm(q) {
  sheet(`<h2>${q ? 'Lägg till rad' : '🛒 Vi behöver'}</h2>
    <label>Vara</label><input name="t" required maxlength="80" placeholder="Mjölk">`, f => {
    const t = f.get('t').trim(); if (!t) return false;
    const target = q || data.quests.find(x => x.list && !x.done && (x.items || []).length < 50);
    if (target) store.update('quests', target.id, { items: [...(target.items || []), { t, d: false }] });
    else store.add('quests', { title: 'Handla', desc: '', cat: 'handla', kind: 'must', reward: 1, due: '', loc: '',
      list: true, items: [{ t, d: false }], to: 'both', from: me(), done: false, created: Date.now() });
    toast('🛒 ' + t + ' tillagd');
  });
}

// ---------- B1: Idag, Hemmet, Mer ----------
function moreSeg() {
  const v = tab === 'plan' ? filter : tab;
  return `<div class="seg more">${[['cal', '🗓️ Kalender'], ['map', '🗺️ Karta'], ['rewards', '🏆 Belöningar'], ['settings', '⚙️ Hushåll']]
    .map(([k, n]) => `<button data-more="${k}" class="${v === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
}

function section(title, list, cls = '') {
  return list.length ? `<h2 class="sect ${cls}">${title} <span>${list.length}</span></h2>${list.map(questCard).join('')}` : '';
}

function renderToday() {
  const t = ymd(new Date()), open = data.quests.filter(q => isMine(q) && !q.done);
  const by = (a, b) => (a.due || '').localeCompare(b.due || '') || b.created - a.created;
  const late = open.filter(q => q.due && q.due < t).sort(by);
  const now = open.filter(q => q.due === t && !isFree(q)).sort(by);
  const maybe = open.filter(q => isFree(q) && (!q.due || q.due === t)).sort(by);
  const rest = open.length - late.length - now.length - maybe.length;
  const doneToday = data.quests.filter(q => q.done && q.doneAt && ymd(new Date(q.doneAt)) === t && earned(q, me())).length;
  const head = `<div class="today"><div class="date">${esc(new Date().toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
    <div class="small">${doneToday ? `✓ ${doneToday} klara idag` : 'Inget klart än idag'}${rest ? ` · ${rest} fler i <button class="link" data-tab="quests">Uppdrag</button>` : ''}</div></div>`;
  const body = section('Försenat', late, 'late') + section('Idag', now) + section('Om du hinner', maybe, 'free');
  return head + (body || `<div class="empty"><div class="title">FRI DAG</div>Inget måste göras idag. Tryck + för att lägga till något.</div>`);
}

function renderHome() {
  const pid = partnerId();
  const reps = data.quests.filter(q => q.rep && !q.done).sort((a, b) => (a.due || '').localeCompare(b.due || ''));
  const who = q => q.takenBy || q.to;
  const groups = [[me(), 'Mitt ansvar'], ...(pid ? [[pid, `${esc(nameOf(pid))}s ansvar`]] : []), ['both', 'Delat']];
  const body = groups.map(([u, n]) => section(n, reps.filter(q => who(q) === u))).join('');
  return `<p class="small hint">Återkommande sysslor och vem som har dem. Tryck + för en ny syssla.</p>` + (body ||
    `<div class="empty"><div class="title">INGA SYSSLOR</div>Lägg till något som återkommer – disk, tvätt, sopor – så turas ni om.</div>`);
}

function renderQuests() {
  let list = data.quests.filter(q =>
    filter === 'tome' ? isMine(q) && !q.done :
    filter === 'sent' ? q.from === me() && q.to !== me() && !q.done : q.done);
  list.sort((a, b) => isFree(a) - isFree(b) || (a.due || '9999').localeCompare(b.due || '9999') || b.created - a.created);
  if (filter === 'done') list.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const seg = [['tome', 'Till mig'], ['sent', `Till ${nameOf(partnerId())}`], ['done', 'Avklarade']]
    .map(([k, n]) => `<button data-filter="${k}" class="${filter === k ? 'on' : ''}">${esc(n)}</button>`).join('');
  const empty = {
    tome: ['INGA UPPDRAG', 'Lugnt i stan. Njut medan det varar.'],
    sent: ['INGA SKICKADE', `Tryck + för att skicka ${esc(nameOf(partnerId()))} på ett uppdrag.`],
    done: ['INGET KLART ÄN', 'Avklarade uppdrag hamnar här.'],
  }[filter];
  return `<div class="seg">${seg}</div><button class="btn ghost full need" data-act="need">🛒 Vi behöver…</button>` + (list.length ? list.map(questCard).join('') :
    `<div class="empty"><div class="title">${empty[0]}</div>${empty[1]}</div>`);
}

const OCC = { fodd: '🎂 Födelsedag', jul: '🎄 Jul', ars: '💍 Årsdag', namn: '🌸 Namnsdag', annat: '✨ Annat' };
const PRIO = { 3: '🔥 Måste ha', 2: '⭐ Gärna', 1: '💭 Kanske' };
let wocc = '';
const wurl = l => /^https?:/i.test(l) ? l : 'https://' + l;
const domain = l => { try { return new URL(wurl(l)).hostname.replace(/^www\./, ''); } catch { return 'Länk'; } };
const wsort = (a, b) => (b.prio || 2) - (a.prio || 2) || (b.created || 0) - (a.created || 0);

function renderWishes() {
  const them = partnerId();
  const card = (w, own) => `
  <div class="quest">
    <div class="pin"><div class="drop"><span>${own ? '⭐' : '🎁'}</span></div><div class="heart">♥</div></div>
    <div class="card ${!own && data.purchases[w.id] ? 'done' : ''}">
      <div class="head"><div class="letter">${esc(nameOf(w.owner)[0] || '?').toUpperCase()}</div><h3>${esc(w.title)}</h3></div>
      ${w.note ? `<p class="desc">${esc(w.note)}</p>` : ''}
      ${w.link || w.price || w.occ || w.prio ? `<div class="meta">${w.prio ? `<span>${PRIO[w.prio]}</span>` : ''}${w.occ ? `<span>${OCC[w.occ] || ''}</span>` : ''}${w.price ? `<span>💰 ${esc(w.price)}</span>` : ''}${w.link ? `<span>🔗 <a target="_blank" rel="noopener" href="${esc(wurl(w.link))}">${esc(domain(w.link))}</a></span>` : ''}</div>` : ''}
      <div class="actions">
        ${own
          ? `<button class="btn ghost" data-act="wedit" data-id="${w.id}">Ändra</button><button class="btn ghost" data-act="wdel" data-id="${w.id}">Ta bort</button>`
          : `<button class="btn ${data.purchases[w.id] ? 'ghost' : ''}" data-act="buy" data-id="${w.id}">${data.purchases[w.id] ? 'Ångra köpt' : '🤫 Jag köper den'}</button>`}
      </div>
    </div>
  </div>`;
  const who = filter === 'w-me' ? me() : them;
  const all = data.wishes.filter(w => w.owner === who);
  const used = Object.keys(OCC).filter(k => all.some(w => w.occ === k));
  if (!used.includes(wocc)) wocc = '';
  const pick = l => l.filter(w => !wocc || w.occ === wocc).sort(wsort);
  const theirs = filter === 'w-me' ? [] : pick(all), mine = filter === 'w-me' ? pick(all) : [];
  const occBar = used.length ? `<div class="chips m-b">${[['', 'Alla'], ...used.map(k => [k, OCC[k]])].map(([k, n]) =>
    `<button type="button" data-act="wocc" data-id="${k}" class="${k === wocc ? 'on' : ''}">${n}</button>`).join('')}</div>` : '';
  return `
    <div class="seg"><button data-filter="w-them" class="${filter !== 'w-me' ? 'on' : ''}">${esc(nameOf(them))}s lista</button><button data-filter="w-me" class="${filter === 'w-me' ? 'on' : ''}">Min lista</button></div>
    ${occBar}${filter === 'w-me'
      ? (mine.length ? `<p class="small hint">Du ser aldrig om något är köpt – det är en överraskning 🤫</p>` + mine.map(w => card(w, true)).join('') : `<div class="empty"><div class="title">TOM LISTA</div>Tryck + och lägg till saker du önskar dig.</div>`)
      : (theirs.length ? theirs.map(w => card(w, false)).join('') : `<div class="empty"><div class="title">INGA ÖNSKNINGAR</div>${esc(nameOf(them))} har inte lagt till något än.</div>`)}`;
}

const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function pushCard() {
  const perm = window.Notification?.permission;
  return `<div class="card m-b">
    <h3>🔔 Notiser</h3>
    ${perm === 'granted' && localStorage.getItem('sq-push') ? '<p class="small">✅ Pushnotiser är på för den här telefonen.</p>' : ''}
    ${isIOS && !standalone ? `<p class="small">På iPhone krävs iOS 16.4 eller senare, och appen måste ligga på hemskärmen:
      tryck på <b>Dela</b> (rutan med pilen) → <b>Lägg till på hemskärmen</b>, och öppna sedan Side Quests från ikonen.</p>` : `
    <p class="small">Få notis när du får ett uppdrag, en kommentar, när något blir klart och vid påminnelser – även när appen är stängd.</p>
    <button class="btn" data-act="push">${perm === 'granted' ? 'Förnya notiser' : 'Slå på notiser'}</button>`}
    ${perm === 'denied' ? '<p class="small">Notiser är blockerade. Tillåt dem i webbläsarens/telefonens inställningar.</p>' : ''}
  </div>`;
}

// ---------- Belöningar, streak, vecka (A6) ----------
const dayKey = ms => ymd(new Date(ms));
function streak(u) {
  const days = new Set(data.quests.filter(q => earned(q, u) && q.doneAt).map(q => dayKey(q.doneAt)));
  const d = new Date(); if (!days.has(ymd(d))) d.setDate(d.getDate() - 1);
  let n = 0; while (days.has(ymd(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function weekStats(u) {
  const mon = new Date(); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - (mon.getDay() + 6) % 7);
  const qs = data.quests.filter(q => earned(q, u) && q.doneAt >= mon.getTime());
  const cats = {}; qs.forEach(q => { cats[q.cat || 'hem'] = (cats[q.cat || 'hem'] || 0) + 1; });
  const top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
  return { n: qs.length, hearts: qs.reduce((s, q) => s + pts(q), 0), top: top && CATS[top[0]] };
}
function renderRewards() {
  const people = [me(), partnerId()].filter(Boolean);
  const bal = balance(me());
  const hist = [...data.redeemed].sort((a, b) => b.at - a.at).slice(0, 20);
  return `
  <h2 class="sect">Den här veckan</h2>
  <div class="week m-b">${people.map(u => { const w = weekStats(u), st = streak(u); return `<div class="wk${u === me() ? ' me' : ''}">
    <div class="wk-name">${esc(nameOf(u))}</div>
    <dl><div><dt>Klara</dt><dd>${w.n}</dd></div><div><dt>Intjänat</dt><dd>+${w.hearts} ♥</dd></div>
      <div><dt>Streak</dt><dd>🔥 ${st}</dd></div><div><dt>Saldo</dt><dd>${balance(u)} ♥</dd></div></dl>
    <p class="small">${w.top ? `Mest ${w.top.i} ${esc(w.top.n)}` : 'Inget klart än i veckan'}</p></div>`; }).join('')}</div>
  <div class="card m-b">
    <h3>Butik</h3>
    <p class="small">Ditt saldo: <b>${bal} ♥</b>. Lägg till belöningar med +.</p>
    ${data.rewards.length ? [...data.rewards].sort((a, b) => a.cost - b.cost).map(r => `<div class="reward"><span class="rw-t">${esc(r.title)} <b class="cost">${r.cost} ♥</b>
      ${bal < r.cost ? `<progress max="${r.cost}" value="${bal}" aria-label="${bal} av ${r.cost} hjärtan"></progress><span class="small">${r.cost - bal} ♥ kvar</span>` : '<span class="small ok">✓ Råd nu</span>'}</span>
      <span><button class="btn small" data-act="redeem" data-id="${r.id}" ${bal < r.cost ? 'disabled' : ''}>Lös in</button>
      ${r.by === me() ? `<button class="btn ghost small" data-act="rwedit" data-id="${r.id}">Ändra</button>` : ''}
      <button class="btn ghost small" data-act="rwdel" data-id="${r.id}" aria-label="Ta bort belöning">✕</button></span></div>`).join('')
      : '<p class="small">Inga belöningar än. Ex: "Frukost på sängen – 10 ♥".</p>'}
  </div>
  ${hist.length ? `<div class="card"><h3>Inlöst</h3>${hist.map(r => `<div class="reward"><span>${esc(nameOf(r.by))}: ${esc(r.title)} (−${r.cost} ♥) <span class="small">${new Date(r.at).toLocaleDateString('sv-SE')}</span></span>
    ${r.by === me() ? `<button class="btn ghost small" data-act="rdundo" data-id="${r.id}">Ångra</button>` : ''}</div>`).join('')}</div>` : ''}`;
}
function rewardForm(r = {}) {
  sheet(`<h2>${r.id ? 'Ändra belöning' : 'Ny belöning'}</h2>
    <label>Belöning</label><input name="title" required maxlength="60" placeholder="Frukost på sängen" value="${esc(r.title)}">
    <label>Kostar (♥)</label><input name="cost" type="number" required min="1" max="99" value="${r.cost || 10}">`, f => {
    const o = { title: f.get('title').trim(), cost: Math.min(99, Math.max(1, Math.round(+f.get('cost')))) };
    if (r.id) store.update('rewards', r.id, o); else store.add('rewards', { ...o, by: me(), created: Date.now() });
  });
}

function renderSettings() {
  const m = data.meta, full = (m.members || []).length >= 2;
  return `
  <div class="card m-b">
    <h3>Ert hushåll</h3>
    <p class="small">Medlemmar: ${(m.members || []).map(u => esc(nameOf(u))).join(' & ') || '–'}${full ? '' : ' (väntar på partner)'}</p>
    ${m.locked ? `<p class="small">🔒 Låst – ingen fler kan gå med.</p>` : `
    <p class="small">Dela koden med din partner. Den behövs bara en gång.</p>
    <div class="code">${esc(fmtCode(profile.hh))}</div>
    <button class="btn ghost" data-act="share">Dela kod</button>`}
    ${full ? `<div class="actions"><button class="btn ghost" data-act="lock">${m.locked ? 'Lås upp' : '🔒 Lås hushållet'}</button>
      <button class="btn ghost" data-act="rmmember">Ta bort ${esc(nameOf(partnerId()))}</button></div>
    <p class="small">Har ${esc(nameOf(partnerId()))} bytt telefon eller rensat webbläsaren? Ta bort den gamla enheten så kan hen gå med igen med koden.</p>` : ''}
    <p class="small">${store?.mode === 'cloud' ? '🟢 Synkas via molnet' : '🟠 DEMO-läge: sparas bara på den här telefonen. Ta bort VITE_DEMO=1 för synk.'}</p>
  </div>
  ${pushCard()}
  <div class="card m-b">
    <h3>Utseende</h3>
    <label id="ui-th">Tema</label><div class="chips" role="group" aria-labelledby="ui-th">${[['auto', 'Som telefonen'], ['light', '☀️ Ljust'], ['dark', '🌙 Mörkt']]
      .map(([k, n]) => `<button data-act="uitheme" data-id="${k}" class="${(ui.theme || 'auto') === k ? 'on' : ''}" aria-pressed="${(ui.theme || 'auto') === k}">${n}</button>`).join('')}</div>
    <label id="ui-tx">Textstorlek</label><div class="chips" role="group" aria-labelledby="ui-tx">${[['', 'Normal'], ['lg', 'Större']]
      .map(([k, n]) => `<button data-act="uitext" data-id="${k}" class="${(ui.text || '') === k ? 'on' : ''}" aria-pressed="${(ui.text || '') === k}">${n}</button>`).join('')}</div>
    <p class="small">Gäller bara den här telefonen.</p>
  </div>
  <div class="card m-b">
    <h3>Backup</h3>
    <p class="small">Ladda ner allt (uppdrag, önskningar, kommentarer, mallar, belöningar) som JSON. Köpt-status och notis-tokens tas inte med.</p>
    <button class="btn ghost" data-act="export">💾 Exportera backup</button>
  </div>
  <div class="card">
    <h3>Profil</h3>
    <label>Ditt namn</label><input id="s-name" maxlength="40" value="${esc(profile.name)}">
    <div class="actions"><button class="btn" data-act="savename">Spara</button><button class="btn ghost" data-act="leave">Logga ut</button></div>
  </div>`;
}

function renderSetup() {
  $('#app').innerHTML = `
  <div class="hud"><div class="brand">SIDE QUESTS</div></div>
  <div class="card">
    <h3>Välkommen hem</h3>
    <p class="desc">Skicka uppdrag och önskningar till varandra. En av er skapar hushållet, den andra går med med koden.</p>
    <label>Ditt namn</label><input id="su-name" maxlength="40" placeholder="Ditt förnamn" autocomplete="given-name">
    <button class="btn full mt" data-setup="create">🏠 Skapa hushåll</button>
    <label>Har din partner redan skapat ett?</label>
    <input id="su-code" placeholder="XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="off">
    <button class="btn ghost full mt" data-setup="join">Gå med med kod</button>
  </div>`;
}

function exportData() {
  const { purchases, ...rest } = data;
  const secrets = Object.fromEntries(Object.entries(rest.secrets || {}).map(([k, { mine, ...v }]) => [k, v]));
  const out = { app: 'side-quests', version: 1, exported: new Date().toISOString(), household: profile.hh, by: me(), ...rest, secrets };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
  a.download = `side-quests-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('💾 Backup nedladdad');
}

// ---------- Formulär ----------
function sheet(html, onSubmit, ok = 'Spara') {
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<form class="sheet">${html}<div class="row mt"><button type="button" class="btn ghost full" data-close>Avbryt</button><button class="btn full">${ok}</button></div></form>`;
  document.body.append(bg);
  const close = () => bg.remove();
  bg.addEventListener('click', e => { if (e.target === bg || e.target.hasAttribute('data-close')) close(); });
  bg.querySelector('form').addEventListener('submit', e => { e.preventDefault(); if (onSubmit(new FormData(e.target)) !== false) close(); });
  bg.querySelectorAll('.chips').forEach(ch => ch.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    ch.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    ch.nextElementSibling.value = b.dataset.v;
  }));
  setTimeout(() => bg.querySelector('input')?.focus(), 50);
}

function chips(name, opts, val) {
  return `<div class="chips">${opts.map(([v, n]) => `<button type="button" data-v="${v}" class="${v == val ? 'on' : ''}">${n}</button>`).join('')}</div><input type="hidden" name="${name}" value="${esc(val)}">`;
}

function questForm(q = {}) {
  const pid = partnerId();
  const r0 = q.rem?.[0], rk = r0 ? (r0.h ? 'h' : 'at') : '';
  const opts = [['me', 'Mig'], ...(pid ? [['partner', esc(nameOf(pid))], ['both', 'Båda']] : [])];
  const cur = q.to === 'both' ? 'both' : q.to === me() ? 'me' : pid ? 'partner' : 'me';
  sheet(`
    <h2>${q.id ? 'Ändra uppdrag' : 'Nytt uppdrag'}</h2>
    ${!q.id && data.templates.length ? `<label>Mallar</label><div class="tpls">${data.templates.map(t =>
      `<span><button type="button" data-tpl="${t.id}">${CATS[t.cat]?.i || ''} ${esc(t.title)}</button><button type="button" class="x" data-tdel="${t.id}" aria-label="Ta bort mall">✕</button></span>`).join('')}</div>` : ''}
    <label>Uppdrag</label><input name="title" required maxlength="60" placeholder="Hämta kemtvätten" value="${esc(q.sec ? secretOf(q)?.title : q.title)}">
    <label>Till</label>${chips('to', opts, cur)}
    <label>Typ</label>${chips('kind', [['must', '❗ Måste'], ['free', '🌿 Om du hinner (+1 ♥)']], q.kind || 'must')}
    <div class="row">
      <div><label>Senast</label><input type="date" name="due" value="${esc(q.due)}"></div>
      <div><label>Belöning</label>${chips('reward', [[1, '♥'], [2, '♥♥'], [3, '♥♥♥']], q.reward || 1)}</div>
    </div>
    <details class="more"${q.id || q.desc || q.rep ? ' open' : ''}><summary>Mer – beskrivning, kategori, upprepning, plats, påminnelse${store?.mode === 'cloud' ? ', bild' : ''}</summary>
    <label>Beskrivning</label><textarea name="desc" placeholder="Snälla snälla">${esc(q.sec ? secretOf(q)?.desc : q.desc)}</textarea>
    ${pid ? `<label class="day"><input type="checkbox" name="sec" ${q.sec ? 'checked' : ''}> 🤫 Hemligt – ${esc(nameOf(pid))} ser bara "${SECRET}" tills dagen kommer</label>` : ''}
    <label>Kategori</label>${chips('cat', Object.entries(CATS).map(([k, c]) => [k, c.i + ' ' + c.n]), q.cat || 'hem')}
    <label>Återkommande</label>${chips('every', [['', 'Nej'], ...Object.entries(REPS)], q.rep?.every || '')}
    <div class="repx${q.rep ? '' : ' hide'}">
      <div class="weekx${/week/.test(q.rep?.every || '') ? '' : ' hide'}"><div class="chips days">${[1, 2, 3, 4, 5, 6, 0].map(x => `<label class="day"><input type="checkbox" name="days" value="${x}" ${q.rep?.days?.includes(x) ? 'checked' : ''}>${DAYS[x]}</label>`).join('')}</div></div>
      <p class="small hint">Inget datum = startar idag.</p>
      ${pid ? `<label class="day"><input type="checkbox" name="rot" ${q.rot ? 'checked' : ''}> Turas om (byt mottagare varje gång)</label>` : ''}
    </div>
    <label for="f-loc">Plats</label><div class="locrow"><input id="f-loc" name="loc" placeholder="Adress eller ställe, t.ex. Drottninggatan 10" value="${esc(q.loc)}" enterkeyhint="search">
      <button type="button" class="btn ghost" data-geo aria-label="Sök adressen på kartan">🔍</button></div>
    <div class="geores" role="list" aria-live="polite"></div>
    <button type="button" class="btn ghost small" data-pick>🗺️ ${q.geo ? 'Flytta nål' : 'Sätt nål på karta'}</button>
    <div class="pickmap hide"></div><input type="hidden" name="geo" value="${q.geo ? q.geo.lat + ',' + q.geo.lng : ''}">
    ${q.geo ? '<label class="day"><input type="checkbox" name="nogeo"> Ta bort nål</label>' : ''}
    <label>Påminnelse</label>${chips('remk', [['', 'Ingen'], ['at', 'Vid tid'], ['h', 'Före deadline']], rk)}
    <div class="remx${rk ? '' : ' hide'}">
      <div class="rem-at${rk === 'at' ? '' : ' hide'}"><input type="datetime-local" name="remat" aria-label="Påminn vid" value="${r0 && !r0.h ? localDT(r0.at) : ''}"></div>
      <div class="rem-h${rk === 'h' ? '' : ' hide'}"><input type="number" name="remh" min="1" max="168" aria-label="Timmar före deadline" placeholder="Timmar före deadline" value="${r0?.h || ''}"></div>
      ${pid ? chips('remto', [['me', 'Påminn mig'], ['partner', 'Påminn ' + esc(nameOf(pid))]], r0 && r0.to !== me() ? 'partner' : 'me') : ''}
    </div>
    ${store?.mode === 'cloud' ? `<label>Bild</label><input type="file" name="img" accept="image/*">${q.img ? '<label class="day"><input type="checkbox" name="noimg"> Ta bort nuvarande bild</label>' : ''}` : ''}
    </details>
  `, f => {
    const o = Object.fromEntries(f);
    const gs = o.geo, nogeo = o.nogeo === 'on';
    delete o.geo; delete o.nogeo;
    if (gs && !nogeo) { const [lat, lng] = gs.split(',').map(Number); o.geo = { lat, lng }; } else if (q.geo) o.geo = null;
    const file = o.img, noimg = o.noimg === 'on';
    delete o.img; delete o.noimg;
    const days = f.getAll('days').map(Number);
    delete o.days; delete o.every;
    if (f.get('every')) {
      o.rep = { every: f.get('every'), ...(days.length && /week/.test(f.get('every')) ? { days } : {}) };
      o.due ||= today();
      o.rot = o.rot === 'on';
    } else { delete o.rot; if (q.rep) { o.rep = null; o.rot = null; } }
    const remTo = o.remto === 'partner' ? pid : me();
    if (o.remk !== 'at') o.remat = ''; if (o.remk !== 'h') o.remh = ''; delete o.remk;
    const h = +o.remh || 0;
    if (h && !o.due) { toast('Välj ett datum för "före deadline"'); return false; }
    const at = o.remat ? new Date(o.remat).getTime() : h ? deadline(o.due) - h * 36e5 : 0;
    o.rem = at ? [{ at, to: remTo, ...(h && !o.remat ? { h } : {}) }] : [];
    delete o.remat; delete o.remh; delete o.remto;
    if (at && remTo === me()) askNotify();
    o.title = o.title.trim(); o.reward = +o.reward;
    const sec = o.sec === 'on'; delete o.sec;
    if (sec && !o.due) { toast('Hemligt uppdrag behöver ett datum'); return false; }
    if (sec && o.rep) { toast('Hemligt uppdrag kan inte vara återkommande'); return false; }
    const secret = sec ? { title: o.title, desc: o.desc, reveal: revealAt(o.due) } : null;
    if (sec) { o.title = SECRET; o.desc = ''; o.sec = true; } else if (q.sec) o.sec = false;
    o.to = o.to === 'both' ? 'both' : o.to === 'partner' ? pid : me();
    if (!q.id && !sec && q.items?.length) { o.items = q.items.map(t => ({ t, d: false })); if (q.list) o.list = true; }
    const save = async () => {
      const img = await upload(file);
      if (img || (noimg && q.img)) { o.img = img; delImg(q.img); }
      // Hemligheten skrivs före questen så partnern aldrig ser en quest utan skydd.
      const id = q.id || uid();
      if (sec || q.sec) await store.setSecret(id, secret);
      if (q.id) return store.update('quests', q.id, o);
      if (img) o.img = img; else delete o.img;
      await store.add('quests', { ...o, from: me(), done: false, status: 'new', created: Date.now() }, id); toast(sec ? '🤫 Hemligt uppdrag skapat' : '📍 Uppdrag skapat');
    };
    save().catch(() => toast('Kunde inte spara'));
  });
  const bg = document.body.lastElementChild;
  // B3: visa rätt fält för återkommande/påminnelse (klass, inte style – CSP)
  bg.addEventListener('click', e => {
    const ch = e.target.closest('.chips'); if (!ch || !e.target.closest('button')) return;
    const v = n => bg.querySelector(`[name=${n}]`).value, tog = (c, on) => bg.querySelector(c).classList.toggle('hide', !on);
    tog('.repx', v('every')); tog('.weekx', /week/.test(v('every')));
    const k = v('remk'); tog('.remx', k); tog('.rem-at', k === 'at'); tog('.rem-h', k === 'h');
  });
  // A9 + adressökning: kartan öppnas en gång, sökträff flyttar nålen.
  const setGeo = g => { bg.querySelector('[name=geo]').value = g.lat + ',' + g.lng; const ng = bg.querySelector('[name=nogeo]'); if (ng) ng.checked = false; };
  let pick = null;
  const openPick = () => pick ||= (bg.querySelector('[data-pick]')?.remove(), bg.querySelector('.pickmap').classList.remove('hide'),
    import('./map.js').then(({ pickMap }) => pickMap(bg.querySelector('.pickmap'), q.geo, setGeo))
      .catch(() => { pick = null; toast('Kunde inte ladda kartan'); }));
  bg.querySelector('[data-pick]').addEventListener('click', openPick);
  const res = bg.querySelector('.geores'), locIn = bg.querySelector('[name=loc]');
  const search = async () => {
    const t = locIn.value.trim(); if (t.length < 3) return toast('Skriv en adress först');
    res.innerHTML = '<p class="small">Söker…</p>';
    const hits = await geocode(t);
    if (!hits) { res.innerHTML = '<p class="small">Sökningen fungerade inte – tryck på kartan i stället.</p>'; return; }
    res.innerHTML = hits.length ? hits.map((h, i) => `<button type="button" role="listitem" data-hit="${i}">📍 ${esc(h.name)}</button>`).join('')
      : '<p class="small">Hittade inget i Stockholms län. Prova gatunamn + nummer + ort, eller tryck på kartan.</p>';
    res.onclick = async e => {
      const b = e.target.closest('[data-hit]'); if (!b) return;
      const h = hits[+b.dataset.hit]; res.innerHTML = ''; setGeo(h);
      const m = await openPick(); m?.place(h);
    };
  };
  bg.querySelector('[data-geo]').addEventListener('click', search);
  locIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  bg.querySelector('.tpls')?.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const t = data.templates.find(x => x.id === (b.dataset.tpl || b.dataset.tdel)); if (!t) return;
    if (b.dataset.tdel) { if (confirm('Ta bort mallen?')) { store.remove('templates', t.id); b.parentElement.remove(); } return; }
    bg.remove(); questForm({ title: t.title, desc: t.desc, cat: t.cat, kind: t.kind, reward: t.reward, items: t.items, list: t.list });
  });
}

// A4: mall = titel, beskrivning, kategori, typ, belöning och inköpslistans rader (utan bockar).
function saveTpl(q) {
  if (data.templates.some(t => t.title === q.title)) return toast('Mallen finns redan');
  const t = { title: q.title, cat: q.cat || 'hem', kind: q.kind || 'must', reward: q.reward || 1, by: me(), created: Date.now() };
  if (q.desc) t.desc = q.desc;
  if (q.items?.length) t.items = q.items.slice(0, 50).map(i => i.t);
  if (q.list) t.list = true;
  store.add('templates', t); toast('📋 Sparad som mall');
}

function wishForm(w = {}) {
  sheet(`
    <h2>${w.id ? 'Ändra önskning' : 'Ny önskning'}</h2>
    <label>Vad önskar du dig?</label><input name="title" required maxlength="60" value="${esc(w.title)}">
    <label>Länk</label><input name="link" type="url" inputmode="url" placeholder="https://" value="${esc(w.link)}">
    <div class="row"><div><label>Pris</label><input name="price" placeholder="299 kr" value="${esc(w.price)}"></div></div>
    <label>Hur gärna?</label>${chips('prio', [[3, PRIO[3]], [2, PRIO[2]], [1, PRIO[1]]], w.prio || 2)}
    <label>Tillfälle</label>${chips('occ', [['', 'Inget'], ...Object.entries(OCC)], w.occ || '')}
    <label>Anteckning</label><textarea name="note" placeholder="Storlek, färg…">${esc(w.note)}</textarea>
  `, f => {
    const o = Object.fromEntries(f);
    o.prio = +o.prio || null; o.occ = o.occ || null;
    if (w.id) store.update('wishes', w.id, o);
    else store.add('wishes', { ...o, owner: me(), created: Date.now() });
  });
}

function missionPassed(q) {
  const el = document.createElement('div');
  el.className = 'passed';
  el.innerHTML = `<div><div class="big">MISSION PASSED</div><div class="sub">+${'♥'.repeat(pts(q))} RESPEKT</div></div>`;
  document.body.append(el);
  navigator.vibrate?.(200);
  setTimeout(() => el.remove(), 2700);
}

// ---------- Händelser ----------
// Klart med bild: filväljaren på kortet.
document.addEventListener('change', async e => {
  const id = e.target.dataset?.doneimg; if (!id) return;
  const q = data.quests.find(x => x.id === id); if (!q || q.done) return;
  const doneImg = await upload(e.target.files[0]); if (!doneImg) return;
  store.update('quests', id, { done: true, doneAt: Date.now(), doneBy: me(), doneImg }); spawnNext(q); missionPassed(q);
});

// B2: svep höger = klart, vänster = ta/släpp (bara egna, öppna uppdrag)
let swipe = null;
document.addEventListener('touchstart', e => {
  const el = e.target.closest('.quest[data-q]');
  if (!el || e.touches.length > 1 || e.target.closest('a,input,label,.items,.actions,.prop')) return;
  const q = data.quests.find(x => x.id === el.dataset.q);
  if (!q || q.done || !isMine(q) || hidden(q)) return;
  swipe = { el, c: el.querySelector('.card'), q, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, on: false };
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!swipe) return;
  const dx = e.touches[0].clientX - swipe.x, dy = e.touches[0].clientY - swipe.y;
  if (!swipe.on && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
  if (Math.abs(dx) > 10) swipe.on = true;
  swipe.dx = dx; swipe.c.style.transform = `translateX(${Math.max(-120, Math.min(120, dx))}px)`;
  swipe.el.classList.toggle('sw-r', dx > 80); swipe.el.classList.toggle('sw-l', dx < -80);
}, { passive: true });
document.addEventListener('touchend', () => {
  if (!swipe) return;
  const { el, c, q, dx } = swipe; swipe = null;
  c.style.transform = ''; el.classList.remove('sw-r', 'sw-l');
  if (dx > 80) { store.update('quests', q.id, { done: true, doneAt: Date.now(), doneBy: me() }); spawnNext(q); missionPassed(q); }
  else if (dx < -80) { store.update('quests', q.id, q.takenBy ? { status: 'new', takenBy: null } : { status: 'taken', takenBy: me() }); toast(q.takenBy ? 'Släppt' : '🙋 Du tar den'); }
});

document.addEventListener('click', e => {
  const t = e.target.closest('[data-tab],[data-more],[data-filter],[data-act],[data-setup]');
  if (!t || t.closest('.sheet')) return;
  if (t.dataset.tab) {
    tab = t.dataset.tab === 'more' ? more : t.dataset.tab;
    filter = tab === 'wishes' ? 'w-them' : tab === 'plan' ? (filter === 'map' ? 'map' : 'cal') : tab === 'quests' ? 'tome' : '';
    return render();
  }
  if (t.dataset.more) { const k = t.dataset.more; tab = more = k === 'cal' || k === 'map' ? 'plan' : k; filter = tab === 'plan' ? k : ''; return render(); }
  if (t.dataset.filter) { filter = t.dataset.filter; return render(); }
  if (t.dataset.setup) {
    const name = $('#su-name').value.trim().slice(0, 40);
    if (!name) return toast('Skriv ditt namn först');
    const creating = t.dataset.setup === 'create';
    const hh = creating ? genCode() : normCode($('#su-code').value);
    if (!creating && hh.length < 12) return toast('Koden har 12 tecken');
    profile = { name, hh, creating };
    saveProfile(); connect(); return;
  }
  const id = t.dataset.id;
  const q = data.quests.find(x => x.id === id), w = data.wishes.find(x => x.id === id);
  switch (t.dataset.act) {
    case 'new': return tab === 'wishes' ? wishForm() : tab === 'rewards' ? rewardForm()
      : questForm(tab === 'plan' && calSel ? { due: calSel } : tab === 'today' ? { due: ymd(new Date()) } : tab === 'home' ? { rep: { every: 'week' } } : {});
    case 'open': openQ.has(id) ? openQ.delete(id) : openQ.add(id); return render();
    case 'calday': calSel = calSel === id ? null : id; return render();
    case 'calm': calM = new Date(calM.getFullYear(), calM.getMonth() + +id, 1); calSel = null; return render();
    case 'mapgo': if (!q?.geo) return; tab = more = 'plan'; filter = 'map'; mapView = { c: [q.geo.lat, q.geo.lng], z: 15 }; return render();
    case 'redeem': { const r = data.rewards.find(x => x.id === id); if (!r || balance(me()) < r.cost) return toast('Inte tillräckligt med ♥');
      if (!confirm(`Lös in "${r.title}" för ${r.cost} ♥?`)) return;
      store.add('redeemed', { reward: r.id, title: r.title, cost: r.cost, by: me(), at: Date.now() }); return toast('🏆 Inlöst!'); }
    case 'rwedit': return rewardForm(data.rewards.find(x => x.id === id));
    case 'rwdel': if (confirm('Ta bort belöningen?')) store.remove('rewards', id); return;
    case 'rdundo': if (confirm('Ångra inlösen?')) store.remove('redeemed', id); return;
    case 'done': store.update('quests', id, { done: true, doneAt: Date.now(), doneBy: me() }); spawnNext(q); return missionPassed(q);
    case 'take': return store.update('quests', id, { status: 'taken', takenBy: me() });
    case 'drop': return store.update('quests', id, { status: 'new', takenBy: null });
    case 'prop': return propForm(q);
    case 'tpl': return saveTpl(q);
    case 'pyes': return store.update('quests', id, { due: q.prop.due, prop: null });
    case 'pno': return store.update('quests', id, { prop: null });
    case 'undo': delImg(q.doneImg); return store.update('quests', id, { done: false, doneAt: null, doneBy: null, ...(q.doneImg ? { doneImg: null } : {}) });
    case 'edit': return questForm(q);
    case 'need': return itemForm();
    case 'additem': return itemForm(q);
    case 'tick': case 'rmitem': {
      const i = +t.dataset.i, items = [...(q.items || [])];
      if (t.dataset.act === 'tick') items[i] = { ...items[i], d: !items[i].d }; else items.splice(i, 1);
      return store.update('quests', id, { items });
    }
    case 'del': if (confirm('Ta bort uppdraget?')) {
      store.remove('quests', id);
      delImg(q.img); delImg(q.doneImg);
      if (q.sec) store.setSecret(id, null);
      commentsOf(id).forEach(c => store.remove('comments', c.id));
      localStorage.removeItem(readKey(id));
    } return;
    case 'comments': return openThread(q);
    case 'wedit': return wishForm(w);
    case 'wdel': if (confirm('Ta bort önskningen?')) store.remove('wishes', id); return;
    case 'wocc': wocc = id; return render();
    case 'buy': return store.setBought(id, !data.purchases[id]);
    case 'share': {
      const text = `Gå med i vårt hushåll i Side Quests! Kod: ${fmtCode(profile.hh)}\n${location.origin}`;
      return navigator.share ? navigator.share({ text }).catch(() => {}) : navigator.clipboard?.writeText(text).then(() => toast('Kopierat!'));
    }
    case 'push':
      if (store?.mode !== 'cloud') { askNotify(); return toast('Push kräver molnläge – påminnelser fungerar när appen är öppen'); }
      return enablePush(profile.hh, d => d.title && toast('🔔 ' + d.title))
        .then(() => { localStorage.setItem('sq-push', 1); toast('🔔 Notiser på'); render(); })
        .catch(e => toast(e.message === 'denied' ? 'Notiser nekades' : 'Push stöds inte här'));
    case 'rmmember': {
      const u = partnerId();
      if (!u || !confirm(`Ta bort ${nameOf(u)} ur hushållet? Uppdrag till hen blir "Båda" och hens önskelista raderas. Hen kan gå med igen med koden.`)) return;
      return Promise.resolve(store.removeMember(u)).then(() => toast('Borttagen – dela koden igen')).catch(() => toast('Kunde inte ta bort'));
    }
    case 'export': return exportData();
    case 'lock': return store.setLocked(!data.meta.locked).catch(() => toast('Kunde inte ändra låset'));
    case 'savename': {
      profile.name = $('#s-name').value.trim().slice(0, 40) || profile.name; saveProfile();
      store.setName(profile.name); return toast('Sparat');
    }
    case 'uitheme': case 'uitext':
      ui[t.dataset.act === 'uitheme' ? 'theme' : 'text'] = t.dataset.id;
      localStorage.setItem(UI_KEY, JSON.stringify(ui)); applyUi(); return render();
    case 'leave': if (confirm('Logga ut från hushållet på den här telefonen? (Inget raderas)')) { profile = null; localStorage.removeItem(P_KEY); location.reload(); }
  }
});

// ---------- Kartbakgrund (genererad, stiliserad stadskarta) ----------
function drawMap() {
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const W = 1400, H = 2400, out = [];
  out.push(`<rect width="${W}" height="${H}" fill="#b9c3e6"/>`);
  out.push(`<g transform="rotate(-28 ${W / 2} ${H / 2})">`);
  for (let y = -600; y < H + 600; y += 46) for (let x = -600; x < W + 600; x += 34) {
    const v = r();
    const fill = v < 0.05 ? '#7fcf7a' : v < 0.75 ? '#8f9bd2' : '#a3aedd';
    out.push(`<rect x="${x + 4}" y="${y + 4}" width="${26 + (v > .9 ? 34 : 0)}" height="38" fill="${fill}"/>`);
  }
  for (let x = -600; x < W + 600; x += 34 * 6) out.push(`<rect x="${x - 3}" y="-600" width="8" height="${H + 1200}" fill="#f3e6a6"/>`);
  for (let y = -600; y < H + 600; y += 46 * 9) out.push(`<rect x="-600" y="${y - 3}" width="${W + 1200}" height="8" fill="#f3e6a6"/>`);
  out.push('</g>');
  out.push(`<path d="M${W} 0 L${W * .82} 0 C ${W * .7} ${H * .3}, ${W * .95} ${H * .5}, ${W * .78} ${H} L${W} ${H} Z" fill="#4aa3dc"/>`);
  out.push(`<path d="M${W * .82} 0 C ${W * .7} ${H * .3}, ${W * .95} ${H * .5}, ${W * .78} ${H}" fill="none" stroke="#f1dc93" stroke-width="16"/>`);
  $('#map').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${out.join('')}</svg>`;
}

drawMap();
if (profile) connect(); else render();
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
