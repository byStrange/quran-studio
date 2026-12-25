# Engineering decisions

Choices made while building Quran Studio, and why. Anything the brief left open
is recorded here rather than left implicit in the code.

---

## Data sourcing

**Used the quran.com v4 API directly instead of registering for Quran
Foundation credentials.**
The brief recommends `api-docs.quran.foundation`, which requires an OAuth
client-credentials registration. The same corpus is served by
`api.quran.com/api/v4` with no credentials, and one request per surah returns
everything needed at once: Uthmani text, the Saheeh International translation
(resource id 20), the word-by-word breakdown with transliteration and English
glosses, and `ruku_number` / `juz_number` per ayah. That removed a manual
signup step from setup without changing the data. If the public endpoint is
ever closed off, `scripts/seed/sources.ts` is the only file that needs to
change.

**Ruku numbering is global (1–558), not per-surah.**
That is what the source returns, and it matches the ~558 figure in the brief.
`quran_rukus` also stores `ruku_in_surah` so the UI can say "ruku 3 of Al-Baqarah"
while routing on the global number. Rukus never span surahs — the seed asserts
this and would fail the import if it were ever violated.

**Ibn Kathir comes from `spa5k/tafsir_api` via jsDelivr.**
It publishes the English Ibn Kathir corpus as one JSON file per surah — 114
requests rather than 6,236. Verified all 114 surahs are covered.

**Tafsir is a multi-edition table, because a second edition arrived.**
`tafsir_ibn_kathir` baked the edition into the table name, which was honest
while there was one of them. It is now `tafsir` with an `edition` column
pointing at a `tafsir_editions` row, so a third edition is a seed change and
nothing else. The rename kept the 1,902 imported rows in place.

Editions are a table rather than a constant in the app because the reader
builds its picker from them: an edition can only be offered if its content is
actually present. Two import checks enforce the pairing — every edition covers
every surah, and no edition is registered with nothing behind it — so the
picker cannot advertise an edition that answers with a blank panel.

**The Uzbek tafsir is Al-Mukhtasar, not a translation of Ibn Kathir.**
The app is meant to be usable by Uzbek readers, and the obvious move — running
Ibn Kathir through a model — was the wrong one. It would have produced an
unreviewed translation of an *abridgement*, two lossy hops from the Arabic,
published under Ibn Kathir's name, with the errors concentrated exactly where
they matter most: aqidah, hadith gradings, anything ruling-shaped.

`spa5k/tafsir_api` already carries `uzbek-mokhtasar`, the official Uzbek
edition of Al-Mukhtasar fī Tafsīr al-Qurʾān al-Karīm from the Tafsir Center
for Quranic Studies — a human translation of a committee-authored work. It
covers all 6,236 ayahs, one per ayah, against Ibn Kathir's 1,902 collapsed
ranges. It is much terser than Ibn Kathir, so an Uzbek reader gets a thinner
commentary than an English one; that is a real cost, and still the better
trade than shipping a machine translation with a scholar's name on it.

Its content is Cyrillic, so its title and language label are stored in Cyrillic
too, and the panel sets `lang` from the edition. A Latin-script Uzbek audience
would need a transliteration pass, which is mechanical but not yet done.

**Tafsir As-Sa'di was asked for and deliberately not added.** No English
translation of it exists in any open corpus — quran.com, qul.tarteel.ai and
`spa5k/tafsir_api` all carry As-Sa'di in Arabic, Russian, Urdu, Turkish,
Persian, Indonesian and Albanian, but never English, and the IIPH English
edition is print-only. Shipping the Arabic original, or an English tafsir by
someone else relabelled as As-Sa'di, would both have been worse than shipping
Ibn Kathir alone. The multi-source table that note called for now exists, so
if an English edition is ever released openly, adding it is a row in
`TAFSIR_EDITIONS` and a re-run of `pnpm seed:tafsir`.

The requested Saheeh International translation needed no work — the seed has
always imported quran.com resource id 20, which is that translation.

**Tafsir entries are collapsed into ayah ranges at import time.**
Ibn Kathir often comments on a run of ayahs at once, and the source repeats the
identical text against every ayah in that run. The seed detects consecutive
identical entries and stores one row spanning `ayah_start..ayah_end` (1,902 rows
instead of ~6,000). The reader looks up the row whose range contains the
selected ayah and labels the range it covers.

The rule is per-edition and not special-cased: Al-Mukhtasar comments ayah by
ayah, so the same pass finds almost nothing to merge and leaves 6,212 rows for
6,236 ayahs. Identical neighbours merge; an edition that has none keeps them
all.

**Tajweed rules are stored as ranges over the existing text, not as a second
copy of it.**
quran.com serves a tajweed-annotated mushaf, but it is a different
digitisation from the `text_uthmani` already in `quran_verses.arabic_text`:
it writes the dagger alif as U+0672, marks silent letters with a plain sukun
rather than U+06DF, and spaces waqf signs differently. 4,210 of the 6,236
verses disagree somewhere.

Storing that text in a second column would have been the easy import, and the
wrong one — the Arabic would visibly reflow the moment a reader toggled
colouring on, and there would be two disagreeing strings for the word-by-word
breakdown, copy-paste and any future search to choose between. So the seed
diffs the two editions per verse (Myers, since they differ in only a few dozen
places) and re-expresses each rule as a character range over the canonical
text. `quran_verses.tajweed` holds `[{r, s, e}]`, ordered and non-overlapping,
and colouring is a pure overlay: 59,923 spans that change colour and nothing
else.

Two smaller rules inside that mapping. A diacritic the diff could not pair up
inherits the rule of the letter beneath it, because a mark left uncoloured
above a coloured letter reads as a mistake. And a rule interrupted only by
whitespace the two editions space differently is one rule, not two — but
nothing wider is bridged, since two `ham_wasl` on neighbouring words are
genuinely two rules and merging across them would paint the text between.

**The tajweed import refuses to write a partially coloured mushaf.** The seed
re-derives the rule sequence from its own output and compares it to the source
before writing: an unknown rule class, or any rule that disappeared in the
mapping, aborts the import. 5,884 of 6,236 verses reproduce the source
sequence exactly; the remainder differ only by a run arriving as two adjacent
runs of the *same* rule, which renders identically because both halves take
the same colour. No rule is ever lost — that case is a hard failure.

One upstream defect is worth recording: verse 32:3 arrives with a stray `>`
and an unmatched closing tag. Because the rules are projected onto the
canonical text rather than that text being used directly, the corruption
cannot reach the reader; the parser only has to not crash on it.

**Footnote markup is stripped from translations.**
Saheeh International arrives with `<sup foot_note=…>` markers. There is no
footnote UI in v1, so dangling superscript numbers would be noise; the markers
are removed at import, not at render.

**Recitation is one continuous file per surah, seeked into — not ayah clips
played back to back.**
This was the requirement that decided the source. Stitching per-ayah mp3s is
the easy implementation and it sounds wrong: a reciter's phrasing carries
across ayah boundaries, and concatenating clips inserts a seam at every one of
them. So an ayah is a *window* into the surah recording — seek to its offset,
stop at the next — and nothing is ever cut or joined. Playing a ruku is one
seek and one stop; the recitation between the ayahs is the reciter's own.

