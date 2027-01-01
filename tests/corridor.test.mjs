import test from "node:test";
import assert from "node:assert/strict";
import { routeCorridor as corridor } from "../corridor.mjs";
const bounds = [-122.46, 47.48, -122.22, 47.75];
const path = corridor([[-123, 47.6], [-122, 47.6], [-122.3, 47.7]], 150, bounds);

test("matches between distant vertices and respects the radius", () => {
  assert.ok(path.nearPoint([-122.35, 47.6013]));
  assert.ok(!path.nearPoint([-122.35, 47.6014]));
  assert.ok(path.nearGeometry({type:"Point", coordinates:[-122.3,47.7]}));
});

test("detects crossing lines without connecting separate parts", () => {
  const a = [-122.35, 47.59], b = [-122.35, 47.61];
  assert.ok(path.nearGeometry({type:"LineString", coordinates:[a,b]}));
  assert.ok(!path.nearGeometry({type:"MultiLineString", coordinates:[[a,a],[b,b]]}));
  assert.ok(!path.nearGeometry({type:"LineString", coordinates:[a,null,b]}));
});

test("handles repeated route vertices and skips distant routes", () => {
  const p = [-122.35,47.6];
  assert.ok(corridor([p,p],150,bounds).nearPoint([-122.349,47.6]));
  assert.equal(corridor([[0,0],[1,1]],150,bounds),null);
});
