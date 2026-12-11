import test from "node:test";
import assert from "node:assert/strict";
import { lineAmount, totals, transitions } from "../packages/domain";
import { draft } from "../packages/contracts";
test("AC-03/05: centavos, arredondamento half-up e limites", () => {
  assert.equal(lineAmount(500, 45), 23);
  assert.deepEqual(
    totals(
      [
        { quantity: 1000, price: 15000 },
        { quantity: 2000, price: 4500 },
      ],
      1000,
    ),
    { subtotal: 24000, discount: 1000, total: 23000 },
  );
  for (const fn of [
    () => lineAmount(0, 10),
    () => totals([], 1),
    () => totals([], -1),
    () => lineAmount(1, -1),
  ])
    assert.throws(fn);
  assert.equal(draft.safeParse({ total: 0 }).success, false);
});
test("AC-08: estados terminais são imutáveis", () => {
  assert.deepEqual(transitions.concluida, []);
  assert.deepEqual(transitions.cancelada, []);
});