That needs a source publishing both the gapless recordings and per-ayah
millisecond offsets into them. Of the open ones, only quran.com's `qdc` API
(`api.qurancdn.com/api/qdc`) does: EveryAyah publishes per-ayah clips with no
continuous file, and the quranicaudio mirrors publish the continuous files with
no timings. `qdc` returns `verse_timings` with `timestamp_from`/`timestamp_to`
per ayah *and* word-level `segments` as `[position, startMs, endMs]` triples,
which is what makes the word-by-word row follow along. Verified before building
anything: the CDN answers range requests and sends CORS headers, so seeking
into a 32 MB file streams only the part being played rather than downloading
the surah first.

**Two of the fourteen catalogued reciters are the same recording.**
Ids 7 and 173 are both "Mishari Rashid al-`Afasy / Murattal / Hafs", identical
on every displayed field; their audio differs only in encoding
(`murattal/18.mp3` vs `streaming/mp3/18.mp3`, 1,996s vs 2,041s). Offering both
would have been a picker with a duplicate in it. The seed deduplicates on slug
keeping the lower id, which leaves 13 — and deliberately keys on slug rather
than name, because al-Minshawi's "Murattal" and "Kids repeat" are genuinely
different recordings and both survive.

**`quran_verses.audio_url` was dropped rather than filled in.**
The column was reserved by an earlier migration and assumed the shape this
build rejected — one file per ayah. Keeping it would have left a slot that
only a per-ayah source could fill. It was null in all 6,236 rows and referenced
nowhere in the app, so `20260815000001_recitation.sql` drops it and replaces it
with `recitation_files` (one row per reciter × surah) and `recitation_timings`
(one row per reciter × ayah, with the word segments as jsonb).

Importing all 13 reciters is 1,596 upstream requests and ~81,000 timing rows;
`scripts/seed/.cache` makes an interrupted run cheap to resume, which mattered
— the first full run died partway on a transient upload failure.

**Offline is per-surah, downloaded on demand.**
A whole recitation of the Quran is several gigabytes, so "download everything"
is not a feature anyone wants twice. What a reader actually wants offline is
the surah they are working through, so the download button lives in the
player bar and takes one surah at a time, into
`$APPDATA/recitations/<reciter>/<surah>.mp3` via a `.part` file renamed on
completion. A local copy wins over the CDN whenever one exists, so nothing has
to be re-chosen when the connection goes.

**The Uzbek Ibn Kathir is scraped and re-segmented, because no API carries it.**
Uzbek tafsir was left out of the first pass for want of a source. There is one:
shomila.islomiy.info publishes the full Uzbek translation of Ibn Kathir as book
178 of the Shomil library. It is a library website, not an API — one page per
surah (Baqara is 6 MB of Word-pasted HTML), no per-ayah anchors, ids or URLs,
and nothing in the markup saying which ayah a paragraph belongs to.

What the book does have is a convention: each ayah is printed as its own
paragraph with its number in front, and the commentary on it runs until the
next such line. That recovers the ayah ranges, once two things are handled.
The typesetting is inconsistent — `1-`, `8 —`, `1.` and `41. –` all occur, and
only some surahs bold the ayah line — so each surah's own style is measured
rather than assumed. And a number prefix alone is not evidence, because the
commentary is full of numbered lists; the ayah lines are taken as the longest
chain of candidates whose numbers only move forward, which is what keeps one
stray number early in a page from swallowing everything below it.

That lands 6,096 of 6,236 ayahs with no supervision. The remaining eight
surahs never number their ayahs at all — they quote each one inside the prose
— and no amount of pattern-matching will find what is not there, so they are
anchored by hand in a local review tool and the corrections are committed
beside the parser. `scripts/tafsir-uz/README.md` has the detail.

The scrape is kept as a separate pipeline from `scripts/seed/` rather than
folded into it. The seed fetches editions from an upstream catalogue and can
be re-run from nothing; this one depends on 76 MB of downloaded pages and on
hand corrections, and re-running it is a different kind of act. Registering
the edition in `TAFSIR_EDITIONS` would have made `pnpm seed:tafsir` try to
fetch a slug that no upstream has, so `import.ts` writes its own edition row.

---

## Database

**`daily_reading.day` rather than `date`.**
The brief's sketch used `date`; that is a type name in Postgres and reads badly
in queries. Purely cosmetic.

**Streak state is recomputed from scratch, never incremented.**
`recompute_streak` walks the user's whole `daily_reading` history day by day and
derives the streak. `streak_state` is a cache, refreshed by a trigger on any
change to the raw daily totals. This satisfies the brief's requirement that
streaks be auditable from the source data — the counter can never drift, because
it is never mutated in place.

**The streak is also refreshed when it is read.**
The trigger alone is not enough, and the reason is easy to miss: the event the
grace rules are about — a day ending with no reading — writes no row, so nothing
fires. A reader who stops reading would keep the numbers computed on their last
active day, with a lapsed streak still showing and a closed grace window still
inviting them to restore it. So `current_streak()` recomputes before returning
whenever the cached row was computed on an earlier day, and the app reads the
streak through it rather than selecting the table. At most one recompute per
user per day; the rules stay defined in exactly one place.

**Three streak rules the brief left ambiguous:**

1. *A sub-hour day during the grace window does not restore the streak, and does
   not reset it either.* Restoration explicitly requires one cumulative hour, so
   a 20-minute day leaves the window running.
2. *Today is never counted as a missed day.* The day isn't over, so a fresh
   morning would otherwise appear to break a streak.
3. *`longest_streak` never shrinks.* It is kept as `greatest(stored, computed)`,
   so editing history can't erase a record that was genuinely achieved.

All three, plus the core grace/restore behaviour, are covered by
`pnpm test:streak` (8 scenarios against the live database).

**Session time is attributed to the day the session ended, in the user's
timezone.** A session spanning local midnight lands entirely on the later day.
Splitting it across days would be more precise but adds real complexity for an
effect measured in minutes a few times a year.

**Day boundaries are resolved server-side.** `log_reading` computes the calendar
day from `profiles.timezone` rather than trusting a date from the client, so a
wrong system clock cannot manufacture streak days.

**"Tafsir read" is a second table, not a status on `memorized_verses`.**
Memorizing an ayah and understanding it are different achievements, reached at
different times and in either order — plenty of people memorize a surah as a
child and read its commentary decades later. Folding them into one marker with
a status column hides exactly the gap worth seeing: the ayahs known by heart
whose meaning has not been read yet. Two independent tables keep both facts
answerable, and either can be marked without the other existing.

It is deliberately *not* per-edition. Marking against the edition it was read
in would mean switching editions silently unmarks everything, and "I have read
the commentary on this ayah" is the thing the reader is tracking, not "I have
read Ibn Kathir on this ayah".

**`ruku_progress()` aggregates server-side.** The ruku grid needs both counts
for all 558 rukus at once. Doing that in the client means shipping every marked
verse id in the Quran just to count them, so it is one `security definer`
function returning 558 rows with the verse count, the memorized count and the
tafsir-read count per ruku.

