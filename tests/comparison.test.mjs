import test from "node:test";
import assert from "node:assert/strict";
import { fastestIndex, compareRoute } from "../comparison.mjs";

test("compares a shorter alternative with the fastest route", () => {
  const routes = [{duration:420,distance:1609}, {duration:300,distance:3218}];
  const best = fastestIndex(routes);
  assert.equal(best, 1);
  assert.equal(compareRoute(routes, 0, best, [0,1]),
    "Compared with Route 2: 2 min longer, 1.0 mi shorter, 1 fewer sampled hazard.");
});

test("handles ties without inferring missing hazard counts", () => {
  const routes = Array(2).fill({duration:300,distance:100});
  assert.equal(fastestIndex(routes), 0);
  assert.equal(compareRoute(routes, 1, 0, null),
    "Compared with Route 1: same estimated time, similar distance.");
});

import { scoreChoice } from "../comparison.mjs";
test("extra time includes the exact limit and excludes slower routes", () => {
  const routes = [601,600,300].map(duration => ({duration}));
  assert.equal(scoreChoice(routes,[9,8,7],5).winner,1);
  assert.equal(scoreChoice(routes,[9,8,7],10).winner,0);
  assert.deepEqual(scoreChoice(routes,[9,9,7],10).tied,[0,1]);
  assert.deepEqual(scoreChoice(routes,[null,null,null],10).eligible,[]);
});
