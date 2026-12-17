# Side Quests – överlämning

Privat PWA för två sambor. Båda är jämlika: skapar uppdrag till sig själv, partnern eller båda, kommenterar, sätter påminnelser. Inga roller.

## Arbetssätt
- Kortfattat: kod + en rad sammanfattning per steg. Svara på svenska.
- Läs bara filer som behövs. Riktade ändringar (Edit), skriv inte om hela filer.
- Ett steg i taget, vänta på "kör". Bygg/testa när ett steg är klart. Inga subagents.
- Git: branch `ccr-78fde105-2rrn7g` i `xnessanx/claude`, PR mot `main`.

## Status
- **Fas 1 klar** (PR #4 mergad, PR #5 öppen): Vite-projekt, env-config, PWA, Netlify-headers, anonym auth, hushåll, Firestore rules, rules-tester.
- Fas 2 klar (PR #2, #4–#8): mottagare, typ Måste/Om du hinner, inköpslista, kommentarer, påminnelser, push (functions/ – deploy enligt README).
- **Nästa: Fas 3.**

## Struktur (`side-quests/`)
- `index.html`, `src/main.js` (hela appen, vanilla JS, render via template strings + `esc()`), `src/style.css`, `src/firebase.js` (`fb()` → `{ fs, db, uid }`, anonym inloggning; `hasCloud()`).
- `public/`: `_headers` (CSP utan unsafe-inline → **inga `style=""`-attribut**, använd CSS-klasser), `manifest.webmanifest`, `sw.js`, `icon.svg`.
- `firestore.rules`, `firebase.json`, `tests/rules.test.mjs`.
- `vite.config.js` stänger av ärvd PostCSS/Tailwind från repots rot.
- Kommandon: `npm run build`, `npm run test:rules` (emulator; firebase-tools låst till v14 p.g.a. Java 21).

## Datamodell (Firestore)
- `households/{kod}`: `{ members: [uid, uid], names: {uid: namn}, locked, created }`. Kod = doc-id, 12 tecken (ABC utan förväxlingsbara), visas `XXXX-XXXX-XXXX`. `list` nekas; `get` för icke-medlem bara om olåst och < 2 medlemmar.
- `households/{h}/quests/{id}`: `{ title, desc, cat, due, reward, loc, from, to, done, doneAt, created }`. Rules: `from` = inloggad, `to` ∈ members.
- `households/{h}/wishes/{id}`: `{ title, link, price, note, owner, created }` (hasOnly; bara ägaren ändrar).
- `households/{h}/purchases/{wishId}`: `{ viewer, at }`. viewer = köparen; ägaren kan aldrig läsa.
- Store-gränssnitt i `main.js` (`localStore` = demo, `firebaseStore` = moln): `enter, subscribe, add, update, remove, setName, setLocked, setBought`. Hjälpare: `me()`, `partnerId()`, `nameOf(uid)`.
- Ändras datamodellen → uppdatera `firestore.rules` + tester.

## Kvar enligt plan

### Fas 2 – Kärnan för ett par
- Mottagare: Mig / Partner / Båda (rules: `to` ∈ members eller `'both'`).
- Två typer: Måste (överst, deadline) och Frivilligt/"om du hinner" (extra ♥, ingen press).
- Kategorier: Hemmet, Handla, Hämta/lämna, Ärenden, Fixa, Kärlek.
- Inköpslista i uppdrag: bockbara rader, båda lägger till live. "Vi behöver"-knapp → varan i öppen inköpslista.
- Kommentarer per uppdrag, båda hållen. Antal olästa på kortet.
- Påminnelser: båda kan sätta på valfritt uppdrag (tid eller "X h före deadline") till sig själv eller partnern.
- Push (FCM + Cloud Function): nytt uppdrag, ny kommentar, påminnelse, klart. Guide i appen: iPhone kräver iOS 16.4+ och hemskärmen.

### Fas 3 – Hemmet i vardagen
- Återkommande sysslor (dagligen, veckodag, varannan vecka, månadsvis).
- Vy "Min lista idag": idag + försenat. Vy "Hemmet": alla återkommande sysslor + ansvarig, byt/rotera.
- Status: Ny → Jag tar den → Klar. Föreslå annan dag.
- Mallar (snabbskapa). Bild i uppdrag + valfri bild vid klart, komprimera på klienten.

### Fas 4 – Det roliga
- Belöningsbutik (lös in ♥). Streak + veckosammanfattning.
- Kärleksuppdrag med dold titel till deadline-dagen.
- Önskelista: tillfälle, prioritet, länkförhandsvisning.
- Delad kalendervy. Karta (Leaflet/OSM), endast Stockholms län, nålar för uppdrag med plats.

### Fas 5 – Underhåll
- Export/backup JSON. Ljust/mörkt tema, större text, god kontrast. (Rules-tester finns redan – utöka.)

## Kända begränsningar
- Anonym auth är per enhet: rensad webbläsardata = utlåst, och fullt hushåll kan inte ta in en ny enhet. Behöver lösning (t.ex. ta bort medlem / e-postlänk) senare.