---

## AI

**Generation runs in Rust; the cache write happens from the client.**
The brief specifies that the AI caches be service-role-write-only. I followed it
for generation — `OLLAMA_API_KEY` lives only in the Rust process and the webview
can only invoke two fixed, prompt-shaped commands — but let the signed-in user
write the resulting cache row (insert/update, never delete) instead of shipping a
service-role key inside the desktop binary.

The reason is that the two secrets are not comparable. The Ollama key buys
inference; a Supabase service-role key bypasses RLS on *every* table, including
other users' private progress. Embedding the far more dangerous credential in a
distributed binary to protect a shared, low-value content cache is a bad trade.
The security property the brief actually cares about — the AI key never reaching
the frontend bundle — is fully preserved. Migration
`20260805000004_ai_cache_writes.sql` documents this inline.

If this ever became multi-tenant, the right move is a Supabase Edge Function
holding both secrets; the frontend interface would not change.

**Models are discovered at runtime, not hardcoded.**
`/api/tags` is queried on first use and the result cached for the process
lifetime. A preference list ranks known-good cloud models, falling back to any
`-cloud` model in the catalog. `OLLAMA_MODEL` pins a specific one. The brief
suggested resolving at build time; runtime resolution survives a catalog change
without a rebuild.

**Generation is lazy and user-initiated, never bulk.**
Word explanations are generated when a word is opened; ruku summaries when the
user asks. Pre-generating all ~77k words would cost a great deal for content
mostly never read. Because the cache is global, the second reader of any ruku
gets everything instantly.

**Reasoning-model output is sanitized.** Hosted models sometimes wrap answers in
`<think>` blocks or markdown fences; those are stripped before caching so the
stored text is clean prose.

---

## Frontend

**Hand-built component layer over Radix primitives instead of shadcn/ui.**
shadcn's generator copies a large surface area of components, most unused here,
and its defaults are recognizable. Radix supplies the behaviour and
accessibility; the styling is a small bespoke layer in `src/components/ui`.

**Semantic color tokens in OKLCH, flipped by a `.dark` class.**
Every color is a semantic variable (`--surface-2`, `--fg-muted`, `--accent-soft`)
rather than a palette step, so both themes are defined once and no component
carries `dark:` variants for color. A pre-paint inline script in `index.html`
applies the stored theme to avoid a flash.

**Fonts are vendored, not loaded from a CDN.**
Amiri Quran (Arabic) and Inter (UI) are bundled as woff2. The Tauri CSP blocks
external font hosts, and a desktop app should render correctly offline.

**Hash routing.** Avoids deep-link 404s under Tauri's asset protocol.

**The reading timer is idle-aware.** It only advances while the window is
visible and the user has interacted within 90 seconds, flushing every 60
seconds and on unmount/`pagehide`. Leaving the app open overnight should not
manufacture a streak — the streak is meant to measure reading, not uptime.

**Quiz weighting is intentionally simple.** Never-reviewed words first, then
least-recently-reviewed, with "learning" ahead of "learned" and randomness
breaking ties. The brief explicitly warned against over-engineering an SRS.
Distractors are drawn from other real Quranic glosses, so wrong answers are
plausible rather than obviously absurd.

**Focus mode is an overlay, not a route.** One ayah at a time, fullscreen, is a
way of looking at the ruku the reader has already loaded — not a different
place in the app. Keeping it as a sibling overlay inside `Reader` means the
queries, the scroll position and the reading timer all survive entering and
leaving it, and exiting can drop the user back on the exact ayah they were
reading. A `/read/:ruku/focus/:ayah` route would have remounted the reader and
restarted the timer on every toggle.

Three smaller choices inside it: the OS window's fullscreen state is owned by
the component's lifetime, so however the mode ends the window is restored;
walking past either end of a ruku continues into the neighbouring one rather
than dead-ending, entering it at whichever edge the reader arrived from; and
the controls fade out after a few quiet seconds, since chrome that stays put is
the thing focus mode exists to remove. Text size and the translation toggle are
kept in `localStorage` rather than `ui_prefs` — they are per-window comfort
settings, like the split position, not study preferences worth syncing.

**Tajweed colouring is on by default, and is a profile preference rather than
a per-window one.**
The brief for it was that some readers cannot recite correctly without the
colouring; those readers should not have to discover a setting first. It costs
nothing to everyone else, because it changes colour and nothing else — no
weight, size or spacing — so it cannot reflow the Arabic or shift the layout.
It sits in `ui_prefs` next to the tafsir side rather than in `localStorage`
with focus mode's text size, because which rules you need marked is a property
of how you read, not of which window you are in; the reader and focus mode
therefore share one switch.

**The colours are the standard tajweed palette, not a house one.** Light mode
matches it hex for hex — `#537FFF` madd ṭabīʿī through `#000EBC` madd lāzim,
`#9400A8` ikhfāʾ, `#D500B7` ikhfāʾ shafawī, `#169200` idghām, `#58B800` idghām
shafawī, `#26BFFD` iqlāb, `#FF7E1E` ghunnah, `#DD0008` qalqalah, `#AAAAAA`
silent — the values shipped by every implementation of these seventeen rule
classes, and by the quran.com edition the spans are imported from. An earlier
pass approximated the *families* instead ("madd in blues, idghām green") and
drifted far enough to be wrong: idghām shafawī came out teal rather than green,
iqlāb a dark blue indistinguishable from the madds rather than sky blue, and
the mutajānisayn pair blue-grey rather than grey. A reader who has learnt these
colours from a printed mushaf reads a deviation as the app misidentifying the
rule, so the palette is pinned to the standard and the hexes are kept in
comments beside the tokens to stay checkable.

Dark mode cannot use those values directly — madd lāzim at `#000EBC` sits at
1.5:1 against the surface. So each colour keeps its standard *hue* exactly,
which is the part a reader recognises, and only lightness and chroma move, by
the least that clears 4.5:1. Ordering survives: madd still deepens and
saturates with obligation, iqlāb stays the one bright sky blue (unchanged, as
it already reads on dark), silent letters stay the greys.

**The legend names the rules properly.** "Blue means long" would be quicker to
read and would teach nothing; someone learning to recite is learning that this
is *madd munfaṣil*, held 2, 4 or 5 counts. It is collapsed by default so it
costs nothing once known, and grouped by what the rule acts on — prolongation,
nūn sākinah, mīm sākinah — rather than listed flat.

**"Encountered" vocabulary is derived from reading history**, not from taps —
every word in any ruku the user has logged a session against. Counting only
tapped words would make the denominator grow as the user interacts, which is
backwards.

**Following the recitation runs on an animation frame, not `timeupdate`.**
The element's own `timeupdate` fires about four times a second. That is fine
for a progress bar and far too coarse to light up individual words, which turn
over several times a second in a normal murattal. The follow loop reads
`currentTime` every frame instead and resolves position from the timings
directly.

