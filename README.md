# günlük

**Learn Turkish through daily word lessons, writing practice, and real articles—without making an internet connection a requirement for every study session.**

günlük is a **local-first, offline-focused** Turkish learning app built with React Native and Expo. Journal entries, downloaded reading material, vocabulary lessons, exercise answers, and completed corrections live in SQLite on the phone. Use connectivity to prepare fresh material, then keep learning from what is already stored.

## Local first, not cloud dependent

The phone is the home of your learning data, not just a temporary view of a remote account. Writing and reviewing saved material do not require a round trip to an AI service.

| Activity | What works offline |
| --- | --- |
| Journal | Create, edit, and revisit locally saved entries. |
| New-word lessons | Open stocked lessons, read explanations and examples, and draft exercise answers. |
| Lesson corrections | Review completed feedback; submitted answers are saved before correction is attempted. |
| Reader | Read downloaded article text and excerpts, revisit bookmarks, and keep reading progress. |
| Word translation | Use stored contextual meanings, cached sentence translations, and the bundled offline dictionary where a match is available. |

**Offline-focused does not mean every AI operation works offline.** Fetching new articles needs connectivity. Fresh lessons and corrections depend on the configured backend or a ready on-device model; requesting new lessons is currently gated to Wi-Fi/unmetered connectivity. An uncached translation may be unavailable. Saved content and answers remain on the phone even when those services cannot be reached.

## New-word lessons: learn, then use the word

The **Bugün (Today)** tab brings a vocabulary tutor into the daily routine. Each lesson combines:

- A Turkish word or expression, its English meaning, and pronunciation when available.
- A bilingual explanation of usage and nuance.
- A Turkish example with an English translation.
- A **Sıra sende (Your turn)** exercise asking you to express a sentence in Turkish.

A bundled lesson bank stocks the phone for offline practice. In **Ayarlar → Kelime dersleri (Settings → Word lessons)**, **Yeni ders hazırla (Prepare a new lesson)** requests fresh vocabulary on Wi-Fi and adds it to the local list. The **Kelime (Vocabulary)** tab collects practiced words for review.

<p align="center">
  <img src="docs/screenshots/word-lesson.jpg" alt="Bugün tab showing a lesson for görmezden gelmek, bilingual examples, and a Turkish writing exercise" width="260">
</p>

### Lesson corrections beside the exercise

Write your answer and tap **Gönder (Submit)** without leaving the lesson. The answer is saved locally first; the adjacent correction area then provides:

- A **correct / partial / not yet** assessment.
- A corrected sentence and explanations of mistakes.
- Feedback on naturalness and use of the target word.
- An alternative phrasing when available.

Drafts, submissions, and completed feedback persist on the device. If correction cannot be obtained, the saved answer stays available for retry. Wi-Fi reconnection triggers another attempt at queued vocabulary corrections. AI feedback is guidance for practice, not a guarantee of correctness.

## Reader: real Turkish, kept on your phone

The **Okuma (Reading)** tab collects Turkish articles and organizes them by topic, source, and difficulty. Add an interesting topic or share an article link through **Bunu da oku (Read this too)** to guide discovery.

- Browse the feed and filter **Kaydedilenler (Saved)** to revisit bookmarks.
- Read stored passages inside the app instead of reopening the website each time.
- Mark an article **Okudum (Read)** and keep bookmarks separate from reading status.
- Keep saved articles through feed refreshes and source removal.

### Tap a word, stay in the article

Tap a Turkish word to see an English meaning beside the passage. Long-press to inspect a sentence translation when available. Difficult-word chips make useful vocabulary easy to revisit.

The reader checks stored translations and the offline dictionary first. Wi-Fi preparation can cache contextual word meanings and sentence translations for selected passages, so those results remain available later without connectivity. Coverage is not universal: a word or sentence without a stored result or dictionary match may have no offline translation.

<table>
  <tr>
    <th>Reading feed</th>
    <th>Topics and article previews</th>
    <th>In-reader word translation</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/reading-feed.jpg" alt="Okuma feed with source names, difficulty badges, topic filters, and highlighted article cards" width="230"></td>
    <td><img src="docs/screenshots/reading-topics.jpg" alt="Okuma feed showing Turkish entertainment articles and the topic or link input" width="230"></td>
    <td><img src="docs/screenshots/reader-translation.jpg" alt="Article passage with boyuta selected, its English meaning dimension, and difficult-word chips" width="230"></td>
  </tr>
</table>

## Wi-Fi notifications: collect now, read later

When the app detects Wi-Fi, it shows **Wi-Fi bağlı (Wi-Fi connected)** with **Yeni yazılar bu bağlantıda alınır (New articles can be fetched on this connection)**. The status bar also turns mint green as a connection cue.

