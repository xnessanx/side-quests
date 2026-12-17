// Kör: npm run test:rules  (startar Firestore-emulatorn)
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, arrayUnion, deleteField, Timestamp } from 'firebase/firestore';

const HH = 'ABCDEFGHJKLM';
let env;
const db = u => env.authenticatedContext(u).firestore();
const hh = u => doc(db(u), 'households', HH);
const create = () => setDoc(hh('a'), { members: ['a'], names: { a: 'Anna' }, locked: false });
const join = u => updateDoc(hh(u), { members: arrayUnion(u), ['names.' + u]: 'Bo' });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'sq-test', firestore: { rules: readFileSync('firestore.rules', 'utf8') },
    storage: { rules: readFileSync('storage.rules', 'utf8') } });
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

test('skapa hushåll: kort kod nekas, ej inloggad nekas', async () => {
  await assertFails(setDoc(doc(db('a'), 'households', 'SHORT'), { members: ['a'], names: { a: 'A' }, locked: false }));
  await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'households', HH), { members: [], names: {}, locked: false }));
  await assertFails(setDoc(hh('a'), { members: ['a', 'x'], names: { a: 'A' }, locked: false }));
  await assertSucceeds(create());
});

test('max 2 medlemmar, list nekas', async () => {
  await create();
  await assertSucceeds(join('b'));
  await assertFails(getDoc(hh('c')));
  await assertFails(join('c'));
  await assertFails(getDocs(collection(db('a'), 'households')));
});

test('låst hushåll går inte att gå med i, lås kräver 2', async () => {
  await create();
  await assertFails(updateDoc(hh('a'), { locked: true }));
  await assertSucceeds(join('b'));
  await assertFails(updateDoc(hh('b'), { members: ['b'] }));
  await assertSucceeds(updateDoc(hh('a'), { locked: true }));
});

test('bara medlemmar läser/skriver uppdrag', async () => {
  await create(); await join('b');
  const q = { title: 'Köp kaffe', from: 'a', to: 'b', done: false };
  await assertSucceeds(setDoc(doc(db('a'), `households/${HH}/quests/q1`), q));
  await assertFails(setDoc(doc(db('a'), `households/${HH}/quests/q2`), { ...q, from: 'b' }));
  await assertFails(setDoc(doc(db('a'), `households/${HH}/quests/q3`), { ...q, to: 'x' }));
  await assertSucceeds(setDoc(doc(db('a'), `households/${HH}/quests/q4`), { ...q, to: 'both' }));
  await assertSucceeds(setDoc(doc(db('a'), `households/${HH}/quests/q5`), { ...q, to: 'a' }));
  await assertSucceeds(setDoc(doc(db('a'), `households/${HH}/quests/q6`), { ...q, kind: 'free' }));
  await assertFails(setDoc(doc(db('a'), `households/${HH}/quests/q7`), { ...q, kind: 'maybe' }));
  await assertSucceeds(setDoc(doc(db('a'), `households/${HH}/quests/q8`), { ...q, items: [{ t: 'Mjölk', d: false }] }));
  await assertFails(setDoc(doc(db('a'), `households/${HH}/quests/q9`), { ...q, items: Array.from({ length: 51 }, () => ({ t: 'x', d: false })) }));
  await assertSucceeds(updateDoc(doc(db('b'), `households/${HH}/quests/q8`), { items: [{ t: 'Mjölk', d: true }] }));
  await assertSucceeds(setDoc(doc(db('a'), `households/${HH}/quests/r1`), { ...q, rem: [{ at: 1, to: 'b' }] }));
  await assertFails(setDoc(doc(db('a'), `households/${HH}/quests/r2`), { ...q, rem: Array(6).fill({ at: 1, to: 'a' }) }));
  await assertFails(getDoc(doc(db('x'), `households/${HH}/quests/q1`)));
  await assertSucceeds(getDoc(doc(db('b'), `households/${HH}/quests/q1`)));
});