Two rules inside that loop are worth stating, because both look like bugs
until you know the recordings. The current ayah is *the last one to have
started*, not the one strictly containing the playhead — recordings leave small
gaps between ayahs, and holding the highlight across them beats blinking it off
and on. And the current word is found by asking which segment contains the
playhead rather than by walking forward, because a reciter who repeats a phrase
produces a second segment for a word already sung, so positions do not only
increase.

**Repeat-one-ayah pins the ayah it was turned on for.** Re-reading the current
ayah every frame would make "repeat this ayah" mean "repeat whichever ayah is
current", which never settles on the one the reader picked. The pin is keyed on
the mode changing, so turning it on mid-ayah loops that ayah.

**The player lives in `Reader` and is passed into focus mode**, for the same
reason focus mode is an overlay: playback should not stop because the reader
changed how it is looking at the ayah.

**Two markers, two buttons, side by side on every ayah.**
The memorized check and the tafsir cap sit directly under one another on the
verse card because they are read together — "known by heart" and "understood"
are the pair that says what is left to do on this ayah. In the tafsir panel the
mark button is at the *foot* of the commentary rather than beside its heading:
the honest moment to claim you have read something is when you have reached the
bottom of it. It marks the entry's whole range in one act, since a commentary
on 2:1-5 is one passage, and the range is resolved through the surah's own
ayah→id map so an entry that reaches past the ruku on screen still marks
correctly.

**A finished ruku stops being a progress bar and becomes a result.** In the
browse grid and the reader header, a fully memorized ruku switches to the
accent colour with a marker rather than showing a full bar — the bar answers
"how much is left", which stops being the question once the answer is none. The
tafsir marker is a separate corner icon on the same tile, because the two
finish at different times and the rukus that are memorized but not yet read are
precisely what the second marker was added to surface.

**Word-by-word is interlinear only — each gloss under its own word.** It began
as a toggle between a row of cards below the translation and glosses printed
under the Arabic; the interlinear form won and the cards were removed, along
with the setting that chose between them. Under-the-word is simply the better
reading: the eye stays on the ayah instead of jumping to a card grid, the word
and its meaning never drift apart, and it is how an interlinear mushaf has
always set the two. The expand/collapse control that shows and hides the
word-by-word is untouched — it was never the thing in question. The word's
popover (explanation, learning controls) is shared with what the cards used, so
nothing was lost by dropping them.

---

## Mushaf mode

**The printed Madani mushaf is reproduced from the QCF page fonts, not
re-typeset.** Readers memorise from a physical copy, and recall is bound to
where a word sits on the page — so a "mushaf layout" that reflows to the window
would be the wrong feature wearing the right name. The King Fahd typesetting
ships as 604 fonts, one per page, in which every word is a single Private Use
Area glyph with that line's justification already in the outline. Rendering a
line means emitting its glyph codes in order; there is no letter-spacing,
kashida or `text-align: justify` anywhere in the mushaf CSS, because all three
would fight the typesetting rather than help it. Fitting a page is a single
measurement: line width scales linearly with font size, so `useMushafScale`
measures the widest line once per page and thereafter just divides the
available width by that ratio.

**The V1 page fonts are vendored, and mushaf mode is monochrome.** The V4
fonts were the obvious choice and were vendored first: they carry COLRv1 colour
layers with six CPAL palettes — three tajweed-coloured, three monochrome —
which would have made the tajweed toggle a `font-palette` swap inside a single
font, with the same no-reflow guarantee the study reader gives.

They were dropped because they do not share V1's encoding, which is what
`quran_mushaf_glyphs` stores. A V4 page font holds exactly one glyph per word
packed sequentially from U+FC41, and neither reading order nor codepoint order
reproduces the mapping — glyph advance widths disagree under both. quran.com's
public API exposes no `code_v4` field to recover it from, and rendering V1
codes in a V4 font does not fail loudly: it draws real words in the wrong
places. Monochrome is also simply what the printed mushaf is.

Tajweed colouring therefore stays in the study reader, which colours character
ranges over readable Arabic. The mushaf draws whole words as single glyphs, and
there is no honest way to colour two letters of one — so the mushaf reader has
no tajweed control rather than a control that quietly does nothing.

`pnpm test:mushaf-fonts` is what caught this, and now guards it: it reads the
cmap out of all 604 woff2 files and asserts every stored glyph resolves in the
font that has to draw it (88,443 references). Worth keeping precisely because
the failure it catches is silent — the page still renders, just wrongly.


**Page layout is derived from line-number gaps, and every derivation is
asserted.** quran.com gives each word a page and line, but says nothing about
the ornamental surah-name banner or the basmalah, because neither is ayah text.
Line numbers are assigned over the *printed* page, so that furniture still
consumes them and shows up as a gap. `deriveLines` claims those gaps by walking
backwards from each surah's first ayah over contiguous empty lines, taking at
most what that surah is owed — one line for Al-Fatiha (whose basmalah is its
first ayah) and At-Tawbah (which has none), two for the rest.

Bounding the walk is what keeps pages 1 and 2 honest: they are typeset short
inside a decorative frame, and their 14 trailing empty lines are real blanks,
not furniture belonging to Al-Baqarah. Deriving over the whole book rather than
page by page is what handles At-Tawbah and As-Sajdah, whose banners sit on the
last line of the preceding page with their text beginning overleaf.

`pnpm test:mushaf` re-runs the derivation over all 604 pages and checks the
result against what the printed mushaf must be true of: 114 banner lines,
112 basmalah lines, 15 lines per page, no blank line past page 2, and no ayah
line without glyphs. It talks only to quran.com, so it can be run before the
layout is imported.

**Page view is a sibling route, not a mode inside the ruku reader.** A ruku is
a unit of study and a page is a unit of the physical book; neither divides the
other, so `/read/page/:n` navigates by page and `/read/:ruku` by ruku, and the
header toggle hands over at the reader's current position. Reading time is
still logged against a ruku — the page is the view, the ruku stays the thing
progress is measured in, so the dashboard, streak and memorization counters
need no notion of pages at all.

**Fonts are declared per page, on demand.** 604 `@font-face` rules up front
would be 46MB the reader almost never needs. `lib/mushaf.ts` injects a face and
its four palette rules the first time a page is opened, and the reader prefetches
the next page's font while the current one is being read. `font-display: block`
rather than `swap`: there is no sensible fallback for PUA glyphs, so waiting is
correct and swapping would flash a page of tofu.

The fonts are from the King Fahd Glorious Quran Printing Complex, mirrored by
quran.com, and are vendored under `public/fonts/qcf` via git LFS.

---

## Testing

Two suites run against the real project:

- `pnpm test:streak` — 8 scenarios pinning the grace/restore rules.
- `pnpm test:smoke` — 26 checks that sign in with the *publishable* key, the
  same one the app ships with, and exercise every query and RPC the UI depends
  on. It verifies RLS both ways: a user cannot edit Quran content, and cannot
  see another user's rows.

The recitation check is the player's contract written down: ayah timings must
ascend without overlapping, stay inside the file they index into, and carry
word segments contained by their own ayah. A timing on the wrong scale or
against the wrong file is the fault it exists to catch, and that is minutes
out — so it allows a few seconds of overrun at the end of a surah, because
upstream reports durations to whole seconds and the final ayah's end includes
the recitation dying away. Across the seeded set the worst overrun is 3s on 42
of ~81,000 rows.

