import assert from "node:assert/strict";
import test from "node:test";
import { checkAnswerLogic } from "../supabase/functions/_shared/answerLogic.ts";
import {
  answerLogicError,
  evaluateAnswerLogic,
} from "../src/components/AnswerLogicEditor/evaluateAnswerLogic.ts";

const parts = ["1", "2", "3", "4", "5"];

test("each AND or OR option counts once toward the ANY threshold", () => {
  for (const expression of [
    "ANY(2, 1 OR 2, 3 AND 4, 5)",
    "ANY(2, OR(1, 2), AND(3, 4), 5)",
  ]) {
    for (const [selection, expected] of [
      [["1", "2"], false],
      [["1", "3"], false],
      [["3", "4"], false],
      [["2", "3", "4"], true],
      [["1", "5"], true],
      [["3", "4", "5"], true],
    ]) {
      assert.deepEqual(checkAnswerLogic(expression, parts, selection), {
        fulfilled: expected,
        issues: [],
      });
    }
  }
});

test("question forms and the saved preview accept grouped options with UUIDs", () => {
  const ids = parts.map(() => crypto.randomUUID());
  const [a, b, c, d, e] = ids;
  const expression = `ANY(2, (${a} OR (${b} AND ${c})), ${d}, ${e})`;
  assert.equal(
    answerLogicError({
      answerEvaluationExpression: expression,
      answer_parts: ids.map((id) => ({ id, text: id })),
    }),
    null,
  );
  assert.equal(evaluateAnswerLogic(expression, ids, [b, c]), false);
  assert.equal(evaluateAnswerLogic(expression.toUpperCase(), ids, [b, c, d]), true);
});

test("flat expressions retain precedence and threshold behavior", () => {
  assert.equal(
    checkAnswerLogic("1 OR 2 AND ANY(2, 3, 4, 5)", parts, ["1"]).fulfilled,
    true,
  );
  assert.equal(
    checkAnswerLogic("1 OR 2 AND ANY(2, 3, 4, 5)", parts, ["2", "4"]).fulfilled,
    false,
  );
});

test("malformed groups, repeated options, and excessive thresholds cannot pass", () => {
  for (const [expression, ids] of [
    ["ANY(2, 1, 1)", ["1"]],
    ["ANY(2, (1 OR 2), OR(2, 1))", ["1", "2"]],
    ["ANY(2, (1 AND 2))", ["1", "2"]],
    ["ANY(1, (1 OR 2), )", ["1", "2"]],
    ["ANY(1, (1 AND 2)", ["1", "2"]],
    ["ANY(1, (1 OR 8), 2)", ["1", "2"]],
    ["ANY(1, (1 OR 2))", ["1", "2", "3"]],
    ["(".repeat(102) + "1" + ")".repeat(102), ["1"]],
  ]) {
    const result = checkAnswerLogic(expression, ids, ids);
    assert.equal(result.fulfilled, null, expression);
    assert.ok(result.issues.length, expression);
  }
});
