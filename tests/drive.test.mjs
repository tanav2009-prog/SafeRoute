import test from "node:test";
import assert from "node:assert/strict";
import {driveSamples,matchRoads,roadTags,roadProfile,forecastProfile} from "../drive.mjs";
import {differences,rank,safetyScores} from "../evidence.mjs";

const route = {
  duration:100,distance:2000,
  geometry:{coordinates:[[0,0],[0.01,0],[0.02,0.01]]},
  legs:[{annotation:{duration:[80,20],distance:[1000,1000],nodes:[1,2,3]},
    steps:[{maneuver:{type:"turn",modifier:"left"},intersections:[{bearings:[0,90,180],location:[0,0]}]}]}],
};
test("arrival times use cumulative segment durations and gracefully fall back",()=>{
  assert.deepEqual(driveSamples(route,3).map(s=>s.seconds),[0,80,100]);
  assert.deepEqual(driveSamples({duration:100},3).map(s=>s.seconds),[0,50,100]);
});
test("only consecutive route nodes on one unambiguous road match",()=>{
  const road = {tags:{highway:"primary",maxspeed:"55 mph",lit:"no",surface:"gravel"},nodes:[2,1]};
  const samples = [{nodes:[1,2]},{nodes:[1,3]}];
  assert.deepEqual(matchRoads(samples,[road]),[road.tags,null]);
  assert.equal(matchRoads(samples,[road,road])[0],null);
  const m = {};
  roadTags([road.tags,null],m,[0,0]);
  assert.equal(m.darkRoad,undefined);
  roadTags([road.tags,road.tags],m,[0,1]);
  assert.equal(m.darkRoad,0.5);
  assert.equal(m.loose,1);
});
test("road profile counts intersections and bends without calling speeds limits",()=>{
  const m = {};
  roadProfile(route,m);
  assert.equal(m.junctions,1);
  assert.equal(m.left,1);
  assert.equal(m.bends,1);
  assert.equal(m.fastShare,undefined); // Second edge has an implausible modeled speed.
});
const entry = {hourly:{
  time:["2026-01-01T10:00","2026-01-01T11:00"],weather_code:[0,71],
  temperature_2m:[42,29],visibility:[10000,400],wind_gusts_10m:[10,42],is_day:[0,1],
  precipitation_probability:[0,90],
}};
test("forecast combines peak and mean and rejects missing or distant hours",()=>{
  const m = {}, start=Date.parse("2026-01-01T10:00Z");
  forecastProfile([entry,entry],[{seconds:0},{seconds:3600}],start,m);
  assert.equal(m.night,0.5);
  assert.equal(m.frozen,1);
  assert.equal(m.forecast,0.7);
  assert.equal(m.timeline[1].peak,true);
  assert.equal(m.timeline[1].seconds,3600);
  assert.equal(m.gust,42);
  const missing = {};
  forecastProfile([entry],[{seconds:7200}],start,missing);
  assert.equal(missing.forecast,undefined);
});
test("severity and per-mile rates influence deductions with identical crash counts",()=>{
  const a={crashes:2,distance:1609.344};
  const score = safetyScores([a,{...a,severe:1},{...a,distance:16093.44}]);
  assert.ok(score.raw[1]<score.raw[0] && score.raw[2]>score.raw[0]);
  assert.ok(differences(score,0,1)[0].delta>0);
});
test("missing optional inputs excluded, forecast replaces weather across all alternatives",()=>{
  const a={weather:0,forecast:0,alerts:0,night:0,loose:1};
  const b={weather:0,forecast:1,alerts:0,night:1};
  const result=safetyScores([a,b]);
  assert.ok(result.raw[0]>result.raw[1]);
  assert.ok(!result.used.includes("loose"));
  assert.equal(rank([a,b],"weather").winner,0);
  assert.equal(rank([{...a,duration:101},{...b,duration:100}],"balanced").winner,0);
  assert.equal(safetyScores([a,{weather:0,alerts:0}]).raw[0],safetyScores([a,{weather:0,alerts:0}]).raw[1]);
});
