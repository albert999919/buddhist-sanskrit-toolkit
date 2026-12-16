// Rows of a lecture, compared in full: the same number, in the same order, each letter for letter.
import assert from "node:assert";

export const sameRows = (got, want) => want.length > 0 && got.length === want.length && want.every((x, i) => got[i] === x);

// What an export may do wrong, and what this comparison must not let pass
const WANT = ["𑖡𑖦𑖺 𑖤𑖲𑖟𑖿𑖠", "नमो बुद्ध", "namo buddha", "𑖣𑖘𑖿", "फट्", "phaṭ"];
assert.ok(sameRows([...WANT], WANT));
for (const [what, got] of [
  ["no rows at all", []], ["only the first words", WANT.map((x) => x.split(" ")[0])], ["a row missing", WANT.slice(0, -1)], ["a row twice", [...WANT, "phaṭ"]],
  ["another order", [...WANT.slice(3), ...WANT.slice(0, 3)]], ["another word that is right elsewhere", [...WANT.slice(0, 3), "𑖥𑖪𑖝𑖰", "भवति", "bhavati"]],
  ["Latin letters left", WANT.map((x) => x.replace("फट्", "पw"))],
]) assert.ok(!sameRows(got, WANT), what);
assert.ok(!sameRows([], []), "nothing expected and nothing found is no comparison");
