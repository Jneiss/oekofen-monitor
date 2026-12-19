(function (root) {
  function createChartVisibility(initialHiddenKeys = []) {
    const hiddenKeys = new Set(initialHiddenKeys);

    return {
      isVisible(key) {
        return !hiddenKeys.has(key);
      },
      setVisible(key, visible) {
        if (visible) hiddenKeys.delete(key);
        else hiddenKeys.add(key);
      },
      hiddenKeys() {
        return [...hiddenKeys];
      },
    };
  }

  if (typeof module === 'object' && module.exports) module.exports = createChartVisibility;
  else root.createChartVisibility = createChartVisibility;
})(globalThis);