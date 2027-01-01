const crashURL = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Collisions_All_Years_(ACTIVE)/FeatureServer/0/query";
export const boundaryURL = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Seattle_Area_Polygon/FeatureServer/0/query?where=1%3D1&outSR=4326&maxAllowableOffset=0.0001&f=geojson";
const day = 86400000;

export async function loadCrashes(fetchJSON) {
  const since = new Date(Date.now() - 90 * day).toISOString().slice(0, 10);
  const query = new URLSearchParams({
    where: "INCDATE >= TIMESTAMP '" + since + " 00:00:00'",
    outFields: "INCDATE,MAXSEVERITYCODE", orderByFields: "INCDATE DESC,OBJECTID",
    resultRecordCount: 2000, outSR: 4326, f: "json",
  });
  const result = await fetchJSON(crashURL + "?" + query);
  if (!Array.isArray(result.features) || result.exceededTransferLimit) throw Error("Incomplete crash history");
  return result.features;
}

function inRing([x,y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a,b] = ring[i], [c,d] = ring[j];
    if ((b > y) !== (d > y) && x < a + (y-b)*(c-a)/(d-b)) inside = !inside;
  }
  return inside;
}

export function insideArea(path, boundary) {
  const area = boundary?.features?.[0]?.geometry;
  if (area?.type !== "Polygon" || !area.coordinates?.length) return false;
  const [outer, ...holes] = area.coordinates;
  return path.every(p => inRing(p, outer) && !holes.some(h => inRing(p,h)));
}

export function localRecords(rows, kind, corridor, covered, bounds = [-122.46,47.48,-122.22,47.75]) {
  const crash = kind === "crashes";
  const label = crash ? "Crashes · 90 days" : "Police offense records · 30 days";
  if (!Array.isArray(rows) || !rows.length || !corridor) return {text: label + " · unavailable"};
  let usable = 0, count = 0, severe = 0, latest = 0;
  const categories = new Map();
  for (const row of rows) {
    const date = crash ? row?.attributes?.INCDATE : Date.parse(row?.offense_date);
    if (!Number.isFinite(date) || date > Date.now()+day || date < Date.now()-(crash ? 91 : 31)*day) continue;
    const x = crash ? row.geometry?.x : Number(row.longitude);
    const y = crash ? row.geometry?.y : Number(row.latitude);
    if (!(x >= bounds[0] && x <= bounds[2] && y >= bounds[1] && y <= bounds[3])) continue;
    usable++;
    latest = Math.max(latest, date);
    if (!corridor.nearPoint([x,y])) continue;
    count++;
    if (crash && ["2b","3"].includes(String(row.attributes.MAXSEVERITYCODE).toLowerCase())) severe++;
    if (!crash && row.offense_category) categories.set(row.offense_category, (categories.get(row.offense_category)||0)+1);
  }
  const reason = !usable ? "no usable locations" : !covered ? "city coverage unconfirmed" :
    !crash && rows.length >= 10001 ? "partial feed" :
    Date.now()-latest > (crash ? 30 : 7)*day ? "stale feed" : "";
  const detail = crash ? severe + " serious or fatal" :
    [...categories].sort((a,b) => b[1]-a[1]).slice(0,3).map(([name,n]) => name+" "+n).join(", ");
  return {
    value: reason ? null : count,
    severe: reason ? null : severe,
    text: label + " · " + (usable ? count + " nearby" + (detail ? " ("+detail+")" : "") : "unavailable") +
      ". Citywide records used: " + usable + "/" + rows.length + (reason ? " · excluded: "+reason : ""),
  };
}

export const modes = {
  history: {crashes: 3, offenses: 1},
  balanced: {},
  crashes: {crashes: 1}, offenses: {offenses: 1},
  weather: {alerts: 2, weather: 1},
  turns: {turns: 1}, duration: {duration: 1}, distance: {distance: 1},
};
export const names = {alertLoad:"severity-weighted alerts", forecast:"arrival forecast", crashes:"crashes", offenses:"offense records", alerts:"alerts", weather:"adverse weather samples",
  hazards:"mapped hazards", duration:"time", distance:"distance", turns:"turns and merges"};

export function rank(rows, mode) {
  let weights = modes[mode];
  // The default preference uses the same full model as the route cards.
  if (mode === "balanced") {
    const safety = safetyScores(rows);
    const longest = Math.max(1,...rows.map(r=>r.duration));
    const costs = rows.map((r,i) => 0.75*((10-(safety.raw[i] ?? 5.5))/9)+0.25*r.duration/longest);
    const best = Math.min(...costs);
    const tied = rows.map((_,i)=>i).filter(i=>Math.abs(costs[i]-best)<1e-8);
    return {keys:[],missing:safety.missing,tied,winner:rows.length>1 && tied.length===1 ? tied[0] : null};
  }
  if (mode==="weather") {
    weights = {
      [rows.every(r=>Number.isFinite(r.alertLoad)) ? "alertLoad" : "alerts"]:2,
      [rows.every(r=>Number.isFinite(r.forecast)) ? "forecast" : "weather"]:1,
    };
  }
  const keys = Object.keys(weights).filter(k => rows.every(row => Number.isFinite(row[k])));
  const missing = Object.keys(weights).filter(k => !keys.includes(k));
  const scores = rows.map(() => 0);
  for (const key of keys) {
    const max = Math.max(...rows.map(row => row[key]));
    if (max) rows.forEach((row,i) => scores[i] += weights[key]*row[key]/max);
  }
  const best = Math.min(...scores);
  const winners = rows.map((_,i) => i).filter(i => Math.abs(scores[i]-best)<1e-8);
  const eligible = rows.length > 1 && keys.length && !missing.length;
  return {keys, weights, missing, tied: eligible ? winners : [], winner: eligible && winners.length === 1 ? winners[0] : null};
}