Both create and delete throwaway users. `pnpm seed:verify` re-runs the 13
import integrity checks at any time.

One bug worth recording: the first version of the import validator reported
tafsir missing for surahs 19–114. The data was fine — PostgREST caps responses
at 1,000 rows, and the check was reasoning about a whole table from its first
page. Any validation query that spans a table now pages explicitly.

---

## Russian mode

**Content language, not interface language.** ~~The setting picks the language
of the *scripture material* — verse translation, word-by-word glosses, tafsir
edition, AI explanations, quiz answers — and leaves the interface chrome in
English. Wanting the Quran in Russian is not the same request as wanting the
settings screen in Russian, and a single switch doing both would be much harder
to back out of.~~ **Reversed — see "Localization" below.** The reasoning held
up only while the alternative was hypothetical: in practice nobody asked for a
Russian Quran inside an English app. `src/lib/language.ts` still owns every
read that used to go straight to `translation_en` or `gloss_en`.

**Sibling columns, not a translations table.** `translation_ru` and `gloss_ru`
sit next to their English counterparts. A `quran_translations` table is the
better shape for "arbitrarily many translations", but the app shows exactly one
at a time; a column kept every existing read path working and cost one
migration instead of a rewrite of the reader.

**Language joins the AI cache key.** `word_ai_context` and `ruku_ai_summary`
are global and shared by every user. Keyed on content alone — as they were —
the first reader to generate a Russian summary would overwrite the English one
for everybody, and the next English reader would overwrite it back. Both
primary keys are now `(content, language)`.

**Three sources, because no single one has all of it.**

