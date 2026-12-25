/**
 * Locating each word of a verse inside its `arabic_text`.
 *
 * The interlinear reader prints every word over its own gloss, but the words
 * have to come out of `arabic_text` rather than `quran_words.arabic`: that is
 * the string the tajweed spans are ranges over, and the two are not identical
 * — the word list writes some tanween with an extra small meem (U+06ED) and
 * carries waqf marks the verse text spaces differently. Cutting the verse at
 * its own word boundaries keeps the interlinear Arabic the same text the
 * plain line shows, colouring included.
 */

/** Any Arabic letter. A whitespace-separated token without one is a mark. */
const LETTER = /[ء-غف-يٱ-ۓە]/;

/**
 * Splits `text` into `count` word ranges, or returns null if the verse does
 * not divide into that many words.
 *
 * Tokens with no letter — waqf signs (ۚ ۖ ۛ), the rub el hizb (۞) — are not
 * words of their own: a trailing mark belongs to the word before it, and one
 * that opens the verse to the word after. Null is a real outcome (a handful
 * of verses split differently in the word list than in the text), and the
 * caller falls back to the word list's own spelling for those.
 */
export function splitVerseWords(
  text: string,
  count: number,
): Array<{ start: number; end: number }> | null {
  const ranges: Array<{ start: number; end: number }> = [];
  let pendingStart: number | null = null;

  for (const match of text.matchAll(/\S+/g)) {
    const start = match.index;
    const end = start + match[0].length;
    const previous = ranges.at(-1);
    if (LETTER.test(match[0])) {
      ranges.push({ start: pendingStart ?? start, end });
      pendingStart = null;
    } else if (previous) {
      previous.end = end;
    } else {
      pendingStart ??= start;
    }
  }

  return ranges.length === count ? ranges : null;
}

/** Consecutive words that share one printed gloss, or a word with none. */
export interface GlossRun<W> {
  words: W[];
  /** The phrase gloss, or null where the word falls back to its own. */
  gloss: string | null;
}

/** A printed gloss as one word sees it: its text, and the phrase if shared. */
export interface PrintedGloss {
  text: string;
  /** The Arabic the gloss covers, when that is more than the word itself. */
  phrase: string | null;
}

/**
 * The printed gloss of each word in a verse, by word id.
 *
 * For places that show a word away from its line (the vocabulary cards). A
 * phrase's gloss is not any one of its words' meaning, so it always comes with
 * the phrase, and both have to be shown together. Words without one are absent.
 */
export function printedGlosses(
  words: readonly { id: number; position: number; arabic: string }[],
  segments: Parameters<typeof groupByGloss>[1],
): Map<number, PrintedGloss> {
  const glosses = new Map<number, PrintedGloss>();
  const ordered = [...words].sort((a, b) => a.position - b.position);
  for (const { words: run, gloss } of groupByGloss(ordered, segments)) {
    if (gloss === null) continue;
    const phrase = run.length > 1 ? run.map((word) => word.arabic).join(" ") : null;
    for (const word of run) glosses.set(word.id, { text: gloss, phrase });
  }
  return glosses;
}

/**
 * Groups a verse's words into the runs its Uzbek glosses were printed under.
 *
 * Every word comes out exactly once and in order. A segment is used only when
 * the words it names are all there; otherwise its words stand alone, so a bad
 * row costs a gloss rather than an Arabic word.
 */
export function groupByGloss<W extends { position: number }>(
  words: readonly W[],
  segments: readonly { start_position: number; end_position: number; gloss: string }[],
): GlossRun<W>[] {
  const byStart = new Map(segments.map((segment) => [segment.start_position, segment]));
  const runs: GlossRun<W>[] = [];
  for (let i = 0; i < words.length; ) {
    const segment = byStart.get(words[i]!.position);
    const length = segment ? segment.end_position - segment.start_position + 1 : 1;
    const run = words.slice(i, i + length);
    if (segment && run.length === length && run.at(-1)!.position === segment.end_position) {
      runs.push({ words: run, gloss: segment.gloss });
      i += length;
    } else {
      runs.push({ words: [words[i]!], gloss: null });
      i += 1;
    }
  }
  return runs;
}