test('köpt-status: ägaren kan aldrig läsa', async () => {
  await create(); await join('b');
  await assertSucceeds(setDoc(doc(db('a'), `households/${HH}/wishes/w1`), { title: 'Parfym', owner: 'a' }));
  await assertFails(setDoc(doc(db('a'), `households/${HH}/wishes/w2`), { title: 'X', owner: 'a', bought: true }));
  await assertFails(setDoc(doc(db('a'), `households/${HH}/purchases/w1`), { viewer: 'a' }));
  await assertSucceeds(setDoc(doc(db('b'), `households/${HH}/purchases/w1`), { viewer: 'b' }));
  await assertFails(getDoc(doc(db('a'), `households/${HH}/purchases/w1`)));
  await assertFails(getDocs(collection(db('a'), `households/${HH}/purchases`)));
  await assertSucceeds(getDocs(query(collection(db('b'), `households/${HH}/purchases`), where('viewer', '==', 'b'))));
  await assertFails(updateDoc(doc(db('b'), `households/${HH}/wishes/w1`), { title: 'Hack' }));
  await assertSucceeds(deleteDoc(doc(db('b'), `households/${HH}/purchases/w1`)));
});

test('kommentarer: medlem läser, by == uid, 1–500 tecken, ingen update', async () => {
  await create(); await join('b');
  const c = (u, id) => doc(db(u), `households/${HH}/comments/${id}`);
  const ok = { q: 'q1', by: 'a', text: 'Hej', at: 1 };
  await assertSucceeds(setDoc(c('a', 'c1'), ok));
  await assertFails(setDoc(c('a', 'c2'), { ...ok, by: 'b' }));
  await assertFails(setDoc(c('a', 'c3'), { ...ok, text: '' }));
  await assertFails(setDoc(c('a', 'c4'), { ...ok, text: 'x'.repeat(501) }));
  await assertFails(setDoc(c('a', 'c5'), { ...ok, extra: 1 }));
  await assertFails(setDoc(c('x', 'c6'), { ...ok, by: 'x' }));
  await assertSucceeds(getDoc(c('b', 'c1')));
  await assertFails(getDoc(c('x', 'c1')));
  await assertFails(updateDoc(c('a', 'c1'), { text: 'Ändrad' }));
  await assertSucceeds(deleteDoc(c('b', 'c1')));
});

test('tokens: bara egen token', async () => {
  await create(); await join('b');
  const t = (u, id) => doc(db(u), `households/${HH}/tokens/${id}`);
  await assertSucceeds(setDoc(t('a', 'a'), { token: 'x', at: 1 }));
  await assertFails(setDoc(t('a', 'b'), { token: 'x', at: 1 }));
  await assertFails(getDoc(t('b', 'a')));
  await assertFails(setDoc(t('x', 'x'), { token: 'x', at: 1 }));
});

test('ta bort medlem: partner ok, icke-medlem nekas, ingen främmande uid', async () => {
  await create(); await join('b');
  const rm = (u, o, extra = {}) => updateDoc(hh(u), { members: [u], ['names.' + o]: deleteField(), locked: false, ...extra });
  await assertFails(rm('c', 'a'));
  await assertFails(updateDoc(hh('a'), { members: ['a', 'x'], 'names.b': deleteField() }));
  await assertFails(updateDoc(hh('a'), { members: ['a'], 'names.b': deleteField(), 'names.x': 'X', locked: false }));
  await assertFails(rm('a', 'b', { 'names.a': 'Ny' }));
  await updateDoc(hh('a'), { locked: true });
  await assertSucceeds(rm('a', 'b'));
  await assertSucceeds(join('c'));
  // städning efter borttagen: token och önskningar
  await env.withSecurityRulesDisabled(async c => {
    const f = c.firestore();
    await setDoc(doc(f, 'households', HH, 'tokens', 'b'), { token: 'x', at: 1 });
    await setDoc(doc(f, 'households', HH, 'wishes', 'w1'), { title: 'X', owner: 'b' });
    await setDoc(doc(f, 'households', HH, 'wishes', 'w2'), { title: 'Y', owner: 'c' });
  });
  await assertSucceeds(deleteDoc(doc(db('a'), 'households', HH, 'tokens', 'b')));
  await assertSucceeds(deleteDoc(doc(db('a'), 'households', HH, 'wishes', 'w1')));
  await assertFails(deleteDoc(doc(db('a'), 'households', HH, 'wishes', 'w2')));
  await assertFails(deleteDoc(doc(db('a'), 'households', HH, 'tokens', 'c')));
});

