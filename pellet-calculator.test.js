const assert = require('node:assert/strict');
const test = require('node:test');
const calculateScrewFeedRate = require('./public/pellet-calculator');

test('berechnet Schneckenlaufminuten und Fördermenge aus dem Einschubverhältnis', () => {
  const result = calculateScrewFeedRate({
    nominalPowerKw: 10,
    powerPercent: 70,
    feedTime: 6,
    pauseTime: 81,
    heatingValueKwhPerKg: 4.7,
    efficiencyPercent: 90,
  });

  assert.ok(Math.abs(result.dutyCycle - 6 / 87) < 1e-12);
  assert.ok(Math.abs(result.screwMinutesPerBurnerHour - 60 * 6 / 87) < 1e-12);
  assert.ok(Math.abs(result.kgPerRunningMinute - 0.4005) < 0.001);
});

test('berechnet keine Fördermenge ohne Schneckenlauf oder bei 0/0', () => {
  const base = {
    nominalPowerKw: 10,
    powerPercent: 70,
    feedTime: 0,
    pauseTime: 0,
    heatingValueKwhPerKg: 4.7,
    efficiencyPercent: 90,
  };

  assert.equal(calculateScrewFeedRate(base), null);
  assert.equal(calculateScrewFeedRate({ ...base, feedTime: 0, pauseTime: 81 }), null);
});