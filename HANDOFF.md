# Side Quests – överlämning

**Ny chatt:** skriv bara *"Läs `HANDOFF.md` i `xnessanx/side-quests` (main) och fortsätt med nästa steg."* Den här filen är alltid aktuell (uppdateras i varje PR).

Privat PWA för två sambor. Båda är jämlika: skapar uppdrag till sig själv, partnern eller båda, kommenterar, sätter påminnelser. Inga roller.

## Arbetssätt
- Spara tokens men arbeta kontinuerligt. Svara på svenska, kortfattat: kod + en rad sammanfattning per steg.
- Läs bara filer som behövs. Riktade ändringar (Edit), skriv inte om hela filer. Inga subagents.
- Fullmakt att köra alla steg utan att fråga. Varje steg = en PR mot `main` som du mergar själv när `npm run build` och `npm run test:rules` är gröna:
  `gh api -X PUT repos/xnessanx/side-quests/pulls/N/merge -f merge_method=squash`
- Säg till användaren när appen fått mer funktionalitet (kort statuslista) så hen kan testa.
- Git: repo `xnessanx/side-quests`, klonat i `/home/user/side-quests`, branch `ccr-78fde105-2rrn7g`. Commit- och PR-footer enligt systemets attribution-reminder.
- **Efter varje merge:** `git fetch && git reset --hard origin/main && git push -f origin HEAD:ccr-78fde105-2rrn7g`. Annars ligger gamla commits kvar på remote och nästa PR blir fel (det hände med PR #3).
- Röktesta i demoläge med Playwright: `VITE_DEMO=1 npm run build && npx vite preview --port 4173`, fyll `#su-name`, klicka `[data-setup=create]`. Startvy = Idag. Nytt uppdrag går som standard till partnern → syns under `[data-tab=quests]` → `[data-filter=sent]`. Kort har `animation: drop` – vänta ~1 s före skärmdump. Demo = localStorage, ingen Firebase.
- Repot `xnessanx/claude` är inte relevant.
- **Kontext/limit:** Säg till användaren (med push-notis) att cleara chatten efter ca 2 PR:er eller när kontexten känns tung. Uppdatera alltid denna fil först, så räcker hänvisningen ovan.

## Status
- Fas 1 klar: Vite, PWA, Netlify, anonym auth, hushåll, rules, rules-tester.
- Fas 2 klar (PR #2, #4–#8): mottagare Mig/Partner/Båda, typ Måste/Om du hinner, kategori Hämta/lämna, inköpslista, kommentarer, påminnelser, push (FCM + `functions/`).
- Push är **inte deployad**: kräver VAPID-nyckel (`VITE_FIREBASE_VAPID_KEY`), Blaze-plan och `firebase deploy --only firestore,functions` (se README).
- Spår A pågår. Klart: **A1** (PR #10), **A2** (PR #11), **A3** (PR #12), **A4** (PR #13), **A5** (PR #14), **A6** (PR #15), **A7** (PR #17), **A8** (PR #18), **A9** (PR #19), **A10** (PR #20). Spår A klart.
- Storage är **inte deployad**: aktivera Storage i konsolen + `firebase deploy --only storage` (se README).
- **Firebase uppsatt:** projekt `side-quests-56792` (Spark). Config hårdkodad i `src/firebase.js` (env skriver över, `VITE_DEMO=1` = demo), `.firebaserc` pekar på projektet. Auth: Email/Password + Google påslagna i konsolen – appen använder **anonym** auth, så Anonymous måste också slås på. Storage avstängt (kräver Blaze) → bilduppladdning (A5) fungerar inte under testperioden. Testning lokalt på localhost, Netlify ej uppsatt. Firestore-rules måste deployas: `npx firebase deploy --only firestore`.
- Bildfunktionen (A5) ignoreras tills vidare enligt användaren.
- Spår B klart: **B1** (PR #21), **B2** (PR #22), **B3** (PR #23), **B4** (PR #24), **B5** (PR #25).
- **Adressökning** (PR #26): 🔍 bredvid Plats i `questForm` (eller Enter) → `geocode(text)` mot Nominatim (bara på knapptryck, max 1/s, `viewbox` = länet, `bounded=1`) → träfflista `.geores` → `setGeo()` + `openPick()` + `m.place(g)` (ny metod på kartan från `pickMap`). CSP `connect-src` har `https://nominatim.openstreetmap.org`. `inside(g)` exporteras från `map.js`.
- **Användaren testar nu** appen på Netlify (Firebase: Anonymous på, rules publicerade). Testprotokoll gavs i chatten.
- **Nästa:** inga planerade steg kvar. Fråga användaren vad som ska göras (förslag: deploya rules/Netlify, slå på Anonymous auth, testa på riktiga telefoner, egen kalender-/kartdesign, e-postlänk för kontoåterställning). Spår B kan göras med Sonnet.

## Struktur
- `index.html`, `src/main.js` (~540 rader, hela appen, vanilla JS, render via template strings + `esc()`), `src/style.css` (~200 rader), `src/firebase.js` (`fb()` → `{fs, db, uid}`, `hasCloud()`, `enablePush(hh, onFg)`, A5: `uploadImg(hh, blob)→path`, `imgUrl(path)` (cachad download-URL), `delImg(path)`, `shrink(file)`).
- `public/`: `_headers` (CSP utan unsafe-inline → **inga `style=""`-attribut**, använd CSS-klasser), `manifest.webmanifest`, `sw.js` (nätverk först, push, notificationclick), `icon.svg`.
- `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `firebase.json`, `tests/rules.test.mjs`, `functions/index.js` (onQuestCreated, onQuestDone, onComment, reminders var 5:e min).
- Kommandon: `npm run build`, `npm run test:rules` (emulator firestore+storage; firebase-tools låst till v14 p.g.a. Java 21), `node --check functions/index.js`.

### main.js – viktiga delar
- `data = { quests, wishes, comments, templates, rewards, redeemed, purchases, meta }`. `store` = `localStore` (demo) eller `firebaseStore` (moln) med `enter, subscribe, add, put, update, remove, setName, setLocked, removeMember, setBought`. Ny samling → lägg i båda stores (default i `data`, `read()`, cloud-`subscribe` `d` + `push()` + loop-listan).
- Hjälpare: `me()`, `partnerId()`, `nameOf(uid)`, `isMine(q)`, `isFree(q)`, `pts(q)` (♥ = reward + 1 om frivilligt), `deadline(due)`, `localDT(ms)`, `commentsOf(qid)`, `unread(qid)`.
- A6: `earned(q,u)` (doneBy, annars to/takenBy), `balance(u)` (HUD ♥ = mitt saldo), `streak(u)`, `weekStats(u)`.
- UI: `render()` → `renderQuests/renderWishes/renderRewards/renderSettings`. Flikar (B1): Idag (`today`), Uppdrag (`quests`), Hemmet (`home`), Önskelista (`wishes`), Mer (`data-tab=more` → senaste av `MORE = plan/rewards/settings`, variabel `more`). Mer-vyer har `moreSeg()` (`data-more` = cal/map/rewards/settings). `section(title, list, cls)` = rubrik + kort. `questCard(q)`, `itemList(q)`, `pushCard()`.
- `sheet(html, onSubmit, ok='Spara')`: bottom-sheet utanför `#app`; `onSubmit` returnerar `false` = stannar öppen. `chips(name, opts, val)` = chip-väljare + dolt fält.
- Klick: `data-act` i `switch` längst ned. Klick inne i `.sheet` ignoreras av den globala hanteraren.
- `notifyNew` (toast vid nytt uppdrag/kommentar), `checkReminders` (var 30 s, dedup `sq-rem-{hh}-{qid}-{at}`), `refreshThread` (live kommentarsheet).
- A7: `SECRET` (platshållartitel), `revealAt(due)`, `secretOf(q)` (null om dold), `hidden(q)`. `store.setSecret(id, {title,desc,reveal}|null)`, `store.add(kind, obj, id?)`. Moln: egna hemligheter via query `by == me`, partnerns via `getDoc` när `revealAt(due) <= nu` (koll vid quest-snapshot + varje minut).
- A9: `renderPlan()` (filter `cal`/`map`), `calM`/`calSel` (vald månad/dag, + förifyller `due`), `drawPlanMap()` efter `render()`, `mapInst` tas bort vid varje render, `mapView` sparar vy. `src/map.js` (lazy chunk med Leaflet + CSS): `showMap(el, pins, view, onMove)`, `pickMap(el, geo, onPick)`, `BOUNDS`. Kort med `geo` har länken "🗺️ Karta" (`data-act="mapgo"`). **Obs:** `#map` = bakgrundens SVG – kartvyn heter `#qmap`/`.qmap`.
- localStorage-nycklar: `sq-profile`, `sq-data-{hh}` (demo), `sq-read-{hh}-{qid}`, `sq-rem-…`, `sq-push`.

## Datamodell (Firestore)
- `households/{kod}`: `{ members:[uid,uid], names:{uid:namn}, locked, created }`. Kod = doc-id, 12 tecken.
- `households/{h}/quests/{id}`: `{ title, desc, cat, due, reward, kind, loc, from, to, done, doneAt, created, list?, items?:[{t,d}], rem?:[{at,to,h?}], remSent? }`.
  - Även `rep?:{every:'day'|'week'|'2week'|'month', days?:[0-6]}`, `rot?:bool`, `ser?:string` (A2).
  - `status?:'new'|'taken'`, `takenBy?:uid|null`, `prop?:{due,by}|null` (A3). Rules: `ownMoves` = takenBy/prop.by får bara sättas till egen uid.
  - `to` = uid eller `'both'`. `kind` = `'must'|'free'`. `items` max 50, `rem` max 5. `remSent` skrivs av Cloud Function.
  - `doneBy?:uid|null` (A6, sätts vid klart, ownMoves = bara egen uid).
  - `img?`, `doneImg?` = Storage-sökväg `households/{h}/img/{id}.jpg` eller null (A5, regex i `imgPath`).
  - `geo?:{lat,lng}|null` (A9, inom Stockholms län, kopieras av återkommande).
  - `validQuest` har ingen `hasOnly` → nya fält ok, men lägg till validering för dem.
- `households/{h}/comments/{id}`: `{ q, by, text, at }` (hasOnly, by == uid, 1–500 tecken, ingen update, medlem får radera).
- `households/{h}/tokens/{uid}`: `{ token, at }` (bara ägaren).
- `households/{h}/wishes/{id}`: `{ title, link, price, note, owner, created, occ?, prio? }` (**hasOnly** – nya fält kräver rules-ändring). `occ` ∈ fodd/jul/ars/namn/annat eller null, `prio` int 1–3 eller null (A8).
- `households/{h}/quests` har även `sec?:bool` (A7). Hemlig quest har `title = '🎁 Hemligt uppdrag'`, `desc = ''`, kräver `due`, ej återkommande, inga rader från mall.
- `households/{h}/secrets/{questId}`: `{ by, title, desc, reveal: Timestamp }` (hasOnly, by == uid; läs bara by eller efter reveal; update bara by; medlem raderar).
- `households/{h}/templates/{id}`: `{ title, desc?, cat, kind, reward, items?:[string], list?, by, created }` (**hasOnly**, by == uid, ingen update, medlem raderar).
- `households/{h}/purchases/{wishId}`: `{ viewer, at }` – ägaren kan aldrig läsa.
- `households/{h}/rewards/{id}`: `{ title, cost(1–99 int), by, created }` (hasOnly, ägaren ändrar, medlem raderar).
- `households/{h}/redeemed/{id}`: `{ reward, title, cost, by, at }` (hasOnly, by == uid, ingen update, bara by raderar = ångra).
- `CATS`: hem, handla, mat, arende, hamta, fix, karlek.

---

## Rekommenderad ordning
1. **Spår A – funktioner/plattform** (datamodell, rules, logik; enkel men fungerande UI med befintliga klasser). Bäst med starkare modell: rules och datamodell är svåra att ändra i efterhand.
2. **Spår B – UI** (design, layout, vyer, polering). Kan göras med Sonnet när Spår A är klart, eftersom datamodellen då ligger fast.

## Spår A – funktioner/plattform

### A1. Inloggning/enheter ✅ KLAR
- Gjort: `isRemove()` i rules (medlem → `members:[uid]`, tar bort partnerns namn, `locked:false`, eget namn orört). Medlem får radera `tokens/{u}` och `wishes` vars ägare inte längre är medlem. `store.removeMember(u)` i båda stores: uppdrag `to==u` → `'both'`, partnerns önskningar raderas. Knapp "Ta bort {partner}" i Hushåll. Borttagen enhet: fel på root-snapshot → `kicked()` loggar ut. `functions` skickar inte push till icke-medlem.
- Obs: borttagen enhet kan gå med igen med koden (platsen är ledig) – lås hushållet när ny enhet gått med. E-postlänk ej gjord (valfritt).

<details><summary>Ursprunglig plan</summary>

- Problem: anonym auth är per enhet. Rensad webbläsardata = utlåst, och fullt hushåll kan inte ta in en ny enhet.
- Förslag: "Ta bort medlem" – den kvarvarande medlemmen tar bort en uid ur `members`/`names`, platsen blir ledig och koden fungerar igen. Rules: medlem får ta bort *en annan* uid, inget annat. Valfritt senare: länka e-post (Firebase email link) för återställning.
- Tester: ta bort partner ok, icke-medlem nekas, kan inte lägga till främmande uid samtidigt.
</details>

### A2. Återkommande sysslor ✅ KLAR
- Gjort: fält `rep:{every, days?}`, `rot`, `ser` (serie-id = första questens id). `nextDue()`, `spawnNext()` i `case 'done'`, `store.put(kind,id,obj)` (setDoc med id `{ser}-{due}`; moln: fel ignoreras om partnern redan skapat). Påminnelser med `h` följer med. Formulär: chips Återkommande + veckodags-checkboxar (`label.day`) + "Turas om". Kort visar 🔁. Inget datum → idag. Ändra till "Nej" sätter `rep:null, rot:null`.
- Rules: `rep` map med hasOnly every/days, `rot` bool/null, `ser` sträng ≤ 40. Tester.

<details><summary>Ursprunglig plan</summary>

- Fält på quest: `rep: { every: 'day'|'week'|'2week'|'month', days?: [0-6] }`, `rot?: true`.
- När en återkommande blir klar: skapa nästa förekomst (ny quest med nästa `due`, samma `rep`, roterad `to` om `rot`). Gör det på klienten i `case 'done'`. Undvik dubbletter om båda klickar: deterministiskt id `{serieId}-{due}` + `setDoc`.
- Rules: validera `rep` (every i listan, days lista ≤ 7).
</details>

### A3. Status och föreslå annan dag ✅ KLAR
- Gjort: knapp "🙋 Jag tar den"/"Släpp" (mottagare), `isMine` false om partnern tagit den. "📅 Annan dag" (mottagare, ej skapare) → `propForm` → `prop`. Den andra ser Godkänn (sätter `due`, `prop:null`)/Neka, förslagsställaren "Dra tillbaka". `.card .prop` i CSS. Push i `onQuestDone`: tagen, nytt förslag, godkänt förslag.

<details><summary>Ursprunglig plan</summary>

- `status: 'new'|'taken'` + befintliga `done` (behåll för bakåtkompatibilitet och Cloud Function). `takenBy: uid`.
- "Föreslå annan dag": `prop: { due, by }`. Den andra godkänner (sätter `due`, tar bort `prop`) eller nekar.
- Ev. push i `functions/` när status blir `taken` eller vid förslag.
</details>

### A4. Mallar ✅ KLAR
- Gjort: 📋-knapp på kortet → `saveTpl(q)` (dubblett per titel stoppas). `questForm` (nytt) visar `.tpls` överst: klick öppnar formuläret förifyllt (rader → `items`), ✕ raderar. Lyssnaren sitter på sheeten (globala klick ignoreras där). Testa med `.sheet .row.mt button:last-child` som Spara, inte `.sheet button`.

<details><summary>Ursprunglig plan</summary>

- `households/{h}/quests` har även `sec?:bool` (A7). Hemlig quest har `title = '🎁 Hemligt uppdrag'`, `desc = ''`, kräver `due`, ej återkommande, inga rader från mall.
- `households/{h}/secrets/{questId}`: `{ by, title, desc, reveal: Timestamp }` (hasOnly, by == uid; läs bara by eller efter reveal; update bara by; medlem raderar).
- `households/{h}/templates/{id}`: `{ title, cat, kind, reward, items?, by }`. Rules + tester. "Spara som mall" från uppdrag, välj mall överst i `questForm`.
</details>

### A5. Bilder ✅ KLAR
- Gjort: fil-input i `questForm` (bara moln, annars hint) + "Ta bort nuvarande bild". 📷-knapp bredvid ✓ Klart (`<label>` med dold `input[data-doneimg]`, global `change`-lyssnare) → klart med `doneImg`. Kort visar `.imgs > figure.qimg > img[data-img]`, `showImgs()` sätter `src` efter `render()`. Ta bort/ändra/ångra raderar filen. Återkommande kopierar inte bild.
- `storage.rules`: medlem via `firestore.get`, filnamn `[A-Za-z0-9_-]{1,40}.jpg`, `image/*`, < 1 MB. Tester för båda.

<details><summary>Ursprunglig plan</summary>

- Firebase Storage: `households/{h}/img/{id}.jpg`. Komprimera på klienten (canvas → JPEG, max 1280 px, kvalitet ~0,7, < 300 kB).
- Kräver `storage.rules` (bara medlem – kolla via `firestore.get`, endast `image/*`, < 1 MB) och post i `firebase.json`. CSP: connect-src täcker `*.googleapis.com`, img-src har `https:`.
- Fält: `img` (vid skapande), `doneImg` (vid klart). Ta bort filer när uppdraget tas bort.
- Demoläge: visa "kräver molnläge".
</details>

### A6. Belöningar, streak, vecka ✅ KLAR
- Gjort: flik 🏆 Belöningar: veckokort per person (klara, ♥, vanligaste kategori, 🔥 streak, saldo), butik (+ = ny belöning, Lös in disabled vid för lågt saldo, Ändra/✕), historik med Ångra. `doneBy` sätts vid klart. Saldo kan inte skyddas i rules (klientberäknat) – ok för två sambor.

<details><summary>Ursprunglig plan</summary>

- `households/{h}/rewards/{id}`: `{ title, cost, by }` (butik). `households/{h}/redeemed/{id}`: `{ reward, by, at, cost }`.
- Saldo per person = intjänade ♥ (`pts` på klara uppdrag där personen var mottagare) − inlösta. Räknas på klienten.
- Streak: dagar i rad med minst ett klart uppdrag (från `doneAt`). Veckosammanfattning: klara per person, ♥, vanligaste kategori.
</details>

### A7. Hemligt kärleksuppdrag ✅ KLAR
- Gjort: kryssruta "🤫 Hemligt" i `questForm` (kräver datum, ej återkommande). Hemligheten skrivs före questen. Mottagaren ser "🎁 Hemligt uppdrag · 🤫 Avslöjas {datum}" utan knappar (utom 💬) tills dagen; skaparen ser riktig titel + "🤫 Hemligt till". 📋 dold för hemliga. Ta bort raderar hemligheten. Push från functions visar platshållartiteln.

<details><summary>Ursprunglig plan</summary>

- **Kan inte** döljas med ett fält – mottagaren kan läsa hela dokumentet. Lägg titel/beskrivning i `households/{h}/secrets/{questId}` med `allow read: if resource.data.by == uid() || request.time >= resource.data.reveal` (`reveal` = timestamp för deadline-dagen 00:00). Questen visar "🎁 Hemligt uppdrag" tills dess.
- Tester för båda fallen.
</details>

### A8. Önskelista utökad ✅ KLAR
- Gjort: `OCC`, `PRIO` i main.js. Chips "Hur gärna?" + "Tillfälle" i `wishForm`. Kortet visar prio, tillfälle och domän (`domain(link)`) istället för "Länk" – ingen serverhämtning (Spark). Listan sorteras på prio, sedan nyast. Filter-chips per tillfälle (`wocc`, `data-act="wocc"`) visas bara om tillfällen finns. Rules + test.

<details><summary>Ursprunglig plan</summary>

- Nya fält `occ` (tillfälle) och `prio` (1–3). **Uppdatera `hasOnly` i `validWish`.**
- Länkförhandsvisning kräver serverhämtning (CORS): callable Cloud Function som hämtar `og:title/og:image`, eller visa bara domän.
</details>

### A9. Kalender och karta ✅ KLAR
- Gjort: flik 🗓️ Plan med Kalender (månadsrutnät mån–sön, siffra = öppna, rött = försenat, ✓ = alla klara, tryck dag → kort) och Karta (Leaflet/OSM, `maxBounds` länet, pins = öppna uppdrag med `geo`, popup med titel). Formulär: "🗺️ Sätt nål på karta" → tryck på kartan; "Ta bort nål". Rules + test. Geokodning tillagd senare (se Status: Adressökning).

<details><summary>Ursprunglig plan</summary>

- Kalender: ren klientvy från `due` (månadsrutnät). Ingen datamodell.
- Karta: Leaflet + OSM-tiles. Bundla Leaflet via npm inklusive CSS (CSP tillåter inte CDN-script). Begränsa till Stockholms län (`maxBounds` ca [[58.7,17.2],[60.2,19.5]]). Lägg `geo: {lat, lng}` på quest; enklast att användaren trycker på kartan för att sätta nål (Nominatim-geokodning har användningsregler).
</details>

### A10. Export/backup ✅ KLAR
- Gjort: kort "Backup" i Hushåll, `exportData()` laddar ner `side-quests-{datum}.json` (`{app, version:1, exported, household, by, ...data}` utan `purchases`, `secrets` utan `mine`). Ingen import. Rules-test: icke-medlem nekas läsa/lista/skriva/radera i alla samlingar.

---

## Spår B – UI

Nuvarande stil: GTA-inspirerad karta som bakgrund (genererad SVG i `drawMap()`), navy/rosa, Bebas Neue-rubriker, kort med "pin"/droppe till vänster, "MISSION PASSED"-overlay. Variabler i `:root`: `--navy, --navy2, --pink, --pink-soft, --text, --muted, --green`. Klasser: `.hud, .stats, .tabs, .seg, .quest, .pin, .drop, .card, .badge-new, .btn(.ghost/.full/.small), .chips, .meta, .actions, .sheet, .sheet-bg, .row, .kind(.must/.free), .items, .need, .thread, .cmt, .unread`.

**Regel:** inga `style=""`-attribut och inga inline-script (CSP). Allt i `style.css`.

### B1. Navigering och vyer ✅ KLAR
- Gjort: `renderToday()` (datum, klara idag, Försenat → Idag (måste) → Om du hinner (frivilliga idag/utan datum), länk till Uppdrag för resten; + förifyller idag). `renderHome()` (öppna återkommande grupperade på ansvarig `takenBy || to`: Mitt/Partners/Delat; + förifyller `rep: week`). Mer = Kalender/Karta/Belöningar/Hushåll, minns senaste. Planens egen seg borttagen.

<details><summary>Ursprunglig plan</summary>

- Flikar idag: Uppdrag, Önskelista, Hushåll. Förslag: **Idag** (min lista idag + försenat), **Uppdrag** (Till mig / Till partner / Avklarade), **Hemmet** (återkommande + ansvarig), **Önskelista**, **Mer** (kalender, karta, belöningar, inställningar). Max 5 flikar.
- "Idag" som startvy: försenat (rött) överst, sedan idag, sedan "om du hinner".
</details>

### B2. Uppdragskortet ✅ KLAR
- Gjort: kortet är kompakt som standard: rubrik är `button.head` (`data-act="open"`, `aria-expanded`, ▾/▴) + `.tags` (chips `.tag`: status Ny/🙋/✓ Klar, → mottagare, Måste/Om du hinner, ⏱ deadline (`.late` rött, `.today` rosa), ♥, 🔁, 🛒 x/y, 💬 n) + förslag (`prop`) + ✓ Klart. Expanderat (`openQ` Set, nollställs inte vid render) visar beskrivning, bilder, meta, rader och alla knappar. Svep på `.quest[data-q]` (touch): höger > 80 px = klart, vänster = ta/släpp; bara egna öppna, ej dolda. Transform sätts på `.card` (`.quest` har `animation: drop` som skriver över). Playwright: kort syns med `.card .head`, expanderade knappar under `.card.open .actions`.

<details><summary>Ursprunglig plan</summary>

- Tydligare hierarki: titel, mottagare, typ, deadline-chip, ♥.
- Kompakt läge i listan, expandera för beskrivning, inköpslista, kommentarer och påminnelse.
- Svep: höger = klart, vänster = ta/skjut upp (valfritt).
- Status-chips (Ny / Jag tar den / Klar) när A3 finns.
</details>

### B3. Formulär (`questForm`) ✅ KLAR
- Gjort: ordning Mallar → Uppdrag → Till → Typ → Senast/Belöning, resten i `<details class="more">` (öppen vid ändra/beskrivning/rep). Återkommande visar `.repx` (dagar `.weekx` bara för vecka/varannan). Påminnelse = chips `remk` (''/at/h) som visar `.rem-at`/`.rem-h`/`.remx` via `.hide` (lyssnare på sheeten). `remk` rensar det andra fältet vid spara. Bildfältet visas bara i molnläge.

<details><summary>Ursprunglig plan</summary>

- Idag långt. Dela i "snabbt" (titel, till, typ) + "Mer" (beskrivning, kategori, datum, belöning, plats, påminnelse, återkommande, bild).
- Påminnelse: chips "Ingen / Vid tid / X h före" som visar rätt fält (toggla med klass, inte style).
- Mallar som chips överst.
</details>

### B4. Tema, läsbarhet, tillgänglighet ✅ KLAR
- Gjort: `ui = {theme:'auto'|'light'|'dark', text:''|'lg'}` i localStorage `sq-ui`, `applyUi()` sätter `data-theme` (alltid light/dark) och `data-text=lg` på `<html>` + `meta[theme-color]`, följer `prefers-color-scheme` vid auto. Kort "Utseende" i Hushåll (`data-act=uitheme/uitext`). CSS-variabler: `--ink` (fast navy), `--on-pink` (text på rosa), `--panel`, `--line`, `--line2`, `--red`, `--red-t`, `--focus`; ljust tema överskriver dem i `:root[data-theme=light]`. **Använd variablerna, inga hårdkodade rgba/navy-text.** Stor text = `zoom: 1.15` på `#app`, nav, sheet, fab, toast (kartor nollställs). Kontrast AA kontrollerad. Tryckytor ≥ 44 px, `:focus-visible`, `prefers-reduced-motion`, aria-labels (fab, ☐, ✕, 💬, HUD, nav-ikoner aria-hidden). `.sr` = skärmläsartext. Fix: `.today`-regeln krockade med `.tag.due.today` → nu `div.today`. Ghost-knappar har `--panel`-bakgrund.

<details><summary>Ursprunglig plan</summary>

- Ljust/mörkt tema (`prefers-color-scheme` + manuellt val, `data-theme` på `<html>`).
- Större text-läge. Kontrast WCAG AA (kolla liten text och `--muted`).
- Tryckytor ≥ 44 px, `aria-label` på ikonknappar (✕, ☐, 💬), synlig fokusmarkering.
</details>

### B5. Små förbättringar ✅ KLAR
- Gjort: PNG-ikoner `public/icon-192.png`, `icon-512.png` (any + maskable), `apple-touch-icon.png` (renderade från `icon.svg` med Playwright); notiser använder `icon-192.png`, SW-cache `sq-v2`. Laddningsvy `.loading` (statisk i `index.html` + `loading()` i `connect()`). Belöningar: veckan som rutor `.week > .wk` (klara, intjänat, streak, saldo), butiken sorterad på pris med `progress` och "x ♥ kvar"/"✓ Råd nu". Fix: `.small` gjorde `.btn.small` grå och liten → egen regel. Tomlägen fanns redan i alla vyer. Kalender/karta oförändrade.

<details><summary>Ursprunglig plan</summary>

- Tomlägen per vy.
- PNG-ikoner 192/512 i manifest (bättre på iOS/Android än bara SVG), även för notiser.
- Laddningsläge vid uppstart (moln).
- Egen design för belöningsbutik, kalender, karta och veckosammanfattning när A6–A9 finns.
</details>

## Kända begränsningar
- Anonym auth per enhet: löst via "Ta bort medlem" (A1), ingen kontoåterställning.
- Push otestad i verklig miljö (kräver deploy). iPhone: iOS 16.4+, hemskärmen.
- Påminnelser utan push fungerar bara medan appen är öppen.