1. **Connect to Wi-Fi.** Tap the connection notice to open Okuma.
2. **Get fresh reading material.** The scheduled **Yeni yazılar (New articles)** reminder says **Okuyacak yeni şeyler aramak için dokun (Tap to look for new things to read)**. Tapping it opens the reader and starts a fetch; **Şimdi ara (Search now)** is also available in settings.
3. **Let the feed prepare itself.** With fetching enabled, first-launch/daily catch-up and scheduled background work can fetch on an eligible connection. Background timing depends on the operating system; the Wi-Fi notice alone is not a promise of an immediate download.
4. **Read later, offline.** Newly fetched readable articles are saved locally. A **Yeni yazılar hazır (New articles are ready)** notification reports how many new readable entries were added and opens Okuma when tapped.

Allow notification permission to receive these notices. The workflow is designed around Wi-Fi preparation, but it is not a universal mobile-data block: the notification-triggered fetch does not independently enforce Wi-Fi-only downloading.

<p align="center">
  <img src="docs/screenshots/wifi-notifications.jpg" alt="Android notifications showing Wi-Fi bağlı and Yeni yazılar with the prompt to fetch new reading material" width="360">
</p>

## Model-agnostic AI, local learning data

The core AI layer supports configurable cloud providers, model selection, and a LAN endpoint rather than tying lessons and corrections to one model vendor. A native on-device inference path is also available with **Kumru-2B** after its model has been installed and successfully loaded.

Choose the provider, endpoint, and model in **Ayarlar (Settings)**. API keys are kept in the platform's secure storage. Text sent for a cloud or LAN correction is processed by that configured service; local-first storage does not mean remote AI requests never leave the phone.

Some integrations remain provider-specific: the current Wi-Fi reading pretranslation path requires configured **OpenRouter** credentials and a model. On-device inference requires a native build and sufficient device resources; it is not available in the web build.

## More ways to practice

- **Günlük (Journal):** write Turkish entries and revisit saved corrections.
- **Oyun (Game):** a timed English ↔ Turkish word game with direction-specific high scores, an on-screen keyboard, and the correct answer revealed at game over. The stored word pool supports offline play.
- **Deathmode:** a separate challenge mode using a prepared local question pool.

<table>
  <tr>
    <th>Choose a direction</th>
    <th>Guess the word</th>
    <th>Review the answer</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/game-home.jpg" alt="Guess the Word start screen with English to Turkish direction, high score, and local word-pool count" width="230"></td>
    <td><img src="docs/screenshots/game-play.jpg" alt="Timed word game displaying farm, answer slots, and a Turkish keyboard" width="230"></td>
    <td><img src="docs/screenshots/game-over.jpg" alt="Game-over screen showing wheel, the correct Turkish answer tekerlek, score, and retry controls" width="230"></td>
  </tr>
</table>

The screenshots above are from the Android app. The notification image is cropped to the app's two notices; unrelated phone notifications are omitted.

## Run locally

Install Node.js and the Android SDK/JDK toolchain, then install dependencies and build the Android app:

```sh
npm install
npm run android
```

For subsequent development sessions, `npm start` starts Metro for the installed development build. On macOS with Xcode, `npm run ios` builds the iOS app. `npm run web` opens the web target, but native AI and background behavior differ from the phone app. Native inference requires a custom native build, not Expo Go.

After launching, configure AI providers in Settings if you want fresh AI-generated lessons or corrections, allow notifications, and prepare reading material while connected to Wi-Fi. Bundled lessons and locally saved material can be used without an AI key.

### Stack

React Native · Expo SDK 57 · TypeScript · Expo Router · Expo SQLite · Drizzle ORM · Expo Notifications / Background Task · llama.rn

## Update receipts

| Date | Update |
| --- | --- |
| 2026-10-24 | Added a word game and Deathmode. The home tab is the game, Bugün has its own tab, and the status bar turns green on Wi-Fi. New-article notices now count only the pieces Okuma can actually show. |
| 2026-10-20 | Stocked the feed, daily questions, and word lessons for offline use, and pretranslated the skimmed paragraph on Wi-Fi. |
| 2026-10-10 | Looked up reading words offline and translated each full sentence word for word. |
| 2026-10-10 | Prepared ten daily questions and let feed updates finish after leaving the app. |
| 2026-10-10 | Showed practiced words in Kelime and corrected a saved sentence when Wi-Fi returns. |
| 2026-10-10 | Used the five latest shared links to fetch similar Turkish reading. |
| 2026-10-10 | Added daily vocab lessons and tidied the reading and scour agents. |
| 2026-10-10 | Added the reading feed, Gemini deep correction, and on-device feed updates. |
| 2026-09-20 | Fixed a type error in the model check script. |
| 2026-09-20 | Tightened the correction prompt: quote the learner’s text, one mistake per item. |
| 2026-09-20 | Corrections gained an LLM provider, a Turkish mistake taxonomy, span alignment, and an inline review screen. |
| 2026-09-20 | Phase 1: offline Turkish journal (Expo and SQLite). |
| 2026-09-19 | Initial commit. |
