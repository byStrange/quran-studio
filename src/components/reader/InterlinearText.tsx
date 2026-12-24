/**
 * An ayah printed word by word, each word over its own gloss.
 *
 * Takes the place of the plain Arabic line when the reader has chosen to read
 * the word-by-word under the text rather than in a row of chips beneath it.
 * The words still flow right to left and wrap like a line of text; each one
 * opens the same explanation a chip does.
 *
 * Not selectable: every word is a button, and a drag across buttons selects
 * nothing. Collapsing the words brings the plain, copyable line back.
 *
 * Uzbek glosses are printed under runs of words rather than single ones, so
 * there a run shares one gloss beneath a rule spanning it. Words without an
 * Uzbek gloss yet show the English one.
 */
import { useMemo, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { groupByGloss, splitVerseWords } from "@/lib/interlinear";
import { sliceTajweedSpans } from "@/lib/tajweed";
import { wordGloss } from "@/lib/language";
import type { GlossSegment, VerseWithWords, WordStatus } from "@/lib/types";
import { useUzbekGlosses } from "@/hooks/useQuranData";
import { useLanguage } from "@/providers/I18nProvider";
import { TajweedText } from "./TajweedText";
import { WordPopover } from "./WordPopover";

/**
 * Learning status shows on the gloss rather than as a box around the word: a
 * line of boxes would stop reading as a line of text.
 */
const GLOSS_STATUS: Record<WordStatus | "none", string> = {
  none: "text-fg-muted",
  new: "text-fg-muted",
  learning: "text-gold",
  learned: "text-accent",
};

const NO_SEGMENTS: GlossSegment[] = [];

/** A run's status: learned once every word is, learning once any has begun. */
function runStatus(statuses: Array<WordStatus | undefined>): WordStatus | "none" {
  if (statuses.every((status) => status === "learned")) return "learned";
  return statuses.some((status) => status === "learned" || status === "learning")
    ? "learning"
    : "none";
}

export function InterlinearText({
  verse,
  wordStatuses,
  tajweed,
  recitingWordPosition,
  className,
  arabicStyle,
  glossStyle,
}: {
  verse: VerseWithWords;
  wordStatuses: Map<number, WordStatus>;
  tajweed: boolean;
  /** Position of the word being recited, or null when none is. */
  recitingWordPosition: number | null;
  className?: string;
  /** Sizing for the Arabic, for focus mode's adjustable text size. */
  arabicStyle?: CSSProperties;
  glossStyle?: CSSProperties;
}) {
  const language = useLanguage();

  const uzbek = useUzbekGlosses(verse.surah_number, language === "uz");
  const segments = uzbek.data?.get(verse.id) ?? NO_SEGMENTS;

  const runs = useMemo(() => {
    const ranges = splitVerseWords(verse.arabic_text, verse.words.length);
    const words = verse.words.map((word, index) => {
      const range = ranges?.[index];
      return range
        ? {
            word,
            position: word.position,
            text: verse.arabic_text.slice(range.start, range.end),
            spans: sliceTajweedSpans(verse.tajweed, range.start, range.end),
          }
        : // The verse does not divide into the word list's words, so its
          // spans cannot be placed on them: show the word list's spelling,
          // uncoloured, rather than colour the wrong letters.
          { word, position: word.position, text: word.arabic, spans: null };
    });
    return groupByGloss(words, segments);
  }, [verse, segments]);

  return (
    <div
      dir="rtl"
      className={cn("flex flex-wrap items-start gap-x-1 gap-y-3", className)}
    >
      {runs.map(({ words, gloss }) => {
        const phrase = words.length > 1;
        const recitingRun = words.some(({ position }) => position === recitingWordPosition);
        const status = runStatus(words.map(({ word }) => wordStatuses.get(word.id)));
        const glossLine = (
          <span
            dir="auto"
            className={cn(
              "text-center text-[0.75rem] leading-snug",
              // Room for the rule, on single words too so all glosses align.
              language === "uz" && "pt-1",
              phrase && "px-1.5",
              recitingRun ? "text-accent-soft-fg" : GLOSS_STATUS[status],
            )}
            style={{
              // Capped so one long gloss cannot push its word a line apart
              // from the next; the Arabic itself is never capped.
              maxWidth: `min(100%, ${Math.max(9, words.length * 5)}rem)`,
              ...glossStyle,
            }}
          >
            {/* Blank until the Uzbek glosses arrive, so English does not
                flash up first and then swap. */}
            {uzbek.isLoading ? "\u00a0" : (gloss ?? wordGloss(words[0]!.word, language))}
          </span>
        );

        const buttons = words.map(({ word, text, spans }) => {
          const reciting = recitingWordPosition === word.position;
          return (
            <WordPopover
              key={word.id}
              word={word}
              verse={verse}
              status={wordStatuses.get(word.id)}
              gloss={
                gloss === null
                  ? undefined
                  : { text: gloss, phrase: phrase ? words.map((w) => w.text).join(" ") : null }
              }
            >
              <button
                className={cn(
                  "flex max-w-full flex-col items-center rounded-lg px-1.5 text-center",
                  !phrase && "pb-1.5",
                  "transition-colors hover:bg-surface-2",
                  reciting && "bg-accent-soft ring-2 ring-accent/30 hover:bg-accent-soft",
                )}
              >
                <span className="arabic leading-[1.9] text-fg" style={arabicStyle}>
                  <TajweedText text={text} spans={spans} enabled={tajweed} />
                </span>
                {phrase ? null : glossLine}
              </button>
            </WordPopover>
          );
        });

        if (!phrase) return buttons;
        return (
          <div key={words[0]!.word.id} className="flex max-w-full flex-col items-center pb-1.5">
            <div className="flex max-w-full flex-wrap justify-center">{buttons}</div>
            {/* As wide as the run, not the gloss: it says which words share it. */}
            <span className="mx-1.5 -mt-px h-px self-stretch bg-border-strong" aria-hidden />
            {glossLine}
          </div>
        );
      })}
    </div>
  );
}