test('återkommande: rep valideras, deterministiskt id skrivs inte över av partner', async () => {
  await create(); await join('b');
  const q = (u, id, extra) => setDoc(doc(db(u), 'households', HH, 'quests', id), { title: 'Disk', from: u, to: 'both', done: false, ...extra });
  await assertSucceeds(q('a', 's1', { rep: { every: 'week', days: [1, 4] }, rot: true }));
  await assertFails(q('a', 's2', { rep: { every: 'year' } }));
  await assertFails(q('a', 's3', { rep: { every: 'week', days: [0, 1, 2, 3, 4, 5, 6, 0] } }));
  await assertFails(q('a', 's4', { rep: { every: 'day', x: 1 } }));
  await assertFails(q('a', 's5', { rot: 'ja' }));
  await assertSucceeds(q('a', 's1-2026-01-05', { rep: { every: 'day' }, ser: 's1', due: '2026-01-05' }));
  await assertFails(q('b', 's1-2026-01-05', { rep: { every: 'day' }, ser: 's1', due: '2026-01-05' }));
  await assertSucceeds(updateDoc(doc(db('b'), 'households', HH, 'quests', 's1'), { rep: null, rot: null }));
});

test('status och förslag: bara i eget namn', async () => {
  await create(); await join('b');
  const ref = u => doc(db(u), 'households', HH, 'quests', 't1');
  await assertSucceeds(setDoc(ref('a'), { title: 'Disk', from: 'a', to: 'both', done: false, status: 'new' }));
  await assertFails(updateDoc(ref('a'), { status: 'maybe' }));
  await assertFails(updateDoc(ref('a'), { status: 'taken', takenBy: 'b' }));
  await assertSucceeds(updateDoc(ref('b'), { status: 'taken', takenBy: 'b' }));
  await assertSucceeds(updateDoc(ref('a'), { title: 'Diska' }));
  await assertFails(updateDoc(ref('b'), { prop: { due: '2026-02-01', by: 'a' } }));
  await assertFails(updateDoc(ref('b'), { prop: { due: '2026-02-01', by: 'b', x: 1 } }));
  await assertSucceeds(updateDoc(ref('b'), { prop: { due: '2026-02-01', by: 'b' } }));
  await assertSucceeds(updateDoc(ref('a'), { due: '2026-02-01', prop: null }));
  await assertSucceeds(updateDoc(ref('b'), { status: 'new', takenBy: null }));
});

test('mallar: medlem skapar i eget namn, hasOnly, medlem raderar', async () => {
  await create(); await join('b');
  const ref = (u, id) => doc(db(u), 'households', HH, 'templates', id);
  const t = { title: 'Handla', cat: 'handla', kind: 'must', reward: 1, items: ['Mjölk'], list: true, by: 'a', created: 1 };
  await assertSucceeds(setDoc(ref('a', 't1'), t));
  await assertFails(setDoc(ref('a', 't2'), { ...t, by: 'b' }));
  await assertFails(setDoc(ref('a', 't3'), { ...t, x: 1 }));
  await assertFails(setDoc(ref('a', 't4'), { ...t, reward: 9 }));
  await assertFails(setDoc(ref('x', 't5'), { ...t, by: 'x' }));
  await assertFails(getDoc(ref('x', 't1')));
  await assertFails(updateDoc(ref('a', 't1'), { title: 'X' }));
  await assertSucceeds(getDoc(ref('b', 't1')));
  await assertSucceeds(deleteDoc(ref('b', 't1')));
});

test('bilder: img/doneImg måste vara sökväg i hushållet', async () => {
  await create(); await join('b');
  const ref = (u, id) => doc(db(u), 'households', HH, 'quests', id);
  const q = { title: 'Foto', from: 'a', to: 'b', done: false };
  await assertSucceeds(setDoc(ref('a', 'i1'), { ...q, img: `households/${HH}/img/abc123.jpg` }));
  await assertFails(setDoc(ref('a', 'i2'), { ...q, img: 'households/ANNAT1234567/img/abc.jpg' }));
  await assertFails(setDoc(ref('a', 'i3'), { ...q, img: 'https://evil.example/x.jpg' }));
  await assertSucceeds(updateDoc(ref('b', 'i1'), { done: true, doneImg: `households/${HH}/img/d_1-x.jpg` }));
  await assertFails(updateDoc(ref('b', 'i1'), { doneImg: `households/${HH}/img/../x.jpg` }));
  await assertSucceeds(updateDoc(ref('b', 'i1'), { doneImg: null, img: null }));
});

