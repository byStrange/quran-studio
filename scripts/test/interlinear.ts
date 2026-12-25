/**
 * Grouping words under phrase-level glosses — offline checks.
 *
 * Pure input to pure output, so no database: `pnpm test:interlinear`.
 */
import assert from "node:assert/strict";
import { groupByGloss, printedGlosses } from "../../src/lib/interlinear";

const words = (count: number) => Array.from({ length: count }, (_, i) => ({ position: i + 1 }));
const seg = (start_position: number, end_position: number, gloss: string) => ({
  start_position,
  end_position,
  gloss,
});
const shape = (count: number, segments: ReturnType<typeof seg>[]) =>
  groupByGloss(words(count), segments).map((run) => [run.words.map((w) => w.position), run.gloss]);

// 110:1, in the order the rows happen to arrive.
assert.deepEqual(shape(5, [seg(5, 5, "фатҳ"), seg(1, 2, "келса"), seg(3, 4, "Аллоҳнинг нусрати")]), [
  [[1, 2], "келса"],
  [[3, 4], "Аллоҳнинг нусрати"],
  [[5], "фатҳ"],
]);

// No segments: every word on its own, falling back to its own gloss.
assert.deepEqual(shape(2, []), [[[1], null], [[2], null]]);

// A partly glossed verse (90:19) keeps its unglossed words.
assert.deepEqual(shape(4, [seg(1, 2, "кофирлар эса")]), [
  [[1, 2], "кофирлар эса"],
  [[3], null],
  [[4], null],
]);

// A segment reaching past the verse is ignored; no Arabic word is lost.
assert.deepEqual(shape(2, [seg(2, 4, "x")]), [[[1], null], [[2], null]]);

// Away from the line: a shared gloss carries its phrase, whatever the row order.
assert.deepEqual(
  [
    ...printedGlosses(
      [
        { id: 12, position: 3, arabic: "c" },
        { id: 11, position: 2, arabic: "b" },
        { id: 10, position: 1, arabic: "a" },
        { id: 13, position: 4, arabic: "d" },
      ],
      [seg(1, 2, "ab"), seg(3, 3, "c!")],
    ),
  ],
  [
    [10, { text: "ab", phrase: "a b" }],
    [11, { text: "ab", phrase: "a b" }],
    [12, { text: "c!", phrase: null }],
  ],
);

console.log("interlinear: all checks passed");
