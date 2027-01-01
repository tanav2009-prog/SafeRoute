import test from "node:test";
import assert from "node:assert/strict";
import {placeRequest,placeSuggestions} from "../places.mjs";
const countries = new Set(["us"]);
const center = {lat:33.75,lng:-84.39};
const meters = (a,b)=>Math.abs(a.lat-b.lat)*111195;
const feature = (lat,countrycode="US")=>({
  properties:{name:"Starbucks",city:"Atlanta",countrycode,osm_key:"amenity"},
  geometry:{coordinates:[-84.39,lat]},
});
test("prefix suggestions sort nearby branches, filter non-US and keep distinct locations",()=>{
  const q = placeRequest("starb",center,countries);
  const results = placeSuggestions([feature(33.78),feature(33.751),feature(33.75101),feature(33.75,"CA")],q,center,countries,meters);
  assert.equal(results.length,2);
  assert.ok(results[0].distance<results[1].distance);
  assert.notEqual(results[0].label,results[1].label);
  assert.ok(results[0].business);
});
test("categories use nearby lookup only with a known center",()=>{
  const q=placeRequest("coffee near me",center,countries);
  assert.equal(q.params.get("osm_tag"),"amenity:cafe");
  assert.equal(q.params.get("lat"),"33.7500");
  assert.equal(placeRequest("Coffee",null,countries).category,false);
  assert.equal(placeRequest("Coffee Atlanta",center,countries).category,false);
});
test("city-qualified results preserve provider ordering",()=>{
  const q=placeRequest("Starbucks Decatur",center,countries);
  const results=placeSuggestions([feature(33.81),feature(33.76)],q,center,countries,meters);
  assert.equal(results[0].point.lat,33.81);
});
