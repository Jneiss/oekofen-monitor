(function (root) {
  function binaryStateTick(value) {
    if (Number(value) === 0) return 'Aus';
    if (Number(value) === 1) return 'Ein';
    return '';
  }

  function createChartYScales({
    hasBinary = false,
    binaryOnly = false,
    yTick = (value) => value,
    textColor = '#6f7890',
    titleColor = '#28344a',
    gridColor = 'rgba(31,41,55,.08)',
  } = {}) {
    return {
      y: {
        display: !binaryOnly,
        grid: { color: gridColor },
        ticks: { color: textColor, maxTicksLimit: 6, callback: yTick },
        title: { display: !binaryOnly, text: 'Wert', color: titleColor, font: { weight: '700' } },
      },
      binary: {
        type: 'linear',
        min: 0,
        max: 10 / 3,
        position: binaryOnly ? 'left' : 'right',
        display: hasBinary,
        grid: { drawOnChartArea: false },
        ticks: { color: textColor, stepSize: 1, maxTicksLimit: 3, callback: binaryStateTick },
        title: { display: false, text: 'Ein/Aus' },
      },
    };
  }

  if (typeof module === 'object' && module.exports) module.exports = createChartYScales;
  else root.createChartYScales = createChartYScales;
})(globalThis);