const categories = new Map([
  ["coffee","amenity:cafe"], ["coffee shop","amenity:cafe"], ["cafe","amenity:cafe"],
  ["gas","amenity:fuel"], ["gas station","amenity:fuel"], ["fuel","amenity:fuel"],
  ["pharmacy","amenity:pharmacy"], ["hospital","amenity:hospital"],
  ["groceries","shop:supermarket"], ["grocery store","shop:supermarket"],
  ["food","amenity:restaurant"], ["restaurant","amenity:restaurant"],
  ["parking","amenity:parking"], ["hotel","tourism:hotel"],
  ["ev charging","amenity:charging_station"], ["atm","amenity:atm"],
]);
const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g,"");

export function placeRequest(query, anchor, countries) {
  const term = anchor ? query.replace(/\s+near me$/i,"").trim() : query;
  const tag = anchor && categories.get(term.toLowerCase());
  const params = new URLSearchParams({limit:"18"});
  if (anchor) {
    params.set("lat",anchor.lat.toFixed(4));
    params.set("lon",anchor.lng.toFixed(4));
  }
  if (tag) {
    params.set("osm_tag",tag);
    params.set("radius","20");
  } else {
    params.set("q",term);
    if (anchor) params.set("zoom","14");
    countries.forEach(c => params.append("countrycode",c.toUpperCase()));
  }
  return {params,category:Boolean(tag),term};
}

export function placeSuggestions(features, request, anchor, countries, meters) {
  const matches = [];
  const term = normalize(request.term);
  for (const feature of features) {
    const p = feature?.properties || {};
    const xy = feature?.geometry?.coordinates;
    if (!countries.has(String(p.countrycode).toLowerCase()) ||
        !Number.isFinite(xy?.[0]) || !Number.isFinite(xy?.[1])) continue;
    const name = p.name || (p.type==="postcode" && p.postcode) || (request.category ? p.osm_value?.replaceAll("_"," ") : "");
    if (!name) continue;
    const point = {lat:xy[1],lng:xy[0]};
    const distance = anchor ? meters(anchor,point)/1609.344 : null;
    const street = [p.housenumber,p.street].filter(Boolean).join(" ");
    const address = [...new Set([street,p.city || p.locality || p.county,p.state,p.postcode])]
      .filter(s=>s && s!==name).join(", ");
    const label = [name,address].filter(Boolean).join(", ");
    const business = ["amenity","shop","tourism","office","leisure","craft","healthcare"].includes(p.osm_key);
    const relevance = request.category ? 0 : normalize(name)===term ? 0 :
      normalize(name).startsWith(term) ? 1 : 2;
    matches.push({label,name,address,point,distance,business,relevance});
  }
  // Keep the provider's ordering for city-qualified queries and nationwide matches.
  if (anchor) matches.sort((a,b)=>a.relevance-b.relevance ||
    (a.relevance===2 ? 0 : a.distance-b.distance));
  const unique = [];
  for (const item of matches) {
    if (unique.some(other=>normalize(other.name)===normalize(item.name) &&
        meters(other.point,item.point)<30)) continue;
    unique.push(item);
  }
  const labels = unique.map(item=>item.label);
  for (const item of unique) {
    if (labels.indexOf(item.label)!==labels.lastIndexOf(item.label)) {
      const suffix = [item.point.lat,item.point.lng].map(n=>n.toFixed(5)).join(", ");
      item.label += " ("+suffix+")";
      item.address += " · "+suffix;
    }
  }
  return unique.slice(0,8);
}
