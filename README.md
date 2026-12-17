# side-quests
## Pushnotiser (FCM + Cloud Functions)

Kräver Blaze-planen (Cloud Functions + Cloud Scheduler).

1. Firebase console → Project settings → Cloud Messaging → **Web Push certificates** → generera nyckelpar.
   Lägg den publika nyckeln som `VITE_FIREBASE_VAPID_KEY` i `.env` och i Netlify.
2. Deploya regler, index och funktioner:
   ```sh
   cd functions && npm install && cd ..
   npx firebase login
   npx firebase deploy --only firestore,storage,functions --project <ditt-projekt-id>
   ```
3. I appen: **Hushåll → 🔔 Slå på notiser** på varje telefon.
   iPhone: iOS 16.4+, och appen måste först läggas till på hemskärmen (Dela → Lägg till på hemskärmen).

Funktioner (`functions/index.js`, region `europe-west1`):
- `onQuestCreated` – nytt uppdrag → mottagaren.
- `onQuestDone` – klart → den som skapade uppdraget.
- `onComment` – ny kommentar → den andra.
- `reminders` – var 5:e minut, skickar förfallna `rem` och markerar dem i `remSent`.

Tokens sparas i `households/{h}/tokens/{uid}`. Utan funktionerna fungerar påminnelser ändå medan appen är öppen.

## Bilder (Firebase Storage)

1. Firebase console → **Storage** → Kom igång (välj region, t.ex. `europe-west1`). Sätt `VITE_FIREBASE_STORAGE_BUCKET` i `.env` och Netlify.
2. Deploya reglerna: `npx firebase deploy --only storage --project <ditt-projekt-id>`. Första gången frågar CLI:t om Storage får läsa Firestore (cross-service rules) – svara ja.
3. Bilder komprimeras på telefonen (max 1280 px, < 300 kB). Visas via nedladdnings-URL (innehåller en hemlig token).
