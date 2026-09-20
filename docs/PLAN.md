# Türkçe Günlük — Architecture Plan

*Revision 2. Changes from r1: ML Kit replaced by an on-device vision-language model; corrections move to a Turkish fine-tuned model with benchmark evidence; the entire core app now runs offline.*

A mobile journaling app for learning Turkish. Four subsystems:

1. **Journal** — write entries in Turkish. Offline.
2. **Scan** — photograph handwritten Turkish, recognize it with a local VLM. Offline.
3. **Corrections** — HelloTalk-style inline corrections from a Turkish fine-tuned model. Offline.
4. **Agents** — when wifi is available, discover and curate reading material; prepare tomorrow's journaling questions.

**Offline contract: everything you actually *do* works with the radio off.** Writing, scanning, recognition, corrections, and question scheduling all run on-device. Wifi buys you *new material from the outside world* — Substack discovery, article fetching, curation — and nothing else. Lose connectivity for a week and the app keeps working; you just stop getting new reading.

Status: **proposal for review. No code written yet.**

---

## 1. Stack

| Layer | Choice |
|---|---|
| App | React Native + Expo (dev build), expo-router |
| Language | TypeScript, strict |
| Database | SQLite (`expo-sqlite`) + Drizzle ORM |
| Inference runtime | **`llama.rn`** (llama.cpp for React Native) — hosts *both* local models |
| OCR | **Qwen2.5-VL-3B-Instruct** (GGUF + mmproj), on-device |
| Corrections | **Cere-Llama-3-8B-tr** (GGUF), on-device |
| Curation | OpenAI API, wifi only |
| Background | `expo-background-task` + `expo-notifications` |

Dropping ML Kit removes a whole native dependency: `llama.rn` now runs both models, so there is exactly one inference runtime to configure, build, and debug.

**Expo Go still won't work** — `llama.rn` is native code. You need a one-time EAS dev build (`eas build --profile development --platform android`) to get an APK on your phone; after that `npx expo start --dev-client` gives normal fast JS reloads. Setup requires the `llama.rn` config plugin plus `expo-build-properties`, with the New Architecture enabled. Android first, since you're on Windows.

---

## 2. Why a VLM instead of ML Kit

ML Kit Text Recognition has **no language model**. It maps pixels to characters with no idea what Turkish words exist. That's fatal here, because the hardest part of reading Turkish handwriting is exactly the part that needs linguistic context: a faint or missing dot turns *ı* into *i*, and `kadın`/`kadin` or `yaptım`/`yaptim` are indistinguishable from pixels alone. ML Kit also targets *printed* text; handwriting is out of its design envelope.

A VLM has Turkish priors. It can infer that a smudged character must be *ı* because the word is `yaptım` and Turkish vowel harmony permits nothing else. That is a categorically different capability, not an incremental improvement.

**Qwen2.5-VL-3B-Instruct** is the pick: the strongest OCR of the genuinely phone-sized VLMs, GGUF-quantized and confirmed working under llama.cpp's `mtmd` multimodal path, which `llama.rn` exposes.

One caveat worth knowing: the vision projector (`mmproj`) **cannot be quantized** — it ships F16 at ~1.25 GB, because quantizing it visibly degrades image understanding. So the VLM costs ~3.25 GB regardless of how aggressively you quantize the text half.

### A free bonus: stylus input

ML Kit's *Digital Ink Recognition* is a different API from the one I planned in r1 — it reads **pen strokes** rather than photos, runs fully offline, covers 300+ languages including Turkish, and is the engine behind Gboard's handwriting. It's dramatically more accurate than photo OCR because it sees the stroke order and timing, not just ink.

It doesn't replace photographing your notebook, but as a *second* input mode — write directly in the app with a finger or stylus — it's nearly free to add and near-perfect in accuracy. Worth a small screen in a later phase.

---

## 3. Why Cere-Llama-3-8B for corrections

You asked for a model fine-tuned on Turkish. There's a 2026 benchmark, **CETVEL** (EACL 2026), that evaluated 33 open-weight models on Turkish tasks including Grammatical Error Correction, scored by macro-F1 on GECTurk. Our exact task. The relevant rows:

