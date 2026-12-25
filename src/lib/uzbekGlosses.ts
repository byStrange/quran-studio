import { printedGlosses, type PrintedGloss } from "./interlinear";
import { supabase } from "./supabase";

/** Verse ids per request, so the id list never outgrows a URL. */
const VERSES_PER_REQUEST = 200;

/**
 * The Uzbek gloss of every glossed word in these verses, by word id.
 *
 * Read beside the vocabulary queries, which only know per-word glosses. The
 * corpus is partial and those queries always carry an English gloss, so a
 * failure here yields no Uzbek rather than no cards.
 */
export async function fetchPrintedGlosses(
  verseIds: readonly number[],
): Promise<Map<number, PrintedGloss>> {
  const ids = [...new Set(verseIds)];
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += VERSES_PER_REQUEST) {
    chunks.push(ids.slice(i, i + VERSES_PER_REQUEST));
  }
  const glosses = new Map<number, PrintedGloss>();
  await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await supabase
        .from("quran_verses")
        .select(
          "id, words:quran_words(id, position, arabic), " +
            "segments:gloss_uz_segments!inner(start_position, end_position, gloss)",
        )
        .in("id", chunk)
        .returns<
          Array<{
            id: number;
            words: Parameters<typeof printedGlosses>[0];
            segments: Parameters<typeof printedGlosses>[1];
          }>
        >();
      if (error) {
        console.warn("Uzbek glosses unavailable, showing English", error);
        return;
      }
      for (const verse of data) {
        for (const [id, gloss] of printedGlosses(verse.words, verse.segments)) glosses.set(id, gloss);
      }
    }),
  );
  return glosses;
}

/**
 * Fills a missing Uzbek translation with Alouddin Mansur's.
 *
 * The quiz queries return only `translation_uz`, which is empty until that
 * edition is imported. Mansur's is complete, so a quiz can stay in Uzbek
 * without it. A failure leaves the rows as they were, to fall back to English.
 */
export async function withUzbekTranslations<
  T extends { verse_id: number; translation_uz: string | null },
>(rows: T[]): Promise<T[]> {
  const missing = [...new Set(rows.filter((r) => !r.translation_uz).map((r) => r.verse_id))];
  if (missing.length === 0) return rows;
  const { data, error } = await supabase
    .from("quran_verses")
    .select("id, translation_uz_mansur")
    .in("id", missing);
  if (error) {
    console.warn("Uzbek translation unavailable, showing English", error);
    return rows;
  }
  const mansur = new Map(data.map((verse) => [verse.id, verse.translation_uz_mansur]));
  return rows.map((row) => ({
    ...row,
    translation_uz: row.translation_uz || mansur.get(row.verse_id) || "",
  }));
}
