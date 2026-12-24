/**
 * Uzbek word-by-word gloss import, from files transcribed off the printed mushaf.
 *
 *   pnpm seed:wbw-uz scripts/seed/data/wbw-uz-juz30.json [--dry-run] [--replace]
 *
 * The bulk sibling of the in-app contribution tool: same book, same
 * `gloss_uz_segments` target, but a whole juz of photographs transcribed at
 * once. Each file is an array of `{ref: "surah:ayah", start, end, gloss}`, where
 * start/end are word positions in `quran_words`. Words the photographs do not
 * show are simply absent, never filled in with a guess.
 *
 * The file is checked against the database before anything is written: every
 * range must cover real words of its verse and no two may overlap. A segment
 * already live with a different range or text (say, one a reviewer approved in
 * the app) stops the import unless `--replace` is given. Safe to re-run.
 */
import { readFile } from "node:fs/promises";
import { admin } from "./db.ts";
import { chunk, log, mapLimit } from "./util.ts";

interface FileSegment {
  ref: string;
  start: number;
  end: number;
  gloss: string;
}

interface SegmentRow {
  verse_id: number;
  start_position: number;
  end_position: number;
  gloss: string;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const replace = args.includes("--replace");
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) throw new Error("usage: pnpm seed:wbw-uz <file.json> [--dry-run] [--replace]");

  const segments = JSON.parse(await readFile(file, "utf8")) as FileSegment[];
  const surahs = [...new Set(segments.map((s) => Number(s.ref.split(":")[0])))];
  log("file", `${segments.length} segments across ${surahs.length} surahs`);

  // One surah per request: the longest is 286 verses, well under the 1,000-row cap.
  const verseIds = new Map<string, number>();
  await mapLimit(surahs, 8, async (surah) => {
    const { data, error } = await admin
      .from("quran_verses")
      .select("id,ayah_number")
      .eq("surah_number", surah);
    if (error) throw new Error(`reading quran_verses: ${error.message}`);
    for (const v of data) verseIds.set(`${surah}:${v.ayah_number}`, v.id);
  });

  const usedIds = [...new Set(segments.map((s) => verseIds.get(s.ref)))].filter(
    (id): id is number => id !== undefined,
  );
  const positions = new Set<string>();
  const live: Array<SegmentRow & { id: number }> = [];
  // Seven verses never reach the 1,000-row cap, so no response is truncated:
  // the longest verse in the Quran is 128 words.
  await mapLimit(chunk(usedIds, 7), 8, async (ids) => {
    const [words, existing] = await Promise.all([
      admin.from("quran_words").select("verse_id,position").in("verse_id", ids),
      admin
        .from("gloss_uz_segments")
        .select("id,verse_id,start_position,end_position,gloss")
        .in("verse_id", ids),
    ]);
    if (words.error) throw new Error(`reading quran_words: ${words.error.message}`);
    if (existing.error) throw new Error(`reading gloss_uz_segments: ${existing.error.message}`);
    for (const w of words.data) positions.add(`${w.verse_id}:${w.position}`);
    live.push(...existing.data);
  });

  const problems: string[] = [];
  const claimed = new Set<string>();
  const rows: SegmentRow[] = [];
  for (const s of segments) {
    const where = `${s.ref} [${s.start}-${s.end}]`;
    const verseId = verseIds.get(s.ref);
    if (verseId === undefined) {
      problems.push(`${where}: no such verse`);
      continue;
    }
    const gloss = s.gloss.trim();
    if (!gloss) problems.push(`${where}: empty gloss`);
    if (!(s.start >= 1 && s.end >= s.start)) problems.push(`${where}: bad range`);
    for (let p = s.start; p <= s.end; p++) {
      const key = `${verseId}:${p}`;
      if (!positions.has(key)) problems.push(`${where}: no word at position ${p}`);
      if (claimed.has(key)) problems.push(`${where}: position ${p} is glossed twice`);
      claimed.add(key);
    }
    rows.push({ verse_id: verseId, start_position: s.start, end_position: s.end, gloss });
  }
  if (problems.length > 0) {
    throw new Error(`refusing to import:\n  ${problems.slice(0, 20).join("\n  ")}`);
  }
  log("check", `${claimed.size} words covered, every range matches the database`);

  const rowKey = (r: SegmentRow) =>
    `${r.verse_id}:${r.start_position}:${r.end_position}:${r.gloss}`;
  const wanted = new Set(rows.map(rowKey));
  const liveKeys = new Set(live.map(rowKey));
  const conflicts = live.filter((l) => {
    if (wanted.has(rowKey(l))) return false;
    for (let p = l.start_position; p <= l.end_position; p++) {
      if (claimed.has(`${l.verse_id}:${p}`)) return true;
    }
    return false;
  });
  const pending = rows.filter((r) => !liveKeys.has(rowKey(r)));
  log("check", `${pending.length} to write, ${conflicts.length} live segments conflict`);

  if (conflicts.length > 0 && !replace) {
    const sample = conflicts.slice(0, 10).map((c) => `verse ${c.verse_id}: "${c.gloss}"`);
    throw new Error(
      `live segments differ from the file; pass --replace to overwrite:\n  ${sample.join("\n  ")}`,
    );
  }
  if (dryRun) {
    log("done", "dry run, nothing written");
    return;
  }

  for (const batch of chunk(conflicts, 200)) {
    const { error } = await admin
      .from("gloss_uz_segments")
      .delete()
      .in("id", batch.map((c) => c.id));
    if (error) throw new Error(`clearing replaced segments: ${error.message}`);
  }
  for (const batch of chunk(pending, 500)) {
    const { error } = await admin
      .from("gloss_uz_segments")
      .upsert(batch, { onConflict: "verse_id,start_position" });
    if (error) throw new Error(`writing gloss_uz_segments: ${error.message}`);
  }
  log("done", `${pending.length} segments written`);
}

main().catch((error) => {
  console.error("\nUzbek word-by-word import failed:\n", error);
  process.exit(1);
});
