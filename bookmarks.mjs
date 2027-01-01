const storageKey = "saferoute-bookmarks-v1";
const clean = name => name.trim().replace(/\s+/g," ");
const key = name => clean(name).toLowerCase();

function valid({name,label,point} = {}) {
  return typeof name==="string" && clean(name).length>0 && clean(name).length<=60 &&
    typeof label==="string" && Boolean(label.trim()) &&
    Number.isFinite(point?.lat) && Math.abs(point.lat)<=90 &&
    Number.isFinite(point?.lng) && Math.abs(point.lng)<=180;
}

export function createBookmarks(storage = () => window.localStorage) {
  let entries = [];
  function read() {
    const saved = JSON.parse(storage().getItem(storageKey) || "[]");
    if (!Array.isArray(saved) || !saved.every(item=>item && valid(item))) throw Error();
    return saved;
  }
  try { entries = read(); } catch { /* Search remains usable without storage. */ }

  function change(update) {
    let saved;
    try { saved = read(); } catch { throw Error("Cannot read bookmarks in this browser."); }
    const next = update(saved);
    try { storage().setItem(storageKey,JSON.stringify(next)); }
    catch { throw Error("Could not save changes. Check your browser storage settings."); }
    entries = next;
  }

  return {
    find: name => entries.find(item=>key(item.name)===key(name)),
    matches: prefix => entries.filter(item=>key(item.name).startsWith(key(prefix)))
      .sort((a,b)=>a.name.localeCompare(b.name)),
    save(name,label,point) {
      const entry = {name:clean(name),label,point:{lat:point?.lat,lng:point?.lng,approximate:Boolean(point?.approximate)}};
      if (!valid(entry)) throw Error("Choose a location and enter a bookmark name.");
      change(saved=>{
        if (saved.some(item=>key(item.name)===key(name))) throw Error("That name is already saved. Pick another name.");
        return [...saved,entry];
      });
    },
    remove(name) {
      change(saved=>saved.filter(item=>key(item.name)!==key(name)));
    },
  };
}