test('storage: bara medlem, bara bild < 1 MB', async () => {
  await create(); await join('b');
  const st = u => (u ? env.authenticatedContext(u) : env.unauthenticatedContext()).storage();
  const p = `households/${HH}/img/abc.jpg`, jpg = { contentType: 'image/jpeg' };
  await assertSucceeds(st('a').ref(p).put(new Uint8Array(10), jpg));
  await assertSucceeds(st('b').ref(p).getMetadata());
  await assertFails(st('x').ref(p).getMetadata());
  await assertFails(st(null).ref(p).getMetadata());
  await assertFails(st('x').ref(`households/${HH}/img/x.jpg`).put(new Uint8Array(10), jpg));
  await assertFails(st('a').ref(`households/${HH}/img/t.txt`).put(new Uint8Array(10), { contentType: 'text/plain' }));
  await assertFails(st('a').ref(`households/${HH}/img/big.jpg`).put(new Uint8Array(1024 * 1024 + 1), jpg));
  await assertFails(st('x').ref(p).delete());
  await assertSucceeds(st('b').ref(p).delete());
});

test('belöningar och inlösen: i eget namn, cost 1–99', async () => {
  await create(); await join('b');
  const ref = (u, c, id) => doc(db(u), 'households', HH, c, id);
  const r = { title: 'Frukost på sängen', cost: 10, by: 'a', created: 1 };
  await assertSucceeds(setDoc(ref('a', 'rewards', 'r1'), r));
  await assertFails(setDoc(ref('a', 'rewards', 'r2'), { ...r, by: 'b' }));
  await assertFails(setDoc(ref('a', 'rewards', 'r3'), { ...r, cost: 0 }));
  await assertFails(setDoc(ref('a', 'rewards', 'r4'), { ...r, x: 1 }));
  await assertFails(updateDoc(ref('b', 'rewards', 'r1'), { cost: 1 }));
  await assertSucceeds(updateDoc(ref('a', 'rewards', 'r1'), { cost: 12 }));
  await assertFails(getDoc(ref('x', 'rewards', 'r1')));
  const d = { reward: 'r1', title: 'Frukost', cost: 12, by: 'b', at: 1 };
  await assertSucceeds(setDoc(ref('b', 'redeemed', 'd1'), d));
  await assertFails(setDoc(ref('a', 'redeemed', 'd2'), d));
  await assertFails(setDoc(ref('b', 'redeemed', 'd3'), { ...d, cost: 100 }));
  await assertFails(updateDoc(ref('b', 'redeemed', 'd1'), { cost: 1 }));
  await assertFails(deleteDoc(ref('a', 'redeemed', 'd1')));
  await assertSucceeds(deleteDoc(ref('b', 'redeemed', 'd1')));
  await assertSucceeds(deleteDoc(ref('b', 'rewards', 'r1')));
});

test('doneBy: bara i eget namn', async () => {
  await create(); await join('b');
  const ref = u => doc(db(u), 'households', HH, 'quests', 'db1');
  await assertSucceeds(setDoc(ref('a'), { title: 'Disk', from: 'a', to: 'both', done: false }));
  await assertFails(updateDoc(ref('a'), { done: true, doneBy: 'b' }));
  await assertSucceeds(updateDoc(ref('b'), { done: true, doneBy: 'b' }));
  await assertSucceeds(updateDoc(ref('a'), { title: 'Diska' }));
  await assertSucceeds(updateDoc(ref('a'), { done: false, doneBy: null }));
});

test('hemligt uppdrag: bara skaparen läser före reveal', async () => {
  await create(); await join('b');
  const ref = (u, id) => doc(db(u), 'households', HH, 'secrets', id);
  const sec = (by, ms) => ({ by, title: 'Middag', desc: 'Bokat bord', reveal: Timestamp.fromMillis(ms) });
  const fut = Date.now() + 864e5, past = Date.now() - 1000;
  await assertSucceeds(setDoc(ref('a', 's1'), sec('a', fut)));
  await assertSucceeds(getDoc(ref('a', 's1')));
  await assertFails(getDoc(ref('b', 's1')));
  await assertFails(getDoc(ref('x', 's1')));
  await assertSucceeds(getDocs(query(collection(db('a'), 'households', HH, 'secrets'), where('by', '==', 'a'))));
  await assertFails(getDocs(collection(db('b'), 'households', HH, 'secrets')));
  await assertSucceeds(setDoc(ref('a', 's2'), sec('a', past)));
  await assertSucceeds(getDoc(ref('b', 's2')));
  await assertFails(setDoc(ref('b', 's1'), sec('b', past)));
  await assertFails(setDoc(ref('a', 's3'), sec('b', fut)));
  await assertFails(setDoc(ref('a', 's4'), { ...sec('a', fut), extra: 1 }));
  await assertFails(setDoc(ref('a', 's5'), { ...sec('a', fut), reveal: 'imorgon' }));
  await assertSucceeds(updateDoc(ref('a', 's1'), { title: 'Picknick' }));
  await assertSucceeds(setDoc(doc(db('a'), 'households', HH, 'quests', 's1'), { title: '🎁 Hemligt uppdrag', from: 'a', to: 'b', done: false, sec: true }));
  await assertFails(setDoc(doc(db('a'), 'households', HH, 'quests', 's6'), { title: 'x', from: 'a', to: 'b', done: false, sec: 'ja' }));
  await assertSucceeds(deleteDoc(ref('b', 's1')));
});

