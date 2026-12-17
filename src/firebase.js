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