| Material | Source | Coverage |
| --- | --- | --- |
| Verse translation (Kuliev) | quran.com API, resource 45 | 6,236 / 6,236 |
| Tafsir (Ibn Kathir, as-Sa'di) | spa5k/tafsir_api mirror | 6,236 / 6,236 each |
| Word-by-word glosses | QUL resource 553 | 76,267 / 77,429 |

The word-by-word corpus is the awkward one. quran.com has no Russian glosses
and — worse than failing — answers `language=ru` with the English ones, so the
gap is silent. Tarteel's QUL does have them, but its bulk export needs an
account, so `scripts/seed/wbw-russian.ts` reads the public proofreading view a
verse at a time and caches all 6,236 pages on disk.

**The word order is checked, not assumed.** quran.com's word ids are not in
mushaf order (id 6 is the first word of 112:1), so positional word data has to
be aligned on `(surah, ayah, position)`. Getting that wrong would shift every
gloss by one and look like nothing worse than a bad translation. The importer
therefore compares both the Arabic and the English gloss on every word against
the row already stored, skips any word that fails, and refuses the whole import
if more than 1% fail. In practice ~1,100 words have no Russian upstream and a
handful more sit in ayahs the two corpora segment differently (2:181, 8:6);
those fall back to English rather than importing shifted.

## The learning loop

**A quiz names a scope, not a word list.** The first version drew its questions
from `user_word_progress`, which meant the deck only ever held words the reader
had remembered to mark — so "finish this ruku, then learn its words" began with
a dozen taps before a single question could be asked. `quiz_pool` now takes a
scope: `due` (whatever the schedule says is ready), `ruku` (every word in the
ruku), `surah` (every word in the surah), `global` (every memorized ayah).
Answers still write to `user_word_progress`; that is where they are *recorded*,
not where the questions are chosen from.

**Only "everything memorized" asks what has been memorized.** Naming a ruku
never required it to be marked memorized — reciting a passage and knowing its
vocabulary are separate steps, and the second follows the first. Naming a surah
used to, which made the same request succeed from the reader's quiz button and
fail from the quiz screen, with an empty round and a message about marking
ayahs. One door open and one door shut for one question. A named passage is now
taken at face value in both pools, and `global` keeps the memorized filter
because that is the entire meaning of that scope: test me on what I actually
know by heart.

**The multiple-choice round is gone.** Four options drawn from a shared gloss
pool can be narrowed down without knowing the word: eliminate the two that are
obviously wrong for an Arabic noun, and the odds are even money on a question
you cannot answer. It measured elimination. The round is now a blind recall —
the word is shown, the reader answers "I know it" or "I don't" — and a miss
opens the ayah the word came from, with its translation and the word picked out
inside it. That is the whole point of asking in context: the word is learned
where it is used, not as a glossary entry. `quiz_distractors` was dropped with
the format it served, and `quiz_pool` returns the verse instead of three wrong
answers.

A word that was never tracked enters the list at the answer it was given, so a
ruku round is also how words get onto the list, with no marking step first.
`pool_size` comes back alongside the page of words so "10 of 43" needs no
second request.

**The vocabulary round is an Anki card, and the answer is one of four grades.**
Blind recall with a yes/no answer could only ever put a word on or off a list,
so the only schedule it could support was "missed words first" — which in a
ten-card round means the four you just failed are the first four you see next,
while you still remember failing them. Answering them then is recall from the
previous screen, and under the old rule that second answer marked them learned
and they left the deck. The round is now: the Arabic alone, a *show answer*
step, then the gloss and the ayah it was used in, then *again / hard / good /
easy*. The grade buys an interval — a minute or ten while the word is still in
the learning steps, then a day, then weeks — and the interval each button would
buy is drawn on the button, because "hard" and "good" are adjectives a reader
has to guess the consequence of and "6m" and "10d" are the consequence.

The claim-before-reveal step that both rounds shared is gone from this one. It
was there to stop a reader being scored on confidence, and a four-point grade
given *after* the reveal measures the same thing better, because by then they
can see what they were claiming about. The comprehension round keeps it: there
is no schedule behind an ayah for a grade to feed, so the claim is the only
calibration signal it has. `quiz_attempts.claimed` stays for the history it
already holds.

**The scheduler is one function, in the database.** `srs_next(ease, interval,
reps, grade)` is an SM-2 variant with Anki's learning steps and is `immutable`,
so `quiz_pool` calls it four times per card dealt to label the buttons and
`record_vocab_review` calls it once to apply the answer. One copy of the
arithmetic, and a label that is a promise the write keeps. It lives in SQL
rather than the client for the same reason the rest of the scoring does: the
client is a view of the deck, not its owner.

A lapse costs ease and ten minutes only when the card had reached a real
interval. Failing a word you are meeting for the first time is what learning
steps are *for*, so it costs one minute and no ease — charging it would slow
that word down for the rest of its life.

**"Learned" means the word survived three weeks, not that the last answer was
yes.** The old rule was a single boolean, which one lucky round could buy and
one bad one could take away, and which made the word list a record of the most
recent answer. `word_status` is now derived from the schedule: `learned` when
the interval has reached `srs_mature_days()` — 21, Anki's maturity line — which
takes about six correct answers spread across weeks and cannot be reached any
faster. A single *again* throws the interval away and the word is learning
again. The column stays, because half the app filters on it, but nothing writes
it by hand: `set_words_status` exists so a reader can still say "I know this
one" outright, and it says it as a schedule — out at the maturity line, or back
to due now — so a declaration and a round of answers leave the deck in the same
shape. It never shortens an interval a word genuinely earned.

**"Words learned" on an ayah is a reading of the word list, not a row.**
`words_learned_verses` was a second, disagreeing answer to a question
`user_word_progress` already answered: an ayah could have every one of its words
marked learned and still show as unlearned, or be marked while half its words
were not, and nothing said which was the true one. The marker is now computed —
an ayah counts when every word in it that *can* be asked has been learned — so
dropping one word back turns it off, which is what the reader expects it to
mean. The button that used to write that row now does what it always claimed to
do, which is mark the words. Words with no gloss are excluded from both sides
of the test, for the same reason `quiz_pool` skips them: a word that can never
be asked must never be the thing holding an ayah back. The migration walks the
old rows into the word list before dropping the table, so every marker that
existed survives.

**A ruku's memorized state is computed, never stamped.** The header used to
carry a button that marked every ayah in the ruku memorized at once, which read
as a status and acted as a switch — and said nothing about which ayahs are
actually known. It is now a read-only account of the ayahs that were marked,
one at a time, as they were learned: a count and a bar while it is in
progress, the accent badge once the count reaches the ruku's length.

**The app opens by offering one unread tafsir.** The failure mode this
addresses is not that commentary is hard to reach, it is that nothing ever
asks, so the memorized-but-unread gap grows quietly. `next_unread_tafsir`
returns a random memorized ayah whose commentary has not been read. It is offered
in a dialog that can be read in place, marked read, or opened in
the reader at that ayah (which the reader accepts as `?ayah=`). "Not read" is
judged over the entry's whole range, so a passage covering 2:1-5 is not
re-offered against a different ayah number, and the range comes back as
`verse_ids` so marking it read is one write. The prompt is once per launch: the
guard is a module-level flag, which dies with the JavaScript context — exactly
what "closed the app and reopened it" means — while coming back from another
app leaves it set and the reader undisturbed.

**Repeat can walk only the ayahs that are not memorized yet.** `unmemorized` is
a fourth repeat mode beside off, this-passage and this-ayah. It hops over the
ayahs already known and loops the rest, so a ruku with three shaky ayahs is
drilled on those three rather than played start to finish. With nothing left to
loop it falls back to the passage and says so in its tooltip, rather than
looking identical to the mode it is not.

**The whole surah reads in one continuous scroll.** The ruku reader answers
"what am I memorizing"; `/read/surah/:n` answers "let me read the surah". It is
one column of ayahs with the ruku divisions marked — each division carrying its
own word-quiz action, which is where a reader finishing a ruku is standing —
the recitation underneath, and the tafsir panel on whichever ayah is selected.
Ayahs arrive 40 at a time and the next page loads as the reader nears the
bottom: Al-Baqarah is 286 ayahs of text, translation and word-by-word
breakdown, and nothing should wait on several megabytes of it. The scroll
position drives the loading, so reading straight down never blocks.

**Progress reads are scoped, and word statuses are paged.** Three of the
user-progress reads used to be unfiltered selects — "every marked ayah in the
Quran is only a few thousand integers". True of the data, and still wrong: the
REST layer caps a response at 1,000 rows by default, so past a thousand marked
ayahs the result is silently truncated and verses start reading as unmarked.
The readers now name the surah's own ayah ids (at most 286) for the verse-level
markers, and the continuous reader walks `user_word_progress` a page at a time
rather than naming thousands of word ids in a query string or trusting one
response to hold them all.

**The browser remembers which surah was open.** The open surah is a `?surah=`
parameter rather than component state, so stepping into a ruku and coming back
lands on the same surah with its rukus still showing. The list is how a reader
picks the next ruku, and collapsing it on every return made that two steps
every time.

**An answer is given twice.** A reader who says "I know it" used to be
believed, which made the word list a record of confidence rather than of
knowledge — and confidence is the one thing a memorizer judges worst. So a
round now reveals the answer whichever way the reader claimed (a claim is not a
reason to skip the text, it is a reason to check it) and asks again against
what they can now see. The second answer is what scores and what moves a word's
status; the first is kept as `quiz_attempts.claimed` and
`knowledge_quiz_answers.claimed`. The gap between the two is reported
separately from accuracy, because "I cannot tell what I know" and "I do not
know it" are different problems with different fixes. The confirmation starts
pre-selected on the claim: the common case is that the reader was right about
being right, and making them say so twice in two different words turns the
check into a rhythm they stop reading.

**Knowledge questions are generated, not stored.** "Which ayah says this" is
not a column, so it cannot be a query. The app draws ayahs from the scope
(`quiz_verse_pool`) and the model writes one question per ayah, with the
instructions in `src-tauri/src/ollama.rs` next to the key they are sent with —
the frontend can no more compose a quiz prompt than it can compose any other.
Questions are not cached and not shared between users, unlike word
explanations and ruku summaries: a second round on the same ruku should not be
the same ten questions, and what makes a question worth asking is which ayahs
*this* reader has memorized.

**Nothing generated is presented as scripture.** The ayah a question came from
is shown beside every answer, so the reader marks themselves against the text
rather than against the model, and an answer that drifted is visibly wrong
rather than quietly authoritative. The model must also cite the phrase of the
ayah that carries the answer, and the backend drops any citation that is not
literally in that ayah's Arabic — a cheap, mechanical check that catches the
failure that matters most here, which is teaching someone a false reading of
the Quran. Questions about ayahs outside the round are dropped for the same
reason.

**The scoreboard reports both quiz types and neither as one number.** All-time
accuracy is settled by the first week and then stops moving, so a 30-day figure
sits beside it. Accuracy is broken down by surah and by question kind because
"71%" is not actionable and "you cannot place ayahs in an-Nisāʾ" is.

---

## Tajweed colours

**The palette is the Mushaf at-Tajweed sheet, not a house palette.** Readers
arrive having learnt these colours off paper, so a nicer green is simply a
wrong one, and a deviation reads as the app getting the *rule* wrong rather
than the colour. The values are the printed Dar al-Maʿrifah convention as
published in Tarteel's `tajweed_color_new.scss`, matched hex for hex in light
mode.

**It replaced an equally real sheet, deliberately.** The app first shipped the
older web palette (Tarteel's original `tajweed.scss`, the one behind the
quran.com rule classes this app imports): qalqalah in red, the four madd rules
in four blues. That is not a made-up palette — it is hex-for-hex what several
major apps still ship — but it is not what a reader coming from a printed
mushaf recognises, and GTAF's Al Quran disagrees with *both* sheets, colouring
ikhfāʾ red and qalqalah green. There is no single standard to defer to, so the
tie is broken towards the printed convention: it is the one people learn from
paper, and the one the rest converge on.

**The rule classes and the colours are independent.** Spans still arrive
carrying quran.com's rule names, which are the older sheet's vocabulary. A
class says which rule applies; `lib/tajweed.ts` says what colour the reader has
been taught to expect for it.

**Dark mode keeps the hue and moves nothing else.** The sheet is drawn for ink
on paper and its darker half disappears on a dark surface, so each colour keeps
its hue exactly — that is what a reader recognises — and only lightness and
chroma move, by the least that clears 4.5:1 against `--surface`. Colours
already legible there are left at their printed value.

---

## Localization

**One language, not two.** The picker sets the interface, the word-by-word
glosses, the tafsir edition and the language the AI writes in — from one row in
Settings. That reverses the Russian mode decision above, which kept the
interface English on the theory that the two are separate requests. They are
not, often enough to matter: a reader who picks Russian wants a Russian app, and
making them find a second switch to get one served the rare case at the common
one's expense. Two settings also have to be explained; one does not.

**Verse translations are the one thing the language no longer fixes on its
own.** They became a *set* the reader chooses in `ui_prefs.translations` and
stacks under the Arabic, because the language-to-translation mapping stopped
being one-to-one: Uzbek carries two translations (Shaykh Muhammad Sodiq in
Latin, Alouddin Mansur in Cyrillic), and a reader may want more than one at
once — an English reader checking an Uzbek rendering, or the two Uzbek editions
side by side. This is deliberately *not* a return to two language pickers: the
interface, glosses, tafsir and AI still move as one with the language. Only the
verse translation, the one piece a reader genuinely wants to multiply, was
pulled out.

The default stays the common case. An empty `translations` means "follow the
interface language", so every existing reader — and every new one who never
opens the picker — sees exactly the one translation the language used to pick on
its own. A non-empty list is an explicit choice; unknown keys are dropped on
read, and the resolver never returns an empty set, so the reader always shows at
least one translation.

**A translation is still a column, not a table.** A `quran_translations` table
was considered and rejected for the same reason it was at the Uzbek migration:
a translation is one short string per verse, the read paths already `select *`,
and the registry in `lib/language.ts` chooses which columns to render rather
than which rows to fetch. Adding Alouddin Mansur was therefore a column
(`translation_uz_mansur`), a seed script, and a row in that registry — no read
path changed. The editions table earns its place for tafsir (ranged, paragraphs
long, genuinely sparse) and not here.

**Alouddin Mansur is the one Cyrillic verse translation, on purpose.** The only
published edition of it is Cyrillic, and it is a translation Uzbek readers ask
for by name, so the reader offers it labelled as Cyrillic rather than going
without it. This is the same stance the bundled Al-Mukhtasar tafsir already took
(below): the script is a fact about the edition, and a reader who selects it is
one who reads that script. The Latin-only guard in `seed/translation-uz.ts`
still holds for `translation_uz` — the column that stands in for the Uzbek
interface — while `seed/translation-uz-mansur.ts` inverts it and *requires*
Cyrillic, so fetching the wrong resource fails loudly either way.

**English, Russian, Uzbek.** Uzbek in the Latin alphabet, which is what the
country writes in today. The bundled Al-Mukhtasar tafsir is Cyrillic, because
that is how it was published, so the two scripts do sit side by side in the
reader — that is a fact about the edition, not something the interface should
paper over by picking the minority script for everything.

**A typed dictionary, not an i18n library.** The app needs interpolation and
plurals; both are a few lines over `Intl.PluralRules`. What a library would not
have given is the thing that actually matters here — `locales/en.ts` defines
the key set and every other locale is typed against it, so a missing string is
a compile error rather than a blank label somebody finds in production. Plural
keys stay plural across locales for the same reason: Russian has three counted
forms and the type will not let one of them be dropped.

**Whole sentences in the dictionary.** A string that reads as one sentence is
stored as one, with `{placeholders}`, rather than assembled from fragments in
JSX. Fragments carry no grammar, and the grammar is exactly what changes:
Russian needs the case, Uzbek needs the suffix, and the word order moves in
both. Where a sentence has an emphasised span inside it, the component splits
the translated string on its own placeholder (`Emphasised`, in `Dashboard`)
rather than being handed three pieces to reassemble.

**The language is mirrored into `localStorage`.** The profile is the source of
truth, but it is behind auth and a round trip: the sign-in screen has no
profile at all, and after a reload the first paint happens before the query
resolves. Without the mirror the app opens in English for every Russian and
Uzbek reader and then swaps, which reads as a bug rather than as a preference
being applied. Same mechanism as the theme, for the same reason.

**A language ships when the interface and the AI can speak it, not when every
corpus has caught up.** Uzbek has its interface strings, its AI explanations
and its tafsir today; the verse translation lands with
`pnpm seed:translation-uz` and the word-by-word glosses may never land, because
no Uzbek word-by-word corpus exists upstream to import. Each falls back to
English per item, Settings says so plainly under the picker, and `seed:verify`
reports an unimported Uzbek translation as a note rather than a failure. The
alternative — holding the language back until it is complete — trades an app
that is Uzbek in most places for one that is Uzbek in none.

**No per-word `gloss_uz` column.** There is nothing upstream to fill it with,
and a column that is null for all 77,429 rows is a promise the data cannot keep.
Uzbek word-level lookups through `lib/language.ts` read the English glosses. The Uzbek word-by-word that *is* built in-app is phrase-level and lives in
`gloss_uz_segments` (see the gloss contribution tool below), not on the word.

**The Uzbek prompt carries writing notes; English and Russian do not.**
`language_guidance` in `src-tauri/src/ollama.rs` appends three things to the
system prompt for Uzbek: write Latin, not Cyrillic; use the settled Arabic-derived
religious vocabulary (Alloh, oyat, sura, iymon, taqvo) rather than calquing it
through Russian or English; and avoid Russian loanwords where an Uzbek word
exists. English and Russian need none of this — both have a large body of
Quranic writing in any training corpus, so asking for the language already gets
the register. Uzbek has far less, and the failure mode is a fluent paragraph in
the wrong register or the wrong alphabet.

---

## Linux AppImage

**GStreamer plugins are bundled** (`bundle.linux.appimage.bundleMediaFramework`
in `tauri.conf.json`). The AppImage always ships `libgstreamer` itself, because
WebKitGTK links it. Without the plugins, a relocatable GStreamer (Arch builds
one) looks for them next to the bundled library, finds none, and WebKit's web
process crashes the first time it builds a media pipeline. That happens when the
reader creates its `Audio` element, so opening a ruku froze the app. Bundling
costs about 60 MB unpacked. Building the AppImage locally needs `patchelf` on
`PATH`, just as CI does.

---

## Journey

A second way through the Quran, for a younger reader who already recites and
does not yet know what the words mean. The study reader is built around tafsir
and long reading; Journey is built around the opposite: short sittings, almost
no prose, and the meaning tied to the *sound* of each word.

- **A surah is cut into stops by word count, not ayah count** (about two dozen
  words, at most four ayahs, never splitting an ayah). Ayahs are not a unit of
  effort: Al-Ikhlas is four ayahs and fifteen words; one ayah of Al-Baqarah can
  be a page. `lib/journey/plan.ts`.
- **A stop is a fixed arc of scenes**: listen (each word lights up as it is
  recited and its meaning arrives with it), meet the words, match them, hear
  one and pick it, build an ayah's meaning word by word, pick the ayah that
  says a given meaning, put the ayahs in order, then recite it yourself with
  the meaning following your own taps. Scenes the passage cannot support are
  left out rather than played hollow. The planner is pure and seeded, so it is
  tested offline (`pnpm test:journey`) and a lesson never reshuffles mid-play.
- **The last scene is silent and cannot be failed.** The app cannot hear a
  recitation, and pretending to grade one would teach tapping instead of
  reciting. Stars come from the games before it; finishing always earns one.
- **Nothing is locked.** Children arrive already reciting whichever surahs
  their teacher chose. The map suggests an order (Al-Fatiha, then An-Nas
  backwards) and lets any surah be opened.
- **The Arabic of an ayah is never scrambled or distorted.** Games rearrange
  meanings, whole words and whole ayahs; wrong answers get a shake, not a
  penalty screen.
- **Clips, not a transport.** `useJourneyAudio` plays ranges out of the same
  continuous surah recording the reader uses (a word, an ayah, a passage) and
  answers each request with a promise, because scenes need to know when a clip
  ended. It gives the CDN four seconds before trying the relay: on a network
  where the CDN hangs rather than refuses, the audio element waits most of a
  minute to report an error.
- **Single words are played from quran.com's word-by-word recordings**
  (`audio.qurancdn.com/wbw/SSS_AAA_WWW.mp3`), not cut from the reciter. A word
  lifted out of continuous recitation starts and ends mid-sound however it is
  padded. The reciter's recording remains the fallback (offline with a
  downloaded surah, or the host unreachable). The files are served publicly
  and used by quran.com's own apps, but no licence is published for them;
  quran.com is credited on the About screen like the other sources.
