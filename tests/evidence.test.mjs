import test from "node:test";
import assert from "node:assert/strict";
import {rank, localRecords, insideArea, loadCrashes} from "../evidence.mjs";

const rows = [{crashes:1, offenses:10, duration:12}, {crashes:3, offenses:2, duration:10}];
test("preferences change the winner without altering input", () => {
  assert.equal(rank(rows,"history").winner,0);
  assert.equal(rank(rows,"offenses").winner,1);
  assert.equal(rank(rows,"duration").winner,1);
  // With similar scores, the 10-second trip beats the 12-second trip.
  assert.equal(rank(rows,"balanced").winner,1);
});
test("missing data, ties and single routes do not win history", () => {
  assert.equal(rank([rows[0],{crashes:0}],"history").winner,null);
  assert.equal(rank([rows[0],rows[0]],"history").winner,null);
  assert.equal(rank([rows[0]],"history").winner,null);
  assert.equal(rank([{weather:1,alerts:1},{weather:10,alerts:0}],"weather").winner,1);
});
test("city boundary excludes mixed routes", () => {
  const boundary = {features:[{geometry:{type:"Polygon", coordinates:[[[0,0],[2,0],[2,2],[0,2],[0,0]]]}}]};
  assert.ok(insideArea([[1,1]],boundary));
  assert.ok(!insideArea([[1,1],[3,1]],boundary));
});
test("distinguishes unavailable, redacted and stale data from zero nearby", () => {
  const row = {offense_date:new Date().toISOString(), latitude:47.61, longitude:-122.33};
  const check = rows => localRecords(rows,"offenses",{nearPoint:()=>false},true).value;
  assert.equal(check([row]),0);
  assert.equal(check([{...row,longitude:"REDACTED"}]),null);
  assert.equal(check([{...row,offense_date:new Date(Date.now()-10*86400000).toISOString()}]),null);
  assert.equal(check(Array(10001).fill(row)),null);
});
test("incomplete collision responses cannot produce rankings", async () => {
  await assert.rejects(loadCrashes(async()=>({features:[],exceededTransferLimit:true})));
});

import { safetyScores } from "../evidence.mjs";

test("safety scores decrease as recorded signals increase and stay bounded", () => {
  const clear = {crashes:0, offenses:0, weather:0, alerts:0, hazards:0};
  const high = Object.fromEntries(Object.keys(clear).map(k => [k, 1e8]));
  assert.deepEqual(safetyScores([clear, high]).scores, [10,1]);
  for (const key of Object.keys(clear)) {
    assert.ok(safetyScores([{...clear,[key]:10}]).scores[0] < 10);
  }
});

test("scores share coverage and never interpret missing history as zero", () => {
  const result = safetyScores([{crashes:0,weather:0},{crashes:null,weather:0}]);
  assert.deepEqual(result.used, ["weather"]);
  assert.equal(result.scores[0],result.scores[1]);
  assert.ok(result.scores[0] < 10);
  assert.deepEqual(safetyScores([{}]).scores,[null]);
});

import { scoreReason } from "../evidence.mjs";
test("missing local history explains repeated 7.8 scores", () => {
  const signals = {weather:0,hazards:0,alerts:0};
  const result = safetyScores([signals,signals]);
  assert.deepEqual(result.raw,[7.75,7.75]);
  assert.deepEqual(result.scores,[7.8,7.8]);
  assert.match(scoreReason(result,0),/identical/);
  assert.equal(result.breakdowns[0][0].deduction,1.6875);
});
test("explains both rounding and offsetting penalties", () => {
  const rounded = safetyScores([{offenses:100},{offenses:101}]);
  assert.match(scoreReason(rounded,0),/round/);
  const equal = safetyScores([{weather:6,hazards:0},{weather:0,hazards:2}]);
  assert.match(scoreReason(equal,1),/same total/);
});
