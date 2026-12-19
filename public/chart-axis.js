(function (root) {
  function binaryStateTick(value) {
    if (Number(value) === 0) return 'Aus';
    if (Number(value) === 1) return 'Ein';
    return '';
  }

  function createChartYScales({ hasBinary = false, binaryOnly = false, yTick = (value) => value } = {}) {
    return {
      y: {
        display: !binaryOnly,
        grid: { color: 'rgba(31,41,55,.08)' },
        ticks: { color: '#6f7890', maxTicksLimit: 6, callback: yTick },
        title: { display: !binaryOnly, text: 'Wert', color: '#28344a', font: { weight: '700' } },
      },
      binary: {
        type: 'linear',
        min: 0,
        max: 10 / 3,
        position: binaryOnly ? 'left' : 'right',
        display: hasBinary,
        grid: { drawOnChartArea: false },
        ticks: { color: '#6f7890', stepSize: 1, maxTicksLimit: 3, callback: binaryStateTick },
        title: { display: false, text: 'Ein/Aus' },
      },
    };
  }

  if (typeof module === 'object' && module.exports) module.exports = createChartYScales;
  else root.createChartYScales = createChartYScales;
})(globalThis);