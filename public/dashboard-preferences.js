(function (root) {
  const LIVE_GROUP_STORAGE_KEY = 'oekofen-monitor-live-group';
  const THEME_STORAGE_KEY = 'oekofen-monitor-theme';
  const COLLAPSED_WINDOWS_STORAGE_KEY = 'oekofen-monitor-collapsed-windows';
  const THEMES = ['default', 'win95', 'shrek', 'addams'];

  function createDashboardPreferences(storage) {
    function getStorage() {
      if (storage !== undefined) return storage;
      try { return root.localStorage; } catch { return null; }
    }

    let activeGroup = 'Alle';
    let activeTheme = 'default';

    function readCollapsedWindows() {
      try {
        const saved = getStorage()?.getItem(COLLAPSED_WINDOWS_STORAGE_KEY);
        if (saved === null || saved === undefined) return null;
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? new Set(parsed.filter((id) => typeof id === 'string')) : null;
      } catch {
        return null;
      }
    }

    function restoreDashboardWindows(windows) {
      const collapsedWindows = readCollapsedWindows();
      if (!collapsedWindows) return;
      windows.forEach(({ id, disclosure }) => {
        if (typeof id === 'string' && disclosure) disclosure.open = !collapsedWindows.has(id);
      });
    }

    function setDashboardWindowOpen(id, isOpen) {
      if (typeof id !== 'string') return;
      try {
        const targetStorage = getStorage();
        if (!targetStorage) return;
        const collapsedWindows = readCollapsedWindows() || new Set();
        if (isOpen) collapsedWindows.delete(id);
        else collapsedWindows.add(id);
        targetStorage.setItem(COLLAPSED_WINDOWS_STORAGE_KEY, JSON.stringify([...collapsedWindows]));
      } catch {}
    }

    function setLiveGroup(group, groups, hasHiddenMetrics) {
      const validGroup = group === 'Alle' || groups.includes(group)
        || (group === 'Ausgeblendet' && hasHiddenMetrics);
      activeGroup = validGroup ? group : 'Alle';
      try { getStorage()?.setItem(LIVE_GROUP_STORAGE_KEY, activeGroup); } catch {}
      return activeGroup;
    }

    function restoreLiveGroup(groups, hasHiddenMetrics) {
      let savedGroup = null;
      try { savedGroup = getStorage()?.getItem(LIVE_GROUP_STORAGE_KEY); } catch {}
      return setLiveGroup(savedGroup, groups, hasHiddenMetrics);
    }

    function setTheme(theme, target) {
      activeTheme = THEMES.includes(theme) ? theme : 'default';
      if (target) {
        if (activeTheme !== 'default') target.setAttribute('data-theme', activeTheme);
        else target.removeAttribute('data-theme');
      }
      try { getStorage()?.setItem(THEME_STORAGE_KEY, activeTheme); } catch {}
      return activeTheme;
    }

    function restoreTheme(target) {
      let savedTheme = null;
      try { savedTheme = getStorage()?.getItem(THEME_STORAGE_KEY); } catch {}
      return setTheme(savedTheme, target);
    }

    return {
      liveGroup() { return activeGroup; },
      restoreLiveGroup,
      setLiveGroup,
      restoreTheme,
      setTheme,
      restoreDashboardWindows,
      setDashboardWindowOpen,
      toggleTheme(target) { return setTheme(activeTheme === 'win95' ? 'default' : 'win95', target); },
      theme() { return activeTheme; },
    };
  }

  if (typeof module === 'object' && module.exports) module.exports = createDashboardPreferences;
  else root.createDashboardPreferences = createDashboardPreferences;
})(globalThis);