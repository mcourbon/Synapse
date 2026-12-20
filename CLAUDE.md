# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Workflow

- **Never run `git push` without asking first and getting an explicit yes** — every time, no exceptions. Permission to push one change does not carry over to the next change later in the same session, even if the earlier instruction was "commit et push". Local commits without pushing are fine to do proactively.
- OTA updates: `npx eas-cli@latest update --channel preview -m "…"`. The phone runs a **preview** build (channel `preview`); an update sent to `production` never reaches it (happened on 16/12/2026).
- UI wording (decided 20/12/2026): « collection » (never « deck »), « Recto / Verso » (not « Question / Réponse »), always « tu » — except the privacy policy, which stays in « vous ».

## Commands

```bash
# Start dev server (opens Expo DevTools)
npx expo start

# Run on specific platform
npx expo start --ios
npx expo start --android
npx expo start --web

# Build for web
npx expo export --platform web

# Run native builds (requires native toolchain)
npx expo run:ios
npx expo run:android
```

`npm test` runs the unit tests in `tests/` (Node's built-in `node:test` with type stripping, no dependency; tests import `../utils/x.ts` with the extension, hence `allowImportingTsExtensions`). Only pure modules are covered: `utils/fsrs.ts`, `utils/date.ts`, `utils/fiche.ts`, `utils/engagement.ts`. No lint. `npx tsc --noEmit` type-checks the whole project.

## Environment Variables

Required in `.env.local`:
```
EXPO_PUBLIC_SUPABASE_URL=...
EXPO_PUBLIC_SUPABASE_ANON_KEY=...
```

## Architecture

**Stack:** Expo (SDK 53) + React Native 0.79 + TypeScript strict, with Supabase as the backend (auth, database, storage). File-based routing via expo-router v5.

### Routing (`app/`)

All screens use `headerShown: false`. Auth is enforced at the root layout level — `app/_layout.tsx` checks the auth context and renders `AuthScreen` instead of the stack if no session exists.

| Route | Purpose |
|---|---|
| `/` | Home dashboard **and** review session, same screen/component (see below) |
| `/decks` | Collections list — CRUD on decks |
| `/deck/[id]` | Deck detail/list **and** practice mode, same screen/component (see below) |
| `/profile` | Profile, stats, settings (daily goal, link to achievements) |
| `/achievements` | Badges (some secret), streak, streak freezes, daily goal |

There is no `/review/global` and no `/card/[id]` route (both deleted). Every
route-based transition tried for either — `presentation: 'modal'`, plain push,
`animation` set to `fade`/`slide_from_bottom`/`none` — caused a black/white flash
and/or a frozen screen no combination of props could suppress (a modal presentation
animates itself independently of `animation`; even a plain push showed the same
symptom, which is what `/card/[id]` used). The fix both times was to stop navigating
there at all:

- Review lives inside `app/index.tsx` as a second visual mode of the home screen
  (`mode: 'home' | 'review'` state, no route change). Tapping the home tinycard fetches
  due cards, shuffles them (keeping the already-shown card first), and morphs the
  screen in place via a single `transitionAnim` Animated.Value driving crossfades
  (topBar decks↔back and profile↔streak icons, welcome message↔"Révision globale"
  title+counter) and the card's position/shape (top/bottom insets, border width) —
  since the tapped card's `front` text is already on screen, the card's own text never
  needs to fade. Answer buttons fade out via `reviewLayerOpacity` on exit (same
  speed as the title, in sync with the FAB fading in) instead of popping instantly.
  Answers are written in the background through `writeQueueRef` (serialized promise
  chain — `StatsTracker.trackReview` is a read-modify-write on `user_stats`, so
  parallel writes would lose counts); anything re-reading data (stats refresh,
  home tinycard) waits on that queue.
  Android hardware back returns to home mode instead of exiting (`BackHandler`, only
  active while `mode === 'review'`).
- Practice ("S'entraîner") lives inside `app/deck/[id].tsx` as a second visual mode
  of the deck screen (`mode: 'list' | 'training'` state). Reuses the deck's
  already-fetched `cards` (shuffled locally) instead of a fresh fetch. Same
  behavior as before: no real FSRS/stats writes, full deck loop with reshuffle
  ("Continuer" on the end-of-session modal), free flip/re-flip. Android hardware
  back returns to list mode (`BackHandler`, only active while `mode === 'training'`).

### Answering: swipe, two responses (`components/SwipeableCard.tsx`, `components/AnswerButtons.tsx`)

Both review and practice use two answers instead of the former three buttons
(Difficile/Moyen/Facile — kept on the `boutons-3-reponses` branch): swipe right /
"Je savais" -> `'medium'` (FSRS Good), swipe left / "À revoir" -> `'hard'` (Again).
`'easy'` is no longer sent but still handled for history. "À revoir" pushes the card
back at the end of the session queue (`goToNextCard(queueLength)` takes the new
length since state isn't updated yet). The swipe only engages once the answer is
shown, and only on a clearly horizontal move (capture phase), so taps and vertical
scrolls of long texts keep working. The `useCardSwipe()` panHandlers must sit on a
View that WRAPS the tap Pressable, not on the card: the Pressable becomes responder
on touch start, and the responder system then only lets its ancestors take over —
handlers on the card (a descendant) are never consulted (that was the first, broken
version). It's a controlled drag: the card follows the finger, its bottom border
and text tint progressively to green/red (`swipe.tint(base)`), fully colored exactly
at the validation threshold; releasing past it validates, before it springs back.
A quick flick (≥ 0.5 px/ms, ≥ 25px) also validates short of the threshold, and a
strong flick back cancels even past it — see `swipeDecision()`. `translateX` is JS-driven (colors can't run on the native
driver), so `<SwipeableCard swipe>` keeps its own Animated.View, separate from the
native-driven scale node (cardScaleWrapper). Practice mode's `resetKey` includes a
`trainingSession` counter so a new session always re-centers the card that flew
off-screen on the previous last answer. A haptic tick fires on threshold crossing and on
validation (`utils/haptics.ts`, expo-haptics system effects; the core `Vibration` API
was tried first and wasn't felt on Android). expo-haptics is native: it shipped with
app version / runtime 1.1.0, so OTA updates never reach 1.0.0 builds that lack it —
bump the version again whenever a native module is added.

"Annuler" (`components/UndoButton.tsx`, under the card counter) restores the state
before the last answer, card shown answer-side. In review, the last answer is kept in
`pendingAnswerRef` and only enters `writeQueueRef` on the next answer, at session end
or on exit — so undo never has to revert FSRS fields or `user_stats` counters
server-side. The end-of-session modal shows `components/SessionSummary.tsx`
(first-try known / to review / duration), animated in while the progress circle fills.

### Fiches (`utils/fiche.ts`)

A fiche is a card with an empty `back` (no DB column/migration, works in guest mode).
Its `front` holds one piece of info per line, the first line being the title (shown on
the home tinycard and in lists via `cardTitle`). In review each tap reveals the next
line (active recall); answers unlock once all lines are shown. Up to 1000 chars vs 300
for a regular card. Type is picked with `components/CardTypeToggle.tsx` in the add and
edit modals (`components/EditCardModal.tsx`, opened from the deck screen).

Notes import (Profil > Importer des cartes ou des notes, `components/ImportCsvModal.tsx`):
pasted text is split by `splitNotesIntoFiches()` without any AI: one fiche per block
separated by a blank line (a `#` heading also starts a block), first line = title,
bullets stripped, one-line blocks skipped, fiches over 1000 chars split with a
"(suite)" title.

CSV export (Profil > Exporter une collection, `components/ExportCsvModal.tsx`): one collection
per file, `utils/csvExport.ts` writes `recto,verso,categories` (UTF-8 BOM for Excel, `;` between
categories, fiches with an empty verso) and the import reads it back (a row with an empty verso
and a multi-line recto is a fiche). Saved by `lib/csvFileWriter.ts`: Android lets the user pick a
folder (expo-file-system Storage Access Framework, no new native module), web downloads, iOS
opens the share sheet. Images are not exported.

Native root background is synced to theme via expo-system-ui in ThemeContext, fixing
an earlier, separate white-flash issue on screen transitions elsewhere in the app —
see git history.

### Auth & Theme (contexts/)

- **`AuthContext`** — Supabase session + guest/demo mode (stored in AsyncStorage). Provides `user`, `session`, `signUp`, `signIn`, `signOut`, `signInAsGuest`.
- **`ThemeContext`** — Light/dark toggle persisted to AsyncStorage. Provides `theme` (color object), `isDark`, `toggleTheme`. Light defaults to Apple blue (`#007AFF`), dark to `#0A84FF`.

### Supabase (`lib/supabase.ts`)

Single client export. Tables: `decks`, `cards`, `user_stats`. Storage bucket: `avatars` (path pattern: `{userId}/avatar-{timestamp}.{ext}`).

Free-tier project: it pauses after ~7 days without activity (DNS stops resolving, app
used to spin forever). `.github/workflows/supabase-keepalive.yml` queries it every 3
days (repo secrets `SUPABASE_URL` / `SUPABASE_ANON_KEY`). Requests time out after 20s
(`fetchWithTimeout`); a network failure at startup keeps the stored session and shows
"Serveur injoignable" + retry (`connectionError` / `retryConnection` in AuthContext)
instead of the login screen.

### Cohérence entre les apps de la famille (marque Endogène : Synapse, Leptine, Axone muscu à venir, méditation à venir)

- Icônes : Phosphor, version **bold**, partout et toujours (`fill` pour un état actif seulement).
  Pas d'autre jeu, pas d'emoji comme icône. Synapse utilise encore Ionicons / MaterialCommunityIcons :
  à migrer vers Phosphor bold (phosphor-react-native, import icône par icône).
- Formes communes : cartes arrondies (16), bouton + carré arrondi en bas à droite, cases rondes ;
  chaque app garde sa couleur (Synapse bleu, Leptine vert).
- Textes d'information impersonnels ; rien ne doit bouger ou se redimensionner à la sélection.

### Projet Supabase partagé : Synapse + Leptine (+ futures apps)

- Un seul projet Supabase pour toutes les apps de la famille, **un compte commun** (`auth.users`).
  Chaque app a son schéma : Synapse = `public` (`decks`, `cards`, `user_stats`, bucket `avatars`),
  Leptine (app calories, dépôt `../Leptine`) = `leptine` (nommé `papille` du 16 au 20/12/2026), Axone (muscu, à venir) = `axone`.
  Ne jamais toucher aux tables d'une autre app depuis une app.
- Emails d'auth partagés (Auth > Emails) : « Confirm sign up » en français, version Leptine si
  `user_metadata.leptine` (ou `papille`) est posé à l'inscription, sinon version Synapse ; « Reset password » =
  code à 6 chiffres (`{{ .Token }}`) à saisir dans l'app (Leptine le gère ; pas encore Synapse).
- **Sauvegardes** : le plan gratuit n'en a aucune. Dépôt privé `mcourbon/sauvegardes-supabase` :
  GitHub Actions exporte chaque nuit rôles, structure, données et comptes (`auth`), gardés 30 jours
  (Actions > Artifacts). Secret `SUPABASE_DB_URL` = chaîne « Session pooler » avec le mot de passe
  de la base (Database > Settings > Reset password si oublié ; ne coupe pas les apps).
- **Prudence maximale sur la base** : jamais de `drop`, `delete`, `truncate`, `alter ... type`,
  renommage ou suppression (colonne, policy, utilisateur, bucket) ni de réglage qui peut couper une
  app sans avoir montré le script et reçu un OK explicite. Par défaut : changements additifs
  (`create`, `add column if not exists`) et requêtes de vérification en lecture seule avant/après.
  Avant un changement risqué : vérifier que la sauvegarde de la nuit est passée.

### Spaced Repetition (`utils/fsrs.ts`)

FSRS (Free Spaced Repetition Scheduler), FSRS-4.5 default weights. Requested retention is 95 % (not the FSRS default 90 %, which felt too spaced: 2, 7, 21, 58 days for a card always known; now 1, 2, 4, 8, 15, 27…). Responses `hard` / `medium` / `easy` map to FSRS grades Again(1)/Good(3)/Easy(4); the app now only sends `hard` and `medium` (see "Answering" above). Models memory via `stability` (days until recall probability decays to 90%) and `difficulty` (1–10). `hard` doesn't apply the computed long-term interval — it sets `next_review` ~5 minutes later, same as the old system. It only counts a lapse when the card was already known (`interval` ≥ 1 day), as in FSRS/Anki: failing a card while learning it, or again in the same session, adds none. Includes ±5% fuzz factor to prevent review clustering.

Key card fields: `stability`, `difficulty` (both nullable — new/unreviewed cards), `interval` (days), `lapses`, `next_review`. `repetitions` is a UI-only "win streak" counter (increments on success, resets on `hard`), not consumed by the scheduling algorithm itself.

Migrated from a prior SM-2 implementation (`utils/spacedRepetition.ts`, deleted); existing cards were **not** migrated/approximated — they start fresh under FSRS (`stability`/`difficulty` null) at their next review.

### Stats (`lib/statsTracker.ts`)

Tracks per-user: streaks (answer streak: any non-`hard` answer increments it), `study_days` (JSONB array of local-day ISO dates for heatmap), hard/medium/easy review counts (profile shows "À revoir" = hard, "Je savais" = medium + easy), total study time (seconds), `cards_mastered` (stability ≥ 21 days and difficulty ≤ 6), `cards_difficult` (≥3 lapses). All written to `user_stats` table.

### Engagement (`utils/engagement.ts`, `utils/achievements.ts`)

No XP and no leaderboards, on purpose. Stored in `user_stats` columns added by
`supabase/migrations/20261208120000_engagement.sql`: `daily_goal`, `daily_counts`
(cards per local day, 120 days kept), `streak_freezes`, `frozen_days`, `achievements`
(id -> unlock ISO date). `trackReview` writes core stats first, then these columns in a
separate update, so a DB without the migration still works (engagement just stays empty).

- **Scope**: the home pill picks "all collections" or one deck (AsyncStorage
  `reviewScopeDeckId:<userId>`); the home tinycard, counts and review queue follow it.
- **Daily goal ring** (`components/DailyGoalRing.tsx`) in the home top bar, which opens `/achievements`.
  Goal = presets 10/20/30/50, a custom number (1-500), or `GOAL_ALL_DUE` (`daily_goal = 0`,
  "Finir mes cartes": reached when no card counted by the goal is still due across all collections: seen due
  cards plus new cards within the quota below).
  Always go through `goalTarget()` / `isGoalReached()`, never `todayCount >= dailyGoal`.
  `Engagement.dueRemaining` is only known on the home screen (it reads the cards) and is
  decremented in-session when a known card leaves today. Days the "all due" goal was met are
  stored in `goal_days` (migration `20261210120000_goal_days.sql`, written in its own update).
- **New cards in the goal** (`new_cards_per_day`, default 20, 0 = no limit; `daily_new_counts`,
  migration `20261210150000_new_cards_per_day.sql`): NOT a review limit, every due card stays
  reviewable. It only caps how many never-reviewed cards (`isNewCard`) the "Finir mes cartes"
  goal requires: `dueRemaining = selectDueCards(...).length` (seen due cards + new ones within
  the day's quota). New cards beyond the quota are bonus and don't decrement `dueRemaining`.
  Setting shown in the profile only when the goal is `GOAL_ALL_DUE`.
- **Profile forecast** (`components/ReviewForecastChart.tsx`, `weekForecast`): already-seen
  cards due each of the next 7 days (overdue counted today, new cards excluded).
- **Search / sort / tags** (`utils/cardFilter.ts`): deck screen has a search box, a sort menu
  (a floating bubble under the sort button, rendered at `mainContent` level with a transparent
  backdrop: nothing below moves; on Android a child outside its parent's bounds gets no touches)
  and category chips; the collections screen searches every card (accent-insensitive) and
  opens the deck with `?q=` prefilled. "S'entraîner" on a filtered deck practices only the
  shown cards.
- **Bonus new cards** (`lib/goalBonus.ts`): new cards reviewed beyond the day's quota are kept
  in a per-day id set (AsyncStorage) and excluded from `selectDueCards`, so failing one never
  makes the goal grow back, even after a reload.
- **Both directions** (`utils/direction.ts`, `decks.both_directions`, migration
  `20261211100000_deck_both_directions.sql`): per-collection toggle on the deck screen. Like Anki,
  each direction has its own FSRS schedule, but the card stays ONE row (one card in the collection):
  the reverse side's schedule lives in `cards.rev_*` columns (migration
  `20261216120000_card_reverse_schedule.sql`, all null = reverse side still new). `fetchAllCards`
  (home) expands each eligible card into two review items (`expandDirections`; the reverse one is
  `reverseItem`: id suffixed `:rev`, `reversed: true`, FSRS fields read from `rev_*`), so due/new
  cards, the goal, bonus ids and the widget count each direction; `persistReview` writes through
  `reviewStorage` (real card id, `rev_*` keys). Same expansion in the profile forecast and the
  notification count. The card window shows each direction's stats ("Recto → Verso / Verso → Recto").
  Turning a deck to "deux sens" adds its reverse sides as new cards (capped by the new-cards quota
  of the goal). Without the `rev_*` columns (`hasReverseColumns`, guest mode always has them) the old
  behavior stays: random direction, shared schedule. Practice ("S'entraîner") still picks a random
  direction (no writes). Fiches never reverse. Always render with `questionText` / `answerText`.
- **Streak freeze**: one is earned every 7 consecutive days (max 2); missed days are covered
  automatically on the next study day if enough freezes remain (`updateStreakOnStudy`).
- **In-session feedback**: `components/ReviewPop.tsx` for card level-ups ("↑ Maîtrisée") and combo
  milestones (`COMBO_MILESTONES` in `StreakFlame`, flame color changes); `components/CelebrationBanner.tsx`
  for goal reached, freezes, and badges unlocked (leaves after 2.8 s or at once on an upward swipe;
  holding it pauses the timer). A tap opens `/achievements?highlight=<ids>` with the badges announced
  in the last 10 minutes (`takeRecentBadgeIds`), animated by `BadgeHighlight` (bounce, pulsing ring,
  "Nouveau" chip); the queue is cleared so nothing keeps buzzing under that screen. The end modal shows the cards that progressed, the best combo, and the goal.
- **Badges**: `ACHIEVEMENTS` with pure `check(ctx)`; time-based secret ones require `isReview`
  so merely opening the app at night unlocks nothing.
- **Reminders** (`lib/streakReminder.ts`): dated 20h notifications ("série en danger"),
  rescheduled on each home load; replaced the former iOS daily 19h reminder.
- **Background task** (`lib/notifications.ts`, Android): `TaskManager.defineTask` must run at JS
  startup, so `index.js` imports the module (otherwise a headless wake finds no task and
  nothing happens until the app is opened). Registered on every start (`ensureBackgroundRefresh`,
  every 30 min at best, re-registered once via `backgroundTaskVersion`), even with reminders off: it redraws
  the widgets (`refreshWidgets`), then, if reminders are on, notifies due cards at most every
  6 h and only 9h–22h. Disabling reminders no longer unregisters it.
- **Card window** (`components/CardDetailModal.tsx`, a tap on a card in a collection): recto and
  verso are edited in place: a transparent TextInput always sits on the formatted text, so a tap
  puts the caret right where it lands (on focus the formatted text is hidden and the raw text shows;
  a fiche's title stays the same size as its other lines so both layouts match). B / I and OK in the
  label row; leaving the field, tapping the other box or closing saves it, an empty side is refused;
  `spellCheck` only while editing (the hidden input's squiggles showed through), trash top left opens the usual
  `ConfirmModal` (rendered inside the card window's Modal so it stacks on top), "Image, catégories, type de carte" closes it and opens
  `EditCardModal`, stats below. It replaced the deck screen's edit mode (magic-wand button).
- **Collections list**: a segmented mastery bar (one green, three shades) and "X % maîtrisé" per deck (`masteryBreakdown`).
- **Profile history** (`components/ActivityHistoryChart.tsx`, `weeklyActivity`): answers per week
  (Monday-based) over the last 12 weeks, from `daily_counts` (`Engagement.dailyCounts`).
- **Add buttons**: floating `+` bottom right everywhere: blue = add a card (home, deck screen),
  green = add a collection (collections screen). The home quick add (`AddCardModal` without
  `deckId`) orders its deck chips by last card added (`utils/deckOrder.ts`, a deck without cards
  counts at its creation date, so a deck just created there comes first) and preselects the first.

Horizontal chip rows (deck categories, quick-add collections, read-aloud languages) use
`components/ChipScroller.tsx`: a horizontal ScrollView that, on web, also scrolls with a mouse drag
and the vertical wheel (a drag doesn't press the chip under the pointer).

### Duplicate warning (`utils/duplicates.ts`)

The add-card modal loads the target deck's questions and warns (without blocking) when
the typed question, or a fiche's title, already exists: compared after `stripRichText`,
lowercased, accents/extra spaces/trailing punctuation removed (`questionKey`).

### Read aloud (`utils/speech.ts`, `components/SpeakButton.tsx`)

Per-collection option, off by default (`decks.speech_front_lang` / `speech_back_lang`, BCP 47
codes, migration `20261212120000_deck_speech_languages.sql`), set in the new-collection modal and
the collections screen's edit modal (`components/SpeechLanguageField.tsx`). The language isn't
guessed (short words are ambiguous, and front/back are often different languages). When set, a
speaker pinned in the top-right corner of the card (question, or a fiche's revealed lines) and of
the answer part (absolute, so long texts don't move it) reads the text with the phone's own TTS
voice via expo-speech, in review and practice. On Android, `lib/speechVoices.ts` checks the
installed voices; the language picker warns when a chosen language has none and opens the TTS
engine's "install voice data" screen (`Linking.sendIntent`). `speechLangFor` swaps the
languages for a reversed card. The decks writes only send these columns when read-aloud is or was
on, so a DB without the migration keeps working. expo-speech is native: it shipped with app
version / runtime 1.3.0.

### Card formatting and images

- **Bold / italic** (`utils/richText.ts`): `**gras**`, `*italique*`, `***both***`, stored as-is in
  `front`/`back` (no DB change). A star touching a letter or digit outside (`2*3*4`) stays text.
  Render card text with `<RichText text=… />` (nested `Text`, inherits size and swipe tint);
  the add/edit modals have B / I buttons next to each field label (`components/FormatButtons.tsx`,
  `useFormatting` keeps the selection; the modals' ScrollViews need
  `keyboardShouldPersistTaps="handled"` so the buttons work with the keyboard open).
- **One image per card** (`cards.image_url`, public bucket `card-images`, path `{userId}/…`,
  migration `20261211120000_card_images.sql`): picked in the add/edit modals
  (`components/CardImageField.tsx`), uploaded on save (`lib/cardImages.ts`), removed from storage
  when replaced, removed, or its card/collection is deleted. Shown with the question
  (`components/CardImage.tsx`), with the answer when the card is reversed. `CardImage` sizes the
  box to the image's own ratio (`Image.getSize`, cached), capped by the container width and by
  22 % of the window height (13 % with `compact`, when the answer is also shown). Hidden in guest mode.
  No resizing (expo-image-manipulator is native, would need a build): picker quality 0.6.

### Offline review (`lib/offline.ts`, `lib/offlineCache.ts`, `utils/pendingReviews.ts`)

Every answer goes through a persisted outbox (AsyncStorage), even online, so answers are sent
in order; `flushOutbox` stops at the first network error and is retried on each home load,
each answer and app foreground. Card FSRS updates are idempotent; `trackReview` takes the
answer's original time (`at`) and returns `retry: true` on network failure. Home reads
cards from a cache when offline (`fetchAllCards`) and overlays unsent answers
(`applyPending`); `getUserStats` falls back to cached stats; today's unsent answers are
added to the goal counts (`pendingToday`). A line under the home welcome message shows how many
answers are waiting. At startup, a network failure with a stored session enters the app
(`readStoredSession`) instead of "Serveur injoignable". Offline, the collections screen reads
`offlineDecks` + the cards cache, and the deck screen rebuilds the deck from them
(`showCachedDeck`; each online deck load refreshes that deck's cards in the cache), with
" · hors ligne" next to the counts. Practice works fully offline (no writes); adding or editing
cards still needs the network, on purpose (no conflict handling).

### Android home-screen widget (`widget/`, `lib/widget.ts`, `utils/widgetState.ts`)

`react-native-android-widget` pinned to 0.17.2 (last version for Expo < 54; bump it with the SDK).
Native: shipped with app version / runtime 1.2.0, so OTA updates for 1.1.0 builds no longer
apply to it and vice versa. Entry point is `index.js` (`expo-router/entry`, then the widget headless task and the
background task). The home screen writes a snapshot (`updateWidget` + `widgetSnapshot()`: seen
cards' next_review, new-card count, goal settings, today's counts, streak data) to AsyncStorage and
redraws, on each home load AND whenever the app goes to the background from any screen
(`refreshWidgetSnapshot`, after making the undoable last answer final): otherwise a review left
mid-session or cards added elsewhere kept the widget stale until the next home load. Android
redraws every 30 min (`updatePeriodMillis` 1800000, its minimum; often delayed by battery savers,
hence also the background task above; app.json change, so it needs a new build) through `widget/taskHandler.tsx`, which recomputes from
the snapshot with `widgetState()` (cards become due as days pass, counts reset at midnight) —
no network in the widget. Tap opens the app. Four widgets to pick from (names in app.json, render
switch in `renderSynapseWidget`): `Synapse` (2×2 classic), `SynapseMini` (3×1 strip), `SynapseGoal`
(goal with a progress bar, needs the widget width), `SynapseQuestion` (4×2, a due card's question
from `snapshot.questions`, rotating hourly). Sign-out clears the snapshot. Android only: there is
no iOS build (an iOS widget would need a WidgetKit extension and an App Group).

### Avatar Upload (`lib/avatarUpload.ts`)

Platform-aware: uses base64+FileSystem on mobile, data-URI parsing on web. Deletes old avatars before uploading new ones.

## Styling Conventions

- **Dynamic styles** (theme-dependent) are created with `StyleSheet.create()` inside the component and named `dynamicStyles`.
- **Static styles** (fixed colors, layout) are declared at module level in a single `styles` object.
- **Critical iOS rule:** Never put styles with hardcoded colors inside `dynamicStyles`/`StyleSheet.create()` called inside a component — iOS caches StyleSheet IDs and can render stale colors. Hardcoded-color styles must be in the module-level `styles` object.
- **Bouton retour : toujours `components/BackButton.tsx`**, jamais refait à la main dans un écran.
  Il doit tomber pile au même endroit que le bouton Collections de l'accueil : 20 px du bord gauche,
  20 px sous la zone sûre (header `paddingHorizontal: 20` + 20 en haut, ex. `marginTop: 5` +
  `paddingVertical: 15`). Si le titre à côté est plus haut que 48 px (titre + sous-titre), la ligne
  du header passe en `alignItems: 'flex-start'`, sinon le centrage fait descendre le bouton (erreur
  déjà faite sur Accomplissements). Tout nouvel écran se compare aux autres avant d'être livré.
- Theme colors are accessed via `theme.*` from `useTheme()`. Stat accent colors (`#3B82F6` blue, `#F59E0B` yellow, `#10B981` green, `#EF4444` red) are always hardcoded and static.
