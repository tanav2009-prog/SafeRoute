import test from "node:test";
import assert from "node:assert/strict";
import {createBookmarks} from "../bookmarks.mjs";

function memory() {
  const values = new Map();
  return ()=>({getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)});
}
const point = {lat:33.75,lng:-84.39,approximate:true};
test("multiword bookmarks persist through reload and resolve locally",()=>{
  const storage=memory();
  createBookmarks(storage).save("  Daily    Eats ","Cafe, Atlanta",point);
  const next=createBookmarks(storage);
  assert.deepEqual(next.find("DAILY eats").point,point);
  assert.equal(next.matches("dai")[0].name,"Daily Eats");
  assert.equal(next.find("daily"),undefined);
  assert.throws(()=>next.save("daily eats","Other",point),/already saved/);
  next.remove("DAILY EATS");
  assert.equal(createBookmarks(storage).find("Daily Eats"),undefined);
});
test("saving snapshots coordinates and rejects invalid input",()=>{
  const store=createBookmarks(memory());
  const fix={...point};
  store.save("Home","Nearby address",fix);
  fix.lat=37;
  assert.deepEqual(store.find("home").point,point);
  assert.throws(()=>store.save("  ","Address",point));
  assert.throws(()=>store.save("Work","Address",{lat:91,lng:10}));
});
test("storage failure does not report a successful save",()=>{
  const store=createBookmarks(()=>({getItem:()=>null,setItem:()=>{throw Error();}}));
  assert.throws(()=>store.save("Home","Example",point),/Could not save/);
  assert.equal(store.find("home"),undefined);
});
