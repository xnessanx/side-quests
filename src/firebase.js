// Firebase-konfiguration från env (VITE_FIREBASE_*). Tom config = demo-läge.
const env = import.meta.env;
export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};
export const hasCloud = () => Boolean(firebaseConfig.projectId && firebaseConfig.apiKey);

// Initierar app, Firestore och anonym inloggning en gång. Returnerar { fs, db, uid }.
let ready;
export function fb() {
  ready ??= (async () => {
    const [{ initializeApp }, fs, au] = await Promise.all([
      import('firebase/app'), import('firebase/firestore'), import('firebase/auth'),
    ]);
    const app = initializeApp(firebaseConfig);
    const db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache() });
    const auth = au.getAuth(app);
    await auth.authStateReady();
    if (!auth.currentUser) await au.signInAnonymously(auth);
    return { fs, db, uid: auth.currentUser.uid };
  })();
  return ready;
}

// Pushnotiser via FCM. Sparar token i households/{hh}/tokens/{uid}. Kräver VITE_FIREBASE_VAPID_KEY.
export async function enablePush(hh, onFg) {
  const m = await import('firebase/messaging');
  if (!env.VITE_FIREBASE_VAPID_KEY || !(await m.isSupported())) throw new Error('unsupported');
  if (await Notification.requestPermission() !== 'granted') throw new Error('denied');
  const { fs, db, uid } = await fb();
  const messaging = m.getMessaging();
  const token = await m.getToken(messaging, {
    vapidKey: env.VITE_FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: await navigator.serviceWorker.ready,
  });
  await fs.setDoc(fs.doc(db, 'households', hh, 'tokens', uid), { token, at: Date.now() });
  m.onMessage(messaging, p => onFg?.(p.data || {}));
  return token;
}

// A5: bilder i Storage under households/{hh}/img/{id}.jpg. Fältet på questen = sökvägen.
const st = async () => { const s = await import('firebase/storage'); await fb(); return { s, store: s.getStorage() }; };
export async function uploadImg(hh, blob) {
  const { s, store } = await st();
  const path = `households/${hh}/img/${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}.jpg`;
  await s.uploadBytes(s.ref(store, path), blob, { contentType: 'image/jpeg' });
  return path;
}
const urls = new Map();
export function imgUrl(path) {
  if (!urls.has(path)) urls.set(path, st().then(({ s, store }) => s.getDownloadURL(s.ref(store, path))).catch(() => { urls.delete(path); return ''; }));
  return urls.get(path);
}
export async function delImg(path) {
  if (!path) return;
  const { s, store } = await st();
  return s.deleteObject(s.ref(store, path)).catch(() => {});
}

// Komprimera: max 1280 px, JPEG, sänk kvalitet tills < 300 kB.
export async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  let q = 0.7, b;
  do { b = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); q -= 0.15; } while (b.size > 300e3 && q > 0.2);
  return b;
}
