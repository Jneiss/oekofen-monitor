(function (root) {
  function calculateScrewFeedRate({
    nominalPowerKw,
    powerPercent,
    feedTime,
    pauseTime,
    heatingValueKwhPerKg,
    efficiencyPercent,
  }) {
    const values = [nominalPowerKw, powerPercent, feedTime, pauseTime, heatingValueKwhPerKg, efficiencyPercent];
    if (!values.every(Number.isFinite)
      || nominalPowerKw <= 0
      || powerPercent <= 0 || powerPercent > 100
      || feedTime <= 0 || pauseTime < 0
      || heatingValueKwhPerKg <= 0
      || efficiencyPercent <= 0 || efficiencyPercent > 100) return null;

    const dutyCycle = feedTime / (feedTime + pauseTime);
    const thermalPowerKw = nominalPowerKw * powerPercent / 100;
    const screwMinutesPerBurnerHour = 60 * dutyCycle;
    const kgPerRunningMinute = thermalPowerKw
      / (heatingValueKwhPerKg * efficiencyPercent / 100 * screwMinutesPerBurnerHour);

    if (!Number.isFinite(kgPerRunningMinute) || kgPerRunningMinute <= 0) return null;
    return { dutyCycle, thermalPowerKw, screwMinutesPerBurnerHour, kgPerRunningMinute };
  }

  if (typeof module === 'object' && module.exports) module.exports = calculateScrewFeedRate;
  else root.calculateScrewFeedRate = calculateScrewFeedRate;
})(globalThis);