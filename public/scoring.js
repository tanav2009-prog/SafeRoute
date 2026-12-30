(function (root) {
  // This is a route-complexity demo, not a measure of real-world safety.
  function rankRoutes(routes) {
    if (!routes.length) return null;
    const fastest = routes.reduce((best, route, index) =>
      route.seconds < routes[best].seconds ? index : best, 0);
    const simplest = routes.reduce((best, route, index) =>
      route.steps < routes[best].steps ? index : best, 0);
    const maxSeconds = Math.max(...routes.map(route => route.seconds), 1);
    const maxSteps = Math.max(...routes.map(route => route.steps), 1);
    const balanced = routes.reduce((best, route, index) => {
      const score = item => item.seconds / maxSeconds + item.steps / maxSteps;
      return score(route) < score(routes[best]) ? index : best;
    }, 0);
    return { fastest, safest: simplest, balanced };
  }

  const api = { rankRoutes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SafeRouteScoring = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