- **The tafsir scene is written for a child, from the tafsir, and held to it.**
  `ai_generate_journey_lesson` gives the model the stop's ayahs and every
  tafsir entry that touches them, and asks for a one-sentence gist, three or
  four points and three multiple-choice questions in a child's words. Each
  point and question must carry a `quote` copied from the tafsir; the backend
  drops any whose quote it cannot find (`validate_lesson`), and any question
  that is not three distinct options with one marked. This is the only form
  of the tafsir its reader sees, so the grounding rule is the same one the
  summary's narrations live by, applied to everything. Wrong options are
  asked to be about a different thing rather than a false belief.
- **Lessons are cached per stop in `journey_ai_lesson`** (edition, surah, ayah
  range, language), shared by every reader, so one prepared on a device with
  the AI is there on a child's phone without it. The surah page has a "prepare
  all" control for exactly that. Where there is no cached lesson and no AI,
  the scene borrows the study reader's cached tafsir summary if one exists
  (written for an adult; better than nothing) and otherwise steps aside. The
  same fallback covers a database the migration has not reached.
- **Progress lives in `profiles.ui_prefs.journey`**, mirrored in localStorage
  and merged (best result per stop wins). No migration, follows the account
  across devices, and a stop finished offline is not lost. The cost is that it
  cannot be queried across accounts; a parent or older-sibling view would need
  real tables.
