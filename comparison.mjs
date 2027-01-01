export function fastestIndex(routes) {
  return routes.reduce((best, route, index) =>
    route.duration < routes[best].duration ? index : best, 0);
}

export function compareRoute(routes, index, fastest, counts) {
  const seconds = routes[index].duration - routes[fastest].duration;
  const miles = (routes[index].distance - routes[fastest].distance) / 1609.344;
  const differences = [
    seconds === 0 ? "same estimated time" : seconds < 60 ? "under 1 min longer" :
      `${Math.round(seconds / 60)} min longer`,
    Math.abs(miles) < 0.05 ? "similar distance" :
      `${Math.abs(miles).toFixed(1)} mi ${miles < 0 ? "shorter" : "farther"}`,
  ];
  if (counts) {
    const delta = counts[index] - counts[fastest];
    differences.push(delta === 0 ? "same sampled hazard count" :
      `${Math.abs(delta)} ${delta < 0 ? "fewer" : "more"} sampled hazard${Math.abs(delta) === 1 ? "" : "s"}`);
  }
  return `Compared with Route ${fastest + 1}: ${differences.join(", ")}.`;
}

// Compare the displayed scores, so equal rounded values are genuine ties.
export function scoreChoice(routes, scores, minutes) {
  const fastest = fastestIndex(routes);
  const limit = routes[fastest].duration + minutes * 60;
  const eligible = routes.map((_,i) => i).filter(i =>
    routes[i].duration <= limit && Number.isFinite(scores[i]));
  const best = Math.max(...eligible.map(i => scores[i]));
  const tied = eligible.filter(i => scores[i] === best);
  return {tied, winner:tied.length === 1 ? tied[0] : null, eligible};
}