// Experimental display scale. Missing factors stay at the midpoint so a
// failed request never counts as evidence of zero incidents.
const safetyFactors = {
  crashes: [3, 10],
  offenses: [1, 50],
  alerts: [2, 1],
  weather: [1, 6],
  hazards: [1, 2],
};

// Additional signals enter only when every alternative has comparable data.
// [weight, half-penalty scale, display label]
const optional = {
  demands: [1.2, 2, "junction and maneuver load / mi"],
  bendDensity: [0.6, 3, "heading changes / mi"],
  fastShare: [0.5, 0.5, "modeled high-speed fraction"],
  night: [0.6, 0.5, "after-dark sample fraction"],
  darkRoad: [0.7, 0.25, "unlit night fraction"],
  loose: [0.6, 0.25, "loose surface fraction"],
  workZones: [1, 2, "active work zones"],
};
const valid = n => Number.isFinite(n) && n >= 0;

export function safetyScores(rows) {
  const all = key => rows.every(row => valid(row[key]));
  const forecast = all("forecast");
  const factors = {...safetyFactors};
  if (forecast) factors.weather = [1.5,0.4];
  for (const [key, spec] of Object.entries(optional)) {
    if (all(key)) factors[key] = spec;
  }
  const used = Object.keys(factors).filter(k => k==="weather" && forecast || all(k));
  const missing = Object.keys(factors).filter(k => !used.includes(k));
  const omitted = Object.keys(optional).filter(k => !all(k)).map(k=>optional[k][2]);
  const total = Object.values(factors).reduce((n,[weight])=>n+weight,0);
  const breakdowns = rows.map(row => Object.entries(factors).map(([key,[weight,base,title]]) => {
    const scale = key === "crashes" && row.fatalOnly ? 1 : base;
    const shared = used.includes(key);
    let count = row[key], label = title || names[key], detail = "";
    if (key === "weather" && forecast) {
      count = row.forecast;
      label = "forecast burden (0–1)";
      detail = "60% average + 40% peak across expected passage times";
    }
    if (key === "alerts" && all("alertLoad")) {
      count = row.alertLoad;
      label = "severity-weighted alerts";
      detail = row.alerts+" distinct alerts";
    }
    if (shared && (key === "crashes" || key === "offenses") && row.distance>0) {
      const miles = row.distance/1609.344;
      const extra = key !== "crashes" ? 0 : row.fatalOnly ? (row.extraDeaths||0)*0.5 : (row.severe||0);
      label = key==="offenses" ? "offense exposure" : row.fatalOnly ? "fatal crash exposure" : "crash exposure";
      detail = count+" nearby · "+(count/miles).toFixed(2)+"/mi · severity adjustment "+extra;
      // Blend the trip total with a five-mile equivalent. Floor short trips
      // at one mile to avoid extreme rates around a single intersection.
      count = (count+extra)*(0.6 + 0.4*5/Math.max(1,miles));
    }
    const fraction = shared ? count/(count+scale) : 0.5;
    return {key,count,shared,scale,weight,label,detail,deduction:9*weight*fraction/total};
  }));
  const raw = breakdowns.map(parts => used.length
    ? 10 - parts.reduce((sum,part) => sum + part.deduction, 0) : null);
  const scores = raw.map(value => value === null ? null : Math.round(value*10)/10);
  const uncertainty = missing.reduce((n,key)=>n+4.5*factors[key][0]/total,0);
  return {scores,used,missing,breakdowns,raw,total,omitted,uncertainty};
}

export function scoreReason(result, index) {
  const {scores, raw, breakdowns} = result;
  if (scores[index] === null) return "No shared scoring data. Missing reports cannot establish safety.";
  const parts = breakdowns[index];
  const tied = scores.map((_,i) => i).filter(i => i !== index && scores[i] === scores[index]);
  if (tied.length) {
    const peers = tied.map(i => i+1).join(", ");
    const prefix = (tied.length === 1 ? "Matches Route " : "Matches routes ") + peers + ". ";
    if (tied.every(i => parts.every((p,j) => !p.shared ||
      p.deduction === breakdowns[i][j].deduction))) {
      return prefix + "All shared factors are identical.";
    }
    if (tied.some(i => Math.abs(raw[i]-raw[index]) > 1e-9)) {
      return prefix + "Different totals round to the same tenth.";
    }
    return prefix + "Different deductions add up to the same total.";
  }
  const largest = parts.filter(p => p.shared && p.deduction > 0)
    .sort((a,b) => b.deduction-a.deduction)[0];
  return largest ? "Largest observed deduction: "+largest.label+" (−"+largest.deduction.toFixed(2)+")."
    : "No warning signs counted in the available factors.";
}

// Positive deltas mean fewer points deducted on the selected route.
export function differences(result, index, against) {
  return result.breakdowns[index].map((part,i) => ({
    label:part.label,
    delta:result.breakdowns[against][i].deduction-part.deduction,
  })).filter(change=>Math.abs(change.delta)>1e-9)
    .sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
}