- **It feeds the existing systems rather than duplicating them.** Lesson time
  goes through the reading timer (so it counts toward the streak), and words
  met in a stop that have no review history join the spaced-repetition deck as
  "learning".
- **Word meanings in Uzbek do not exist yet** (the Uzbek glosses are
  phrase-level and still being contributed), so an Uzbek reader picks Russian
  or English for word meanings on the Journey map; ayah translations stay
  Uzbek.

## Deliberately not built (v1)

- **OAuth providers.** Email/password only; adding providers is Supabase
  configuration, not app code.
- **Right-to-left interface.** The three interface languages are all
  left-to-right. Arabic and the tafsir already set `dir`/`lang` where they
  need to; mirroring the whole layout is a separate piece of work and would be
  the first thing an Arabic or Urdu interface needs.
- **Offline write queue.** Reads are cached aggressively by TanStack Query, but
  writes require connectivity. Unflushed reading time is retained in memory and
  retried rather than silently dropped.
- **Uzbek word-by-word, built in-app from photographs.** No Uzbek word-by-word
  corpus exists upstream (the reason `uzbek_mode` left `gloss_uz` off). Rather
  than wait for one, trusted volunteers photograph a page of a printed Uzbek
  word-by-word mushaf and the app's Ollama vision model transcribes the gloss.
  The model is handed the known, ordered list of that range's Arabic words as a
  scaffold — the alignment back to `quran_words` is our data, not the model's
  reading of the page grid, which is the part OCR gets wrong. The physical book
  paginates differently from the Madani mushaf the app stores, so the capture
  unit is an ayah range, not a page number.
- **A gloss is a segment, not a word.** This book prints one Uzbek gloss under a
  *run* of Arabic words as often as under a single one, so the corpus is
  `gloss_uz_segments` — a gloss keyed by a range of positions in a verse — not a
  `quran_words.gloss_uz` column (dropped; a phrase has nowhere to live on a
  single word, and the old column only ever smeared one across the run). The
  model proposes the grouping, the backend reconciles it into a clean partition
  of the scaffold, and the contributor adjusts it (merge/split) before submit.
- **The reader prints one gloss per run.** `InterlinearText` groups the words by
  segment and draws a rule as wide as the run, since the gloss alone does not say
  which words it covers. Words with no segment show the English gloss. Segments
  load separately from the verses, network-first, because this corpus still grows
  while verses are cached for good; the offline Quran pack carries a copy.
- **Vocabulary cards show the printed gloss, with its phrase.** `quiz_pool` only
  knows per-word glosses and answers Uzbek in English, so the client looks up
  the segments for the cards it was dealt. A word glossed alone shows its own
  Uzbek; a word inside a phrase shows the phrase and its gloss together, because
  the gloss is not that one word's meaning. Words with no segment stay English.
  In both quizzes the ayah falls back to Alouddin Mansur's translation before
  English, since `translation_uz` has not been imported.
- **A whole juz can be imported at once.** `pnpm seed:wbw-uz` loads a file
  transcribed from page photographs outside the app. It uses the service role,
  so it bypasses the review queue; it refuses ranges that do not match
  `quran_words` and will not overwrite differing live segments unasked.
- **A review queue, not direct writes.** Contributions land in a staging pair
  (`gloss_uz_batches` / `gloss_uz_submissions`) and reach the live
  `gloss_uz_segments` only when a reviewer approves the batch — scripture-adjacent
  text that a reader will trust should not go live on one person's OCR
  correction. Approval replaces only the live segments its batch overlaps, so a
  re-grouped span cleanly supersedes what it covers while a verse's other
  approved segments survive a partial resubmission.
- **The app's first role.** Gating this needed the first notion of privilege in
  a schema that had only self-owned rows and public content. It is a single
  allowlist table (`gloss_uz_contributors`, `can_review` for approvers) you
  populate with the service role, checked inside `security definer` RPCs that
  carry every write path — the content tables themselves still take no client
  writes. Deliberately the whole of it: no general role system, just the one
  allowlist the one gated feature needs.