| Model | GEC (macro-F1) |
|---|---|
| **Cere-Llama-3-8B** (Turkish fine-tune) | **46.0** |
| Llama-3.3-70B-Instruct | 44.1 |
| Llama-3.1-8B | 35.3 |
| Llama-3-8B (Cere's base model) | 34.1 |
| Aya-Expanse-32B | 4.5 |

Two things stand out. Cere-Llama-3-8B **beats a 70B model at a ninth the size**, and it beats its own base model by ~12 points. That gap is the Turkish fine-tuning doing precisely the work you wanted it to do. The paper singles it out as the one Turkish-centric model that genuinely outperforms — most Turkish fine-tunes in the benchmark, including the better-known Trendyol-LLM-7B, actually score *worse* than their base models.

It's available in GGUF (`featherless-ai-quants/CerebrumTech-cere-llama-3-8b-tr-GGUF`): Q4_K_M at 4.69 GB, Q3_K_M at 3.83 GB, IQ4_XS at 4.28 GB.

**The catch, and why it shapes the architecture:** the same paper shows Cere suffers catastrophic forgetting of English and scores poorly on knowledge-heavy tasks, summarization, and translation. It is a *specialist*, not a general assistant. So it gets exactly one job — corrections — and never runs the agents. That's not a workaround; it's the natural division of labour, and it's why the remote model earns its place for curation.

> A note on the proprietary numbers in that paper (GPT-4.1-mini 63.0, GPT-4o 27.0): they were measured on a 100-sample subset under a different protocol, so they are **not** directly comparable to the table above. I'm not claiming Cere beats GPT-4.1-mini.

---

## 4. Model budget — the real constraint

| Asset | Size |
|---|---|
| Qwen2.5-VL-3B Q4_K_M | ~2.0 GB |
| Qwen2.5-VL mmproj (F16, unquantizable) | ~1.25 GB |
| Cere-Llama-3-8B Q4_K_M | ~4.69 GB |
| **Total download / storage** | **~8 GB** |

This is the plan's biggest practical constraint, and it has two parts.

**Storage** is merely annoying — an 8 GB one-time download, fetched on first run into `FileSystem.documentDirectory` with resumable progress. Models are never bundled in the APK.

**RAM is the actual limit.** An 8B model at Q4 needs roughly 5–6 GB resident. The two models therefore **cannot be loaded simultaneously** on any phone — they load and unload sequentially (`releaseMultimodal()`, then release the context, then init the other). Scanning and correcting are naturally separated in time, so this is fine, but model load runs ~10–30 s from flash. Corrections are queued and backgrounded with a notification on completion rather than blocking you.

So the plan scales to your hardware:

| Tier | Phone RAM | OCR | Corrections |
|---|---|---|---|
| A | 12 GB+ | Qwen2.5-VL-3B Q4_K_M | Cere-Llama-3-8B **Q4_K_M** |
| B | 8 GB | Qwen2.5-VL-3B Q4_K_M | Cere-Llama-3-8B **Q3_K_M / IQ4_XS** |
| C | 6 GB | SmolVLM2-2B | `yeniguno/mbart50-turkish-grammar-corrector` (~610M, ONNX) |

Tier C is a real fallback but a degraded one: that mBART model is fine-tuned on GECTurk and genuinely good at *producing* corrected Turkish, but it's a seq2seq model that emits corrected text only — **no explanations**, which costs you the pedagogical half of the feature.

**I need to know your phone model and RAM to pick a tier.** This is the one unknown that could force a real redesign.

---

## 5. Module layout

```
app/                      expo-router screens only, no business logic
  (tabs)/
    index.tsx             today — prompt of the day + write
    entries.tsx           journal history
    read.tsx              curated articles & excerpts
    settings.tsx          model manager, API key, interests
  entry/[id].tsx          entry + its corrections
  scan.tsx                camera → VLM → confirm

src/
  db/
    schema.ts             Drizzle schema (§6)
    migrations/
    repo/
  models/
    manager.ts            download, verify, resumable progress, disk accounting
    runtime.ts            llama.rn context lifecycle; enforces one-model-at-a-time
  ocr/
    types.ts              OcrProvider interface
    vlm.ts                Qwen2.5-VL via llama.rn multimodal
  llm/
    types.ts              LlmProvider interface
    local.ts              Cere-Llama-3-8B via llama.rn
    openai.ts             remote, wifi only
  correct/
    pipeline.ts           text → Correction
    taxonomy.ts           Turkish error categories (§7)
    schema.ts             GBNF / JSON schema for constrained output
    diff.ts               align original vs corrected into spans
  agents/
    runtime.ts            run loop, logging, retries, budget
    scheduler.ts          background registration, wifi gating
    sources.ts | fetch.ts | curate.ts | excerpt.ts | prompts.ts
  ui/
```

`src/models/runtime.ts` is the load-bearing piece: a single owner of the `llama.rn` context that serializes model loads, so no two callers can try to hold the VLM and the 8B model at once.

Screens never touch a provider or the network directly — they call a repository or an agent.

### Provider interfaces

```ts
export interface OcrProvider {
  id: 'vlm-qwen' | 'mlkit-ink' | 'remote-vision';
  recognize(imageUri: string): Promise<OcrResult>;
}

export interface LlmProvider {
  id: 'local-cere' | 'local-mbart' | 'openai';
  requiresNetwork: boolean;
  complete(req: LlmRequest): Promise<LlmResponse>;
  completeJson<T>(req: LlmRequest, schema: JsonSchema): Promise<T>;
}
```

`completeJson` is not aspirational: `llama.rn` supports **GBNF grammar and JSON-schema constrained sampling**, so the local model can be *forced* to emit output matching the `correction_item` shape. Structured output from a local 8B stops being a parsing gamble.

---

## 6. Data model

SQLite, offline-first. Everything an agent or model writes carries provenance, so you can always tell your words from a machine's.

```
entry
  id, created_at, updated_at
  body_tr, body_native
  source             'typed' | 'scanned' | 'ink'
  prompt_id          → prompt.id, nullable
  word_count, status

entry_image
  id, entry_id, local_uri, page_index, captured_at

ocr_result                        -- kept separate from entry.body_tr so raw
  id, entry_image_id              -- machine output survives your hand-edits
  provider, model, raw_text
  mean_confidence, blocks_json, created_at

correction
  id, entry_id, provider, model
  corrected_text, overall_note, created_at

correction_item                   -- one per fix; what the UI renders inline
  id, correction_id
  start, end                      -- char span in entry.body_tr
  original, replacement
  category                        -- → §7
  severity                        -- 'error' | 'awkward' | 'style'
  explanation
  accepted                        -- null = undecided; three-state on purpose

vocab_item
  id, lemma, surface_form, gloss
  first_seen_entry_id, source
  times_seen, times_wrong, next_review_at

interest            id, label, weight, active
source              id, title, feed_url, site_url, added_by,
                    quality_score, active, last_fetched_at
article             id, source_id, url (unique), title, author,
                    published_at, fetched_at, raw_text, lang,
                    relevance_score, curator_note, read_state
excerpt             id, article_id, text, difficulty, gloss_json

prompt
  id, text_tr, text_native, scheduled_for
  rationale, origin ('agent-local' | 'agent-remote' | 'user')
  used_entry_id

agent_run           id, agent, started_at, ended_at, status,
                    items_in, items_out, tokens_used, cost_cents, error_text
model_asset         id, name, role, quant, bytes, sha256,
                    local_uri, state, downloaded_at

setting             key, value        -- API keys live in expo-secure-store
```

Three deliberate choices:

- **`ocr_result` is separate from `entry.body_tr`.** You will hand-fix transcriptions. Keeping the raw output lets us measure the VLM's real error rate on *your* handwriting over time, which is how we'll know whether to stay on Qwen or add a remote vision fallback.
- **`correction_item.accepted` is three-state.** A rejected correction is signal — the model was wrong or pedantic, and that should feed back into prompting.
- **`prompt.origin` distinguishes `agent-local` from `agent-remote`**, because question scheduling must work offline (§8) and we want to see whether wifi-enriched prompts are actually better.

---

## 7. Turkish correction taxonomy

Generic "grammar error" labels are useless for an agglutinative language. `correction_item.category`:

| Category | Mistake it catches |
|---|---|
| `vowel_harmony` | *kitaplar**ler*** → kitap**lar** |
| `consonant_mutation` | ünsüz yumuşaması: *kitab**ı*** vs *kitap**ı*** |
| `case_suffix` | wrong or missing -i / -e / -de / -den |
| `possessive` | missing -im / -in agreement |
| `tense_aspect` | -di vs -miş (evidentiality), -yor vs -ir |
| `word_order` | verb not final, misplaced adverbial |
| `postposition` | wrong case governed by ile / için / göre |
| `agglutination_order` | suffixes in the wrong sequence |
| `vocab_choice` | correct but not idiomatic |
| `naturalness` | grammatical but stilted |
| `spelling` | including dropped ı/ş/ğ/ç/ö/ü |

This does real work beyond display: `PromptScheduler` aggregates these categories to decide what tomorrow's questions should exercise.

**Free offline eval:** GECTurk ships 130,000 parallel error/correct sentence pairs from 20+ expert-curated rules, plus a hand-annotated test set. We can measure our whole correction pipeline — not just the model — against it before trusting it, and re-measure whenever we change quantization or prompts.

---

## 8. Agents, and what runs offline

| Agent | Needs wifi? | Model | Does |
|---|---|---|---|
| `SourceDiscovery` | **yes**, weekly | OpenAI | Finds Substack publications matching your interests |
| `FeedFetch` | **yes** | none | Pulls RSS from active sources; cheap, no LLM |
| `Curator` | **yes** | OpenAI | Scores articles by interest and reading level |
| `Excerpt` | **yes** | OpenAI | Extracts a passage, glosses hard vocabulary |
| `PromptScheduler` | **no** | **local Cere** | Writes tomorrow's 3 questions |

`PromptScheduler` running locally is what makes the offline contract real. It needs only your recent entries and your `correction_item` history — both already on the device — so tomorrow's questions get written whether or not you've had a connection in a month. When wifi *has* brought in new articles, it folds them in and marks the prompt `agent-remote`; otherwise it draws purely on your own writing and mistakes and marks it `agent-local`. Graceful degradation, not a failure state.

Constraints on the wifi-dependent agents:

- **Wifi-gated, not merely online-gated** — checked via `expo-network` connection type, so they never touch cellular data.
- **Idempotent and resumable** on `article.url` uniqueness; a failed run costs nothing.
- **Hard budget ceiling** in cents per month, enforced by summing `agent_run.cost_cents`. Agents stop rather than surprise you.
- **RSS, not scraping.** Substack publishes full-text feeds — within terms of service, no HTML parsing.

---

## 9. Risks

**Turkish *handwriting* is still unproven.** Qwen2.5-VL is strong at OCR generally, but "3B VLM reading cursive Turkish with diacritics" is not a benchmarked configuration, and I won't pretend otherwise. The VLM's language priors make it *structurally* better suited than ML Kit, but that's an argument, not a measurement. Mitigations: the `OcrProvider` interface keeps a remote-vision fallback one file away, the confirm screen is permanent, and `ocr_result.raw_text` vs. final `body_tr` gives a measured error rate.

**OCR errors masquerading as your grammar mistakes.** This is subtle and important. If the VLM misreads a word and the corrector then "fixes" it, you get taught a lesson about a mistake you never made — actively harmful in a learning app. The confirm-and-edit screen between recognition and correction is therefore **load-bearing, not convenience**: corrections only ever run on text you've confirmed. Scanned entries additionally carry their provenance so a correction can be traced back to a possible misread.

**RAM.** Tier A assumes a 12 GB phone. Below that we quantize harder or drop to Tier C and lose explanations. Unknown until you tell me the device.

**Cold-start friction.** An 8 GB download before the app is useful is a rough first run. Mitigation: journaling works immediately with no models at all; the VLM downloads first (scanning unlocks at ~3.25 GB), the corrector second. The app is useful at each stage.

**Background execution on Android** is throttled hard by OEM battery optimizers. The nightly run is best-effort, with a manual "run now" button.

**Key on device.** The OpenAI key sits in `expo-secure-store` — fine for personal use, but it rules out app-store distribution without a backend.

---

## 10. Roadmap

**Phase 0 — spike (½ day).** Run five photos of your handwriting through Qwen2.5-VL, on desktop first via `llama-mtmd-cli` so we get an answer in minutes rather than after a mobile build. Decides everything downstream.

**Phase 1 — journal (2–3 days).** Expo + dev build, SQLite/Drizzle, write/edit/list/search. No models needed; fully usable alone.

**Phase 2 — model runtime (2 days).** `llama.rn` wired up, model manager with resumable downloads, the one-model-at-a-time context owner, settings UI.

**Phase 3 — scan (2 days).** Camera, VLM recognition, confirm-and-edit.

**Phase 4 — corrections (3 days).** Cere-Llama-3-8B, JSON-schema-constrained pipeline, inline diff UI with accept/reject, GECTurk eval harness.

**Phase 5 — agents (4–5 days).** Runtime, five agents, background scheduling, reading tab, morning notification.

**Phase 6 — the loop.** Spaced-repetition vocabulary, progress by error category, optional stylus input via ML Kit Digital Ink.

Each phase leaves a working app.

---

## 11. What I need from you

1. **Your phone — model and RAM.** Determines the tier in §4 and is the only unknown that could force a redesign.
2. **Phase 0 spike first?** Strongly recommend it. It's an afternoon on your desktop and it de-risks the feature most likely to disappoint.
3. **Your interests**, roughly — seeds `interest` and makes the agents useful on day one.
4. **Your Turkish level** (A2? B1?) — sets correction strictness and excerpt difficulty.
