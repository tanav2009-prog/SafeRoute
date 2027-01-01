import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loadAtlanta,loadSoutheast,southeastLines} from "../southeast.mjs";
import {safetyScores} from "../evidence.mjs";

const points = JSON.parse(readFileSync(new URL("../data/fars-2023-24.json",import.meta.url)));
const routes = coordinates => [{geometry:{coordinates}}];

test("Georgia and neighboring states have bundled fatal crash records", async () => {
  for (const [x,y] of [[-84.39,33.75],[-86.8,33.52],[-81.65,30.33],[-80.84,35.23],[-81.03,34],[-86.78,36.16]]) {
    assert.ok(points.some(([a,b]) => Math.abs(a-x)<0.1 && Math.abs(b-y)<0.1));
  }
  const path = [[-84.39,33.75],[-84.39,33.79],[-86.8,33.52]];
  const data = await loadSoutheast(routes(path), async url => {
    assert.equal(url,"./data/fars-2023-24.json");
    return points;
  });
  const metrics = {};
  southeastLines(path,data,metrics,150);
  assert.ok(metrics.crashes >= 5);
  assert.ok(safetyScores([metrics]).missing.includes("offenses"));
});

test("Atlanta limits and fresh police locations gate offense scores", () => {
  const path = [[-84.39,33.75],[-84.39,33.79]];
  const boundary = {features:[{geometry:{type:"Polygon",coordinates:[
    [[-84.4,33.7],[-84.3,33.7],[-84.3,33.8],[-84.4,33.8],[-84.4,33.7]]
  ]}}]};
  const reports = [{longitude:-84.39,latitude:33.77,offense_date:new Date().toISOString()}];
  const metrics = {};
  southeastLines(path,{regional:true,city:true,boundary,reports},metrics,150);
  assert.equal(metrics.offenses,1);
  assert.equal(metrics.crashes,undefined);
  const outside = {};
  southeastLines([...path,[-84.45,33.78]],{regional:true,city:true,boundary,reports},outside,150);
  assert.equal(outside.offenses,undefined);
});

test("police feed pagination rejects duplicate pages", async () => {
  const feature = {attributes:{OBJECTID:1,ReportDate:Date.now()}};
  await assert.rejects(loadAtlanta(async()=>({features:[feature],exceededTransferLimit:true})));
});

test("routes leaving the region do not score partial coverage",async()=>{
  const data = await loadSoutheast(routes([[-84,33],[-95,34]]),async()=>points);
  assert.equal(data.regional,false);
});
