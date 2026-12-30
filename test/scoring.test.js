const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rankRoutes } = require('../public/scoring');

test('finds the fastest, simplest, and balanced alternatives', () => {
  const routes = [
    { seconds: 600, steps: 12 },
    { seconds: 1200, steps: 4 },
    { seconds: 800, steps: 7 }
  ];
  assert.deepEqual(rankRoutes(routes), { fastest: 0, safest: 1, balanced: 2 });
});

test('handles no alternatives and a single alternative', () => {
  assert.equal(rankRoutes([]), null);
  assert.deepEqual(rankRoutes([{ seconds: 100, steps: 0 }]), {
    fastest: 0, safest: 0, balanced: 0
  });
});

test('breaks ties consistently by keeping the first route', () => {
  assert.deepEqual(rankRoutes([
    { seconds: 100, steps: 2 }, { seconds: 100, steps: 2 }
  ]), { fastest: 0, safest: 0, balanced: 0 });
});
