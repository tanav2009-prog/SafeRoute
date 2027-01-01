import { routeCorridor } from "./corridor.mjs";
import { insideArea, localRecords } from "./evidence.mjs";

const region = [-90,24,-75,37];
const atlanta = [-84.6,33.5,-84.2,33.95];
const police = "https://services3.arcgis.com/Et5Qfajgiyosiw4d/arcgis/rest/services/OpenDataWebsite_Crime_view/FeatureServer/0/query";
const limits = "https://services3.arcgis.com/Et5Qfajgiyosiw4d/arcgis/rest/services/Atlanta_City_Limits/FeatureServer/0/query?where=1%3D1&outSR=4326&maxAllowableOffset=0.0001&f=geojson";

function within(path, [west,south,east,north]) {
  return path.every(([x,y]) => x >= west && x <= east && y >= south && y <= north);
}

export async function loadAtlanta(get) {
  const now = Date.now();
  const timestamp = ms => new Date(ms).toISOString().slice(0,19).replace("T"," ");
  const query = new URLSearchParams({
    where: `ReportDate >= TIMESTAMP '${timestamp(now-30*86400000)}' AND ReportDate <= TIMESTAMP '${timestamp(now)}'`,
    outFields:"OBJECTID,ReportDate,Crime_Against", orderByFields:"OBJECTID",
    resultRecordCount:2000, outSR:4326, f:"json",
  });
  const rows = new Map();
  for (let page = 0; page < 5; page++) {
    query.set("resultOffset",String(rows.size));
    const data = await get(police+"?"+query, {}, 10000);
    if (!Array.isArray(data.features)) throw Error("Atlanta feed unavailable");
    for (const {attributes, geometry} of data.features) {
      const id = attributes.OBJECTID;
      if (id == null || rows.has(id)) throw Error("Inconsistent police data");
      rows.set(id, {
        longitude:geometry?.x, latitude:geometry?.y,
        offense_date:new Date(attributes.ReportDate).toISOString(),
        offense_category:attributes.Crime_Against,
      });
    }
    if (!data.exceededTransferLimit) return [...rows.values()];
  }
  throw Error("Incomplete Atlanta feed");
}

export async function loadSoutheast(routes, get) {
  const paths = routes.map(r => r.geometry.coordinates);
  const regional = paths.every(path => within(path,region));
  const city = paths.every(path => within(path,atlanta));
  const [fatal, boundary, reports] = await Promise.allSettled([
    regional ? get("./data/fars-2023-24.json") : null,
    city ? get(limits) : null,
    city ? loadAtlanta(get) : null,
  ]);
  return {regional, city, points:fatal.value, boundary:boundary.value, reports:reports.value};
}

export function southeastLines(path, data, metrics, radius) {
  if (!data?.regional) return ["No shared crash or police coverage for this trip."];
  const corridor = routeCorridor(path,radius,region);
  const lines = [];
  if (data.points?.length && corridor) {
    const crashes = data.points.filter(corridor.nearPoint);
    metrics.crashes = crashes.length;
    const roads = new Map();
    let deaths = 0, dark = 0, intersections = 0, rain = 0, recent = 0;
    for (const [,,year,fatalities,road,light,junction,weather] of crashes) {
      deaths += fatalities;
      if (light.startsWith("Dark")) dark++;
      if (junction.startsWith("Intersection")) intersections++;
      if (weather === "Rain") rain++;
      if (year === 2024) recent++;
      if (road) roads.set(road,(roads.get(road)||0)+1);
    }
    metrics.deaths = deaths;
    metrics.extraDeaths = deaths-crashes.length;
    if (crashes.length) {
      lines.push(`${deaths} fatalities · ${recent} crashes in 2024 and ${crashes.length-recent} in 2023. ${dark} in darkness, ${intersections} at or near intersections, ${rain} in rain.`);
      const streets = [...roads].sort((a,b)=>b[1]-a[1]).slice(0,3);
      if (streets.length) lines.push("Nearby crash roads (may include adjacent streets): "+streets.map(([road,n])=>road+" ("+n+")").join(", "));
    }
    metrics.fatalOnly = true;
    lines.unshift(`Fatal crashes nearby · ${metrics.crashes} · NHTSA 2023–2024. Nonfatal crashes excluded.`);
  } else lines.push("Southeast fatal crash history unavailable.");
  if (data.city && corridor && insideArea(path,data.boundary)) {
    const result = localRecords(data.reports,"offenses",corridor,true,atlanta);
    metrics.offenses = result.value;
    lines.push("Atlanta · "+result.text.replace("offense records", "records by report date"));
  } else lines.push("Police history requires a route within the verified Atlanta reporting area.");
  return lines;
}
