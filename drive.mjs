// Work in route distance order. Annotations can be absent or misaligned for
// snapped endpoints, so check array lengths before joining OSRM and OSM.
const mile = 1609.344;
const sum = xs => xs.reduce((a,b) => a+b,0);
const clamp = x => Math.max(0, Math.min(1,x));
const mean = xs => sum(xs)/xs.length;

export function driveSamples(route, count) {
  const leg = route.legs?.length === 1 && route.legs[0].annotation;
  const {distance, duration, nodes} = leg || {};
  const valid = distance?.length && distance.length === duration?.length &&
    distance.every(x => Number.isFinite(x) && x >= 0) &&
    duration.every(x => Number.isFinite(x) && x >= 0);
  const meters = valid && sum(distance);
  const seconds = valid && sum(duration);
  let edge = 0, start = 0, elapsed = 0;
  return Array.from({length:count}, (_,i) => {
    const fraction = i/(count-1);
    if (!meters || !seconds) return {seconds:route.duration*fraction};
    const target = fraction*meters;
    while (edge+1 < distance.length && start+distance[edge] < target) {
      start += distance[edge];
      elapsed += duration[edge++];
    }
    const t = distance[edge] ? clamp((target-start)/distance[edge]) : 0;
    const pair = nodes?.length === distance.length+1 ? nodes.slice(edge,edge+2) : [];
    return {
      seconds:route.duration*(elapsed+t*duration[edge])/seconds,
      nodes:pair.length === 2 && pair.every(n => Number.isSafeInteger(n) && n>0) && pair[0] !== pair[1] ? pair : null,
    };
  });
}

export function roadProfile(route, metrics) {
  const lines = [];
  const miles = route.distance/mile;
  if (!(miles>0)) return lines;
  const steps = route.legs?.flatMap(l => l.steps || []) || [];
  if (steps.length && steps.every(s => s.maneuver?.type)) {
    const junctions = new Set(), complex = new Set();
    let left = 0, ramps = 0, sharp = 0;
    for (const {maneuver:m,intersections} of steps) {
      if (m.type === "turn" && m.modifier?.includes("left")) left++;
      if (["merge","on ramp","off ramp","fork"].includes(m.type)) ramps++;
      if (m.modifier?.startsWith("sharp") || m.modifier === "uturn") sharp++;
      for (const j of intersections || []) {
        if (j.bearings?.length < 3 || !j.location || !j.bearings) continue;
        junctions.add(j.location.join());
        if (j.bearings.length >= 5) complex.add(j.location.join());
      }
    }
    metrics.junctions = junctions.size;
    metrics.left = left;
    metrics.ramps = ramps;
    metrics.demands = (0.25*junctions.size + complex.size + left + ramps + sharp)/Math.max(1,miles);
    lines.push(`${junctions.size} mapped junctions · ${complex.size} with 5+ arms · ${left} left turns · ${ramps} ramps, forks or merges · ${sharp} sharp turns or U-turns.`);
  }
  const a = route.legs?.[0]?.annotation;
  if (a?.distance?.length && a.duration?.length === a.distance.length) {
    let high = 0, known = 0;
    for (const [i,d] of a.distance.entries()) {
      const seconds = a.duration[i];
      if (!(seconds>0 && d>0)) continue;
      const mph = d/seconds*3600/mile;
      if (mph>110) continue;
      known += d;
      if (mph>=55) high += d;
    }
    if (known >= 0.9*route.distance) {
      metrics.fastShare = high/known;
      lines.push(`${(high/mile).toFixed(1)} mi at modeled speeds of 55+ mph (${Math.round(metrics.fastShare*100)}%). These are routing estimates, not posted limits or live speeds.`);
    }
  }
  // Measure heading changes over ~30 m spans to suppress tiny GPS bends.
  const path = route.geometry.coordinates;
  let last = path[0], heading, bends = 0, spans = 0;
  for (const p of path.slice(1)) {
    const dx = (p[0]-last[0])*Math.cos(p[1]*Math.PI/180);
    const dy = p[1]-last[1];
    if (Math.hypot(dx,dy)*111195 < 30) continue;
    const next = Math.atan2(dy,dx)*180/Math.PI;
    if (heading !== undefined) {
      const angle = Math.abs((next-heading+540)%360-180);
      if (angle>=25 && angle<70) bends++;
      spans++;
    }
    heading = next;
    last = p;
  }
  if (spans) {
    metrics.bends = bends;
    metrics.bendDensity = bends/Math.max(1,miles);
    lines.push(`${bends} heading changes of 25–70° along the path. These can include intersections.`);
  }
  return lines;
}

