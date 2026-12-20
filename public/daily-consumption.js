(function (root) {
  const HOUR_MS = 60 * 60 * 1000;
  const DAY_MS = 24 * HOUR_MS;
  const QUARTER_HOUR_MS = 15 * 60 * 1000;
  const RANGES = {
    years: { count: 10, label: 'Letzte 10 Jahre', interval: 'year', duration: 3660 * DAY_MS },
    months: { count: 12, label: 'Letzte 12 Monate', interval: 'month', duration: 365 * DAY_MS },
    days: { count: 30, label: 'Letzte 30 Tage', interval: 'day', duration: 30 * DAY_MS },
    hours: { count: 24, label: 'Letzte 24 Stunden', interval: 'hour', duration: 24 * HOUR_MS },
    '15min': { count: 96, label: 'Letzte 24 Stunden · 15-Minuten-Werte', interval: '15min', duration: 24 * HOUR_MS },
  };

  function localDateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function getPeriods(range, now) {
    const config = RANGES[range] || RANGES.days;
    const current = new Date(now);
    let periods = [];
    let from;
    let to;

    if (range === 'years') {
      const firstYear = current.getFullYear() - config.count + 1;
      from = new Date(firstYear, 0, 1).getTime();
      to = new Date(current.getFullYear() + 1, 0, 1).getTime();
      periods = Array.from({ length: config.count }, (_, index) => {
        const year = firstYear + index;
        return { key: String(year), timestamp: new Date(year, 0, 1).getTime(), label: String(year) };
      });
    } else if (range === 'months') {
      const firstMonth = new Date(current.getFullYear(), current.getMonth() - config.count + 1, 1);
      from = firstMonth.getTime();
      to = new Date(current.getFullYear(), current.getMonth() + 1, 1).getTime();
      const formatter = new Intl.DateTimeFormat('de-AT', { month: 'short', year: '2-digit' });
      periods = Array.from({ length: config.count }, (_, index) => {
        const date = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + index, 1);
        return {
          key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
          timestamp: date.getTime(),
          label: formatter.format(date),
        };
      });
    } else if (range === 'days') {
      const today = new Date(current);
      today.setHours(0, 0, 0, 0);
      const firstDay = new Date(today);
      firstDay.setDate(firstDay.getDate() - config.count + 1);
      from = firstDay.getTime();
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      to = tomorrow.getTime();
      const formatter = new Intl.DateTimeFormat('de-AT', { day: '2-digit', month: '2-digit' });
      periods = Array.from({ length: config.count }, (_, index) => {
        const date = new Date(firstDay);
        date.setDate(date.getDate() + index);
        return { key: localDateKey(date), timestamp: date.getTime(), label: formatter.format(date) };
      });
    } else {
      const step = range === 'hours' ? 60 * 60 * 1000 : 15 * 60 * 1000;
      to = Math.floor(now / step) * step + step;
      from = to - config.count * step;
      const formatter = new Intl.DateTimeFormat('de-AT', range === 'hours'
        ? { day: '2-digit', month: '2-digit', hour: '2-digit' }
        : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      periods = Array.from({ length: config.count }, (_, index) => {
        const timestamp = from + index * step;
        return { key: String(timestamp), timestamp, label: formatter.format(new Date(timestamp)) };
      });
    }

    return { ...config, from, to, periods };
  }

  function periodKey(timestamp, range) {
    if (range === 'years') return String(new Date(timestamp).getFullYear());
    if (range === 'months') return localDateKey(new Date(timestamp)).slice(0, 7);
    if (range === 'days') return localDateKey(new Date(timestamp));
    const step = range === 'hours' ? HOUR_MS : QUARTER_HOUR_MS;
    return String(Math.floor(timestamp / step) * step);
  }

  function getConsumptionInterval(range, span) {
    if (span > 3 * 365 * DAY_MS) return 'years';
    if (span > 90 * DAY_MS) return 'months';
    if (span > 3 * DAY_MS) return 'days';
    if (range === '15min' && span <= 36 * HOUR_MS) return '15min';
    if (span >= 12 * HOUR_MS) return 'hours';
    return '15min';
  }

  function floorPeriod(timestamp, interval) {
    const date = new Date(timestamp);
    if (interval === 'years') return new Date(date.getFullYear(), 0, 1).getTime();
    if (interval === 'months') return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
    if (interval === 'days') return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const step = interval === 'hours' ? HOUR_MS : QUARTER_HOUR_MS;
    return Math.floor(timestamp / step) * step;
  }

  function nextPeriod(timestamp, interval) {
    if (interval === 'hours') return timestamp + HOUR_MS;
    if (interval === '15min') return timestamp + QUARTER_HOUR_MS;
    const date = new Date(timestamp);
    if (interval === 'years') date.setFullYear(date.getFullYear() + 1);
    else if (interval === 'months') date.setMonth(date.getMonth() + 1);
    else date.setDate(date.getDate() + 1);
    return date.getTime();
  }

  function buildWindowConfig(range, bounds) {
    const interval = getConsumptionInterval(range, bounds.to - bounds.from);
    const periodRange = interval;
    const start = floorPeriod(bounds.from, periodRange);
    const floorEnd = floorPeriod(bounds.to, periodRange);
    const end = floorEnd === bounds.to ? floorEnd : nextPeriod(floorEnd, periodRange);
    const formatOptions = {
      years: { year: 'numeric' },
      months: { month: 'short', year: '2-digit' },
      days: { day: '2-digit', month: '2-digit' },
      hours: { day: '2-digit', month: '2-digit', hour: '2-digit' },
      '15min': { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' },
    };
    const formatter = new Intl.DateTimeFormat('de-AT', formatOptions[periodRange]);
    const periods = [];
    for (let timestamp = start; timestamp < end; timestamp = nextPeriod(timestamp, periodRange)) {
      periods.push({
        key: periodKey(timestamp, periodRange),
        timestamp,
        label: formatter.format(new Date(timestamp)),
      });
    }
    const subHourly = periodRange === 'hours' || periodRange === '15min';
    return {
      from: subHourly ? start : bounds.from,
      to: subHourly ? end : bounds.to,
      interval: periodRange === 'years' ? 'year' : periodRange === 'months' ? 'month'
        : periodRange === 'days' ? 'day' : periodRange === 'hours' ? 'hour' : '15min',
      label: RANGES[range].label,
      periods,
    };
  }

  function buildConsumptionSeries(rows, range = 'days', now = Date.now(), bounds = null) {
    const selectedRange = RANGES[range] ? range : 'days';
    const config = bounds && Number.isFinite(bounds.from) && Number.isFinite(bounds.to) && bounds.from < bounds.to
      ? buildWindowConfig(selectedRange, bounds) : getPeriods(selectedRange, now);
    const totals = new Map(config.periods.map((period) => [period.key, 0]));
    for (const row of rows || []) {
      const timestamp = Number(row.timestamp);
      const consumedKg = Number(row.consumedKg);
      if (!Number.isFinite(timestamp) || !Number.isFinite(consumedKg) || consumedKg <= 0
        || timestamp < config.from || timestamp >= config.to) continue;
      const key = periodKey(timestamp, selectedRange);
      if (totals.has(key)) totals.set(key, totals.get(key) + consumedKg);
    }

    return {
      ...config,
      periods: config.periods.map((period) => ({ ...period, consumedKg: totals.get(period.key) })),
      totalKg: [...totals.values()].reduce((total, consumedKg) => total + consumedKg, 0),
    };
  }

  function buildConsumptionMetrics(periods, remainingStockKg, costPerKg, futureConsumptionKg = 0) {
    const consumptionKg = periods.map((period) => Math.max(0, Number(period.consumedKg) || 0));
    const hasStock = remainingStockKg !== null && remainingStockKg !== undefined
      && Number.isFinite(Number(remainingStockKg));
    const stockKg = Array(periods.length).fill(null);
    if (hasStock) {
      let futureConsumption = Math.max(0, Number(futureConsumptionKg) || 0);
      for (let index = periods.length - 1; index >= 0; index -= 1) {
        stockKg[index] = Number(remainingStockKg) + futureConsumption;
        futureConsumption += consumptionKg[index];
      }
    }

    const price = costPerKg === null || costPerKg === undefined || costPerKg === ''
      ? null : Number(costPerKg);
    const hasPrice = Number.isFinite(price) && price >= 0;
    const costEuro = consumptionKg.map((consumedKg) => hasPrice
      ? Math.round(consumedKg * price * 10000) / 10000 : null);
    const totalEuro = hasPrice
      ? Math.round(consumptionKg.reduce((total, consumedKg) => total + consumedKg, 0) * price * 100) / 100
      : null;

    return { consumptionKg, stockKg, costEuro, totalEuro };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { buildConsumptionSeries, buildConsumptionMetrics, getConsumptionInterval };
  } else {
    root.buildConsumptionSeries = buildConsumptionSeries;
    root.buildConsumptionMetrics = buildConsumptionMetrics;
    root.getConsumptionInterval = getConsumptionInterval;
  }
})(globalThis);