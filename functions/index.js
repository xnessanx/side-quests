// Push-notiser för Side Quests. Deploy: se README ("Pushnotiser").
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';

initializeApp();
const db = getFirestore();
const REGION = 'europe-west1';

// Skicka data-meddelande till uids i hushållet h. Ogiltiga tokens tas bort.
async function push(h, uids, data) {
  const refs = [...new Set(uids)].filter(Boolean).map(u => db.doc(`households/${h}/tokens/${u}`));
  if (!refs.length) return;
  const docs = (await db.getAll(...refs)).filter(d => d.exists && d.get('token'));
  await Promise.all(docs.map(d => getMessaging()
    .send({ token: d.get('token'), data, webpush: { headers: { Urgency: 'high', TTL: '86400' } } })
    .catch(e => /registration-token-not-registered|invalid-argument/.test(e.code) && d.ref.delete())));
}

const members = async h => (await db.doc(`households/${h}`).get()).get('members') || [];
const names = async h => (await db.doc(`households/${h}`).get()).get('names') || {};
const recipients = async (h, q) => {
  const m = await members(h);
  return q.to === 'both' ? m.filter(u => u !== q.from) : q.to === q.from || !m.includes(q.to) ? [] : [q.to];
};

export const onQuestCreated = onDocumentCreated({ document: 'households/{h}/quests/{q}', region: REGION }, async e => {
  const q = e.data.data(), { h } = e.params;
  const n = await names(h);
  await push(h, await recipients(h, q), { title: '📍 Nytt uppdrag från ' + (n[q.from] || 'partnern'), body: q.title, tag: 'q-' + e.params.q });
});

export const onQuestDone = onDocumentUpdated({ document: 'households/{h}/quests/{q}', region: REGION }, async e => {
  const before = e.data.before.data(), q = e.data.after.data(), { h } = e.params;
  // A3: någon tog uppdraget / föreslog annan dag / svarade på förslag.
  if (!q.done && q.takenBy && q.takenBy !== before.takenBy && q.takenBy !== q.from) {
    const n = (await names(h))[q.takenBy] || 'Partnern';
    return push(h, [q.from], { title: '🙋 ' + n + ' tar den', body: q.title, tag: 't-' + e.params.q });
  }
  if (q.prop && q.prop.due !== before.prop?.due) {
    const n = (await names(h))[q.prop.by] || 'Partnern';
    return push(h, (await members(h)).filter(u => u !== q.prop.by), { title: `📅 ${n} föreslår ${q.prop.due}`, body: q.title, tag: 'p-' + e.params.q });
  }
  // Bara godkännande pushas (nekat vs. tillbakadraget går inte att skilja åt här).
  if (before.prop && !q.prop && q.due === before.prop.due && q.due !== before.due) {
    return push(h, [before.prop.by], { title: `📅 Ny dag godkänd: ${q.due}`, body: q.title, tag: 'p-' + e.params.q });
  }
  if (before.done || !q.done) return;
  // Den som skapade uppdraget får veta – utom om hen skickade det till bara sig själv.
  if (q.to === q.from) return;
  const done = q.to === 'both' ? 'Ni' : (await names(h))[q.to] || 'Partnern';
  await push(h, [q.from], { title: '✅ MISSION PASSED', body: `${done} klarade: ${q.title}`, tag: 'd-' + e.params.q });
});

export const onComment = onDocumentCreated({ document: 'households/{h}/comments/{c}', region: REGION }, async e => {
  const c = e.data.data(), { h } = e.params;
  const [m, n, q] = await Promise.all([members(h), names(h), db.doc(`households/${h}/quests/${c.q}`).get()]);
  await push(h, m.filter(u => u !== c.by), {
    title: `💬 ${n[c.by] || 'Partnern'}${q.exists ? ' om ' + q.get('title') : ''}`, body: c.text.slice(0, 200), tag: 'c-' + c.q,
  });
});

// Påminnelser: var 5:e minut, skicka förfallna rem som inte redan skickats (remSent).
export const reminders = onSchedule({ schedule: 'every 5 minutes', region: REGION, timeZone: 'Europe/Stockholm' }, async () => {
  const now = Date.now();
  const snap = await db.collectionGroup('quests').where('done', '==', false).get();
  await Promise.all(snap.docs.map(async d => {
    const q = d.data(), sent = q.remSent || [], h = d.ref.parent.parent.id;
    const due = (q.rem || []).filter(r => r.at <= now && r.at > now - 864e5 && !sent.includes(r.at));
    if (!due.length) return;
    await d.ref.update({ remSent: FieldValue.arrayUnion(...due.map(r => r.at)) });
    await Promise.all(due.map(r => push(h, [r.to], {
      title: '⏰ Påminnelse', body: q.title + (q.due ? ` (senast ${q.due})` : ''), tag: `sq-rem-${h}-${d.id}-${r.at}`,
    })));
  }));
});