export function matchRoads(samples, ways) {
  return samples.map(({nodes}) => {
    if (!nodes) return null;
    const [a,b] = nodes;
    const hits = ways.filter(w => w.tags?.highway && w.nodes?.some((n,i) =>
      n===a && (w.nodes[i-1]===b || w.nodes[i+1]===b)));
    return hits.length === 1 ? hits[0].tags : null;
  });
}

export function roadTags(tags, metrics, daylight) {
  if (!tags?.length) return [];
  const matched = tags.filter(Boolean);
  if (!matched.length) return ["No exact road segment matches for posted limits or lighting."];
  const speeds = matched.flatMap(t => {
    const m = /^(\d+)(?:\s*(mph|km\/h))?$/i.exec(t.maxspeed || "");
    return m ? [Math.round(+m[1]*(m[2]?.toLowerCase()==="mph" ? 1 : 0.621371))] : [];
  });
  const known = matched.filter(t => ["yes","no"].includes(t.lit));
  const unlit = known.filter(t => t.lit==="no").length;
  const surfaces = matched.filter(t => t.surface);
  const loose = surfaces.filter(t => ["dirt","unpaved","gravel","sand","fine_gravel","ground","earth"].includes(t.surface));
  if (surfaces.length >= tags.length*0.75) metrics.loose = loose.length/surfaces.length;
  if (daylight?.length === tags.length && known.length >= tags.length*0.75) {
    metrics.darkRoad = tags.filter((t,i) => t?.lit==="no" && daylight[i]===0).length/known.length;
  }
  const roads = [...new Set(matched.map(t => t.name || t.ref).filter(Boolean))];
  return [
    `Exact map matches: ${matched.length}/${tags.length} samples. ${roads.slice(0,5).join(" · ")}`,
    speeds.length ? `Mapped speed limits: ${Math.min(...speeds)}–${Math.max(...speeds)} mph at ${speeds.length} samples.` : "Posted speed limits unavailable.",
    `Lighting mapped at ${known.length} samples (${unlit} unlit). Surface mapped at ${surfaces.length} (${loose.length} loose or unpaved).`,
  ];
}

export function forecastProfile(entries, samples, departure, metrics) {
  if (!entries?.length || entries.length !== samples.length) return [];
  const forecasts = entries.map((entry,i) => {
    const hourly = entry?.hourly;
    if (!hourly?.time?.length) return null;
    const eta = departure + samples[i].seconds*1000;
    const hour = hourly.time.findIndex(time => Math.abs(Date.parse(time+"Z")-eta)<=1800000);
    if (hour<0) return null;
    const [code,temp,visibility,gust,day,probability] = ["weather_code","temperature_2m","visibility","wind_gusts_10m","is_day","precipitation_probability"].map(k=>hourly[k]?.[hour]);
    if (![code,temp,visibility,gust,day,probability].every(Number.isFinite) ||
        visibility<0 || gust<0 || ![0,1].includes(day) || probability<0 || probability>100) return null;
    const frozen = [56,57,66,67,71,73,75,77,85,86].includes(code) || (code>=51 && temp<=32);
    const weather = code>=95 || frozen ? 1 : code>=45 ? 0.5 : 0;
    const load = Math.max(weather,clamp(1-visibility/3000),clamp((gust-20)/30),probability/200);
    return {code,temp,day,visibility,gust,probability,load,frozen,seconds:samples[i].seconds};
  });
  if (forecasts.some(x=>!x)) return ["Incomplete arrival forecast. Using current weather where available."];
  const peak = forecasts.reduce((a,b)=>a.load>=b.load?a:b);
  metrics.timeline = forecasts.map(f => ({...f,peak:f===peak && peak.load>0}));
  metrics.daylight = forecasts.map(f=>f.day);
  metrics.night = 1-mean(metrics.daylight);
  metrics.forecast = 0.6*mean(forecasts.map(f=>f.load))+0.4*peak.load;
  metrics.gust = Math.max(...forecasts.map(f=>f.gust));
  metrics.visibility = Math.min(...forecasts.map(f=>f.visibility))/mile;
  metrics.frozen = forecasts.filter(f=>f.frozen).length;
  return [
    `Leaving now · hourly forecasts near expected passage at ${samples.length} points. ${Math.round(metrics.night*100)}% after dark. Peak precipitation probability ${Math.max(...forecasts.map(f=>f.probability))}%.`,
    `Lowest visibility ${metrics.visibility.toFixed(1)} mi · peak gust ${Math.round(metrics.gust)} mph · ${metrics.frozen} samples with snow, freezing precipitation or near-freezing wet conditions.`,
    ...(peak.load>0 ? [`Highest modeled weather burden about ${Math.round(peak.seconds/60)} min into the drive.`] : []),
  ];
}
