(function (root) {
  function createChartViewport(initialRange, minRange = 60000, maxRange = 365 * 86400000) {
    let activeRange = initialRange;
    let chartEnd = null;
    let followsLive = true;

    return {
      get range() { return activeRange; },
      getBounds(now = Date.now()) {
        const to = followsLive ? now : chartEnd ?? now;
        return { from: to - activeRange, to };
      },
      setRange(range) {
        activeRange = Number(range);
        chartEnd = null;
        followsLive = true;
      },
      zoom(factor, anchorFraction = 1, now = Date.now()) {
        const nextRange = Math.max(minRange, Math.min(maxRange, activeRange * factor));
        if (nextRange === activeRange) return false;

        const to = followsLive ? now : chartEnd ?? now;
        if (anchorFraction < 1) {
          const anchor = to - activeRange * (1 - anchorFraction);
          chartEnd = anchor + (to - anchor) * (nextRange / activeRange);
        } else {
          chartEnd = to;
        }
        followsLive = false;
        activeRange = nextRange;
        return true;
      },
      pan(delta, now = Date.now()) {
        const to = followsLive ? now : chartEnd ?? now;
        chartEnd = to - delta;
        followsLive = false;
      },
      goNow() {
        chartEnd = null;
        followsLive = true;
      },
    };
  }

  if (typeof module === 'object' && module.exports) module.exports = createChartViewport;
  else root.createChartViewport = createChartViewport;
})(globalThis);