test('önskelista: occ i listan, prio 1–3', async () => {
  await create(); await join('b');
  const w = id => doc(db('a'), `households/${HH}/wishes/${id}`);
  await assertSucceeds(setDoc(w('o1'), { title: 'Bok', owner: 'a', occ: 'jul', prio: 3 }));
  await assertSucceeds(setDoc(w('o2'), { title: 'Bok', owner: 'a', occ: null, prio: null }));
  await assertFails(setDoc(w('o3'), { title: 'Bok', owner: 'a', occ: 'påsk' }));
  await assertFails(setDoc(w('o4'), { title: 'Bok', owner: 'a', prio: 4 }));
  await assertFails(setDoc(w('o5'), { title: 'Bok', owner: 'a', prio: '2' }));
  await assertSucceeds(updateDoc(w('o1'), { prio: 1, occ: 'fodd' }));
  await assertFails(updateDoc(doc(db('b'), `households/${HH}/wishes/o1`), { prio: 2 }));
});

test('karta: geo inom Stockholms län', async () => {
  await create(); await join('b');
  const q = id => doc(db('a'), `households/${HH}/quests/${id}`);
  const base = { title: 'Hämta', from: 'a', to: 'b', done: false };
  await assertSucceeds(setDoc(q('g1'), { ...base, geo: { lat: 59.33, lng: 18.07 } }));
  await assertSucceeds(setDoc(q('g2'), { ...base, geo: null }));
  await assertFails(setDoc(q('g3'), { ...base, geo: { lat: 57.7, lng: 11.97 } }));
  await assertFails(setDoc(q('g4'), { ...base, geo: { lat: 59.33 } }));
  await assertFails(setDoc(q('g5'), { ...base, geo: { lat: 59.33, lng: 18.07, x: 1 } }));
  await assertFails(setDoc(q('g6'), { ...base, geo: { lat: '59.33', lng: 18.07 } }));
  await assertSucceeds(updateDoc(q('g1'), { geo: null }));
});

test('icke-medlem nekas läsa och skriva i alla samlingar', async () => {
  await create(); await join('b');
  const now = Timestamp.now();
  const seed = {
    quests: { title: 'T', from: 'a', to: 'b', done: false },
    comments: { q: 'q1', by: 'a', text: 'Hej', at: now },
    tokens: { token: 't', at: now },
    wishes: { title: 'W', link: '', price: '', note: '', owner: 'a', created: now },
    templates: { title: 'M', cat: 'hem', kind: 'must', reward: 0, by: 'a', created: now },
    rewards: { title: 'R', cost: 5, by: 'a', created: now },
    redeemed: { reward: 'r', title: 'R', cost: 5, by: 'a', at: now },
    secrets: { by: 'a', title: 'S', desc: '', reveal: now },
    purchases: { viewer: 'a', at: now },
  };
  await env.withSecurityRulesDisabled(async c => {
    const f = c.firestore();
    for (const [k, v] of Object.entries(seed)) await setDoc(doc(f, `households/${HH}/${k}/a`), v);
  });
  const x = db('x');
  for (const [k, v] of Object.entries(seed)) {
    await assertFails(getDoc(doc(x, `households/${HH}/${k}/a`)));
    await assertFails(getDocs(collection(x, `households/${HH}/${k}`)));
    await assertFails(setDoc(doc(x, `households/${HH}/${k}/x`), { ...v, by: 'x', owner: 'x', from: 'x', viewer: 'x' }));
    await assertFails(deleteDoc(doc(x, `households/${HH}/${k}/a`)));
  }
});
