(function (root) {
  const STORAGE_KEY = 'oekofen-dashboard-layout';
  const CARD_IDS = ['chart', 'series', 'pellets', 'consumption', 'ash', 'live', 'settings'];
  const DEFAULT_COLUMNS = { chart: 66, series: 30, pellets: 96, consumption: 96, ash: 96, live: 96, settings: 96 };
  const MIN_COLUMNS = 12;
  const MAX_COLUMNS = 96;
  const RESIZE_COLUMN_STEP = 3;
  const MIN_HEIGHT = 180;
  const MAX_HEIGHT = 1800;
  const RESIZE_HEIGHT_STEP = 60;

  function normalizeColumns(value, fallback = MAX_COLUMNS) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    const bounded = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, number));
    return Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Math.round(bounded / RESIZE_COLUMN_STEP) * RESIZE_COLUMN_STEP));
  }

  function normalizeHeight(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const bounded = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, value));
    return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT,
      MIN_HEIGHT + Math.round((bounded - MIN_HEIGHT) / RESIZE_HEIGHT_STEP) * RESIZE_HEIGHT_STEP));
  }

  function normalizeDashboardLayout(value) {
    const savedOrder = Array.isArray(value?.order) ? value.order : [];
    const order = [...new Set(savedOrder.filter((id) => CARD_IDS.includes(id)))];
    if (order.includes('chart') && !order.includes('series')) {
      order.splice(order.indexOf('chart') + 1, 0, 'series');
    }
    if (order.includes('pellets') && !order.includes('consumption')) {
      order.splice(order.indexOf('pellets') + 1, 0, 'consumption');
    }
    for (const id of CARD_IDS) if (!order.includes(id)) order.push(id);

    const savedSizes = value?.sizes && typeof value.sizes === 'object' ? value.sizes : {};
    const hasSavedSeriesSize = savedSizes.series && typeof savedSizes.series === 'object';
    const sizes = Object.fromEntries(CARD_IDS.map((id) => {
      if (id === 'live' || id === 'settings') return [id, { columns: DEFAULT_COLUMNS[id], height: null }];
      const saved = savedSizes[id] && typeof savedSizes[id] === 'object' ? savedSizes[id] : {};
      const legacyFullWidthChart = id === 'chart' && !hasSavedSeriesSize && Number(saved.columns) === MAX_COLUMNS;
      const columns = legacyFullWidthChart ? DEFAULT_COLUMNS.chart : normalizeColumns(saved.columns, DEFAULT_COLUMNS[id]);
      return [id, { columns, height: normalizeHeight(saved.height) }];
    }));

    return { order, sizes };
  }

  function moveDashboardLayoutItem(value, id, direction) {
    const state = normalizeDashboardLayout(value);
    const index = state.order.indexOf(id);
    const step = Math.sign(Number(direction) || 0);
    const target = index + step;
    if (index < 0 || !step || target < 0 || target >= state.order.length) return state;

    const order = [...state.order];
    [order[index], order[target]] = [order[target], order[index]];
    return { ...state, order };
  }

  function resizeDashboardLayoutItem(value, id, options = {}) {
    const state = normalizeDashboardLayout(value);
    if (!CARD_IDS.includes(id) || id === 'live' || id === 'settings') return state;

    const previous = state.sizes[id];
    const columns = Object.prototype.hasOwnProperty.call(options, 'columns')
      ? normalizeColumns(options.columns)
      : previous.columns;
    const height = Object.prototype.hasOwnProperty.call(options, 'height')
      ? normalizeHeight(options.height)
      : previous.height;
    return { ...state, sizes: { ...state.sizes, [id]: { columns, height } } };
  }

  function canResizeDashboard(viewportWidth) {
    return Number(viewportWidth) > 760;
  }

  function hasCollapsedDashboardDisclosure(disclosures) {
    return disclosures.some((disclosure) => !disclosure.open);
  }

  function createDashboardLayout(container, options = {}) {
    if (!container) return null;
    const document = container.ownerDocument;
    const view = document.defaultView || root;
    let storage = options.storage;
    if (storage === undefined) {
      try { storage = view.localStorage; } catch { storage = null; }
    }

    const cards = new Map([...container.children]
      .filter((element) => element.dataset.layoutId)
      .map((element) => [element.dataset.layoutId, element]));
    let saved = null;
    try { saved = JSON.parse(storage?.getItem(STORAGE_KEY) || 'null'); } catch {}

    const availableIds = CARD_IDS.filter((id) => cards.has(id));
    let state = normalizeDashboardLayout(saved);
    state = normalizeDashboardLayout({ ...state, order: state.order.filter((id) => availableIds.includes(id)) });
    state.order = [...state.order.filter((id) => availableIds.includes(id)), ...availableIds.filter((id) => !state.order.includes(id))];

    function save() {
      try { storage?.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
    }

    function applySize(card, size) {
      card.style.setProperty('--layout-columns', size.columns);
      card.classList.toggle('has-custom-height', size.height !== null);
      card.classList.toggle('is-narrow-layout', card.clientWidth <= 700);
      if (size.height === null) card.style.removeProperty('--layout-height');
      else card.style.setProperty('--layout-height', `${size.height}px`);
    }

    function applyOrder() {
      for (const id of state.order) {
        const card = cards.get(id);
        if (card) container.append(card);
      }
    }

    function syncOrder() {
      const order = [...container.children]
        .map((element) => element.dataset.layoutId)
        .filter((id) => availableIds.includes(id));
      state = normalizeDashboardLayout({ ...state, order });
      save();
    }

    function createButton(text, label, className, onClick) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = className;
      button.textContent = text;
      button.setAttribute('aria-label', label);
      button.title = label;
      if (onClick) button.addEventListener('click', onClick);
      return button;
    }

    function moveCard(id, direction) {
      state = moveDashboardLayoutItem(state, id, direction);
      applyOrder();
      save();
    }

    for (const id of availableIds) {
      const card = cards.get(id);
      const label = card.dataset.layoutLabel || id;
      const supportsResize = id !== 'live' && id !== 'settings';
      card.classList.add('dashboard-card');
      const disclosures = [...card.querySelectorAll('details.dashboard-disclosure')];
      const updateCollapsedState = () => card.classList.toggle('is-collapsed', hasCollapsedDashboardDisclosure(disclosures));
      disclosures.forEach((disclosure) => disclosure.addEventListener('toggle', updateCollapsedState));
      updateCollapsedState();

      const controls = document.createElement('div');
      controls.className = 'layout-controls';
      controls.setAttribute('role', 'group');
      const updateControlsLabel = () => {
        controls.setAttribute('aria-label', supportsResize && canResizeDashboard(view.innerWidth)
          ? `${label}: verschieben und Größe ändern`
          : `${label}: verschieben`);
      };
      updateControlsLabel();
      view.addEventListener('resize', updateControlsLabel);

      controls.append(
        createButton('↑', `${label} nach oben verschieben`, 'layout-control-button', () => moveCard(id, -1)),
        createButton('↓', `${label} nach unten verschieben`, 'layout-control-button', () => moveCard(id, 1)),
      );

      const dragHandle = createButton('⠿', `${label} am Griff verschieben`, 'layout-control-button layout-drag-handle');
      dragHandle.draggable = true;
      dragHandle.addEventListener('dragstart', (event) => {
        event.dataTransfer?.setData('text/plain', id);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
        card.classList.add('is-dragging');
      });
      dragHandle.addEventListener('dragend', () => {
        card.classList.remove('is-dragging');
        container.querySelectorAll('.is-drop-target').forEach((element) => element.classList.remove('is-drop-target'));
        syncOrder();
      });
      controls.append(dragHandle);

      if (supportsResize) {
        controls.append(createButton('↺', `${label} auf Standardgröße zurücksetzen`, 'layout-control-button layout-reset-button', () => {
          state = resizeDashboardLayoutItem(state, id, { columns: DEFAULT_COLUMNS[id], height: null });
          applySize(card, state.sizes[id]);
          save();
        }));
      }

      const resizeHandle = createButton('◢', `${label} Größe anpassen; Pfeiltasten ändern Breite und Höhe`, 'layout-resize-handle');
      resizeHandle.addEventListener('pointerdown', (event) => {
        if (!canResizeDashboard(view.innerWidth) || !event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        const start = {
          x: event.clientX,
          y: event.clientY,
          width: card.getBoundingClientRect().width,
          height: card.getBoundingClientRect().height,
          size: state.sizes[id],
        };
        const gap = Number.parseFloat(view.getComputedStyle(container).columnGap) || 0;
        const pointerId = event.pointerId;

        const onMove = (moveEvent) => {
          if (moveEvent.pointerId !== pointerId) return;
          const columns = Math.round(((start.width + moveEvent.clientX - start.x + gap)
            / (container.clientWidth + gap)) * MAX_COLUMNS);
          const deltaY = moveEvent.clientY - start.y;
          const height = Math.abs(deltaY) > 3 ? start.height + deltaY : start.size.height;
          state = resizeDashboardLayoutItem(state, id, { columns, height });
          applySize(card, state.sizes[id]);
        };
        const onEnd = (endEvent) => {
          if (endEvent.pointerId !== pointerId) return;
          resizeHandle.removeEventListener('pointermove', onMove);
          resizeHandle.removeEventListener('pointerup', onEnd);
          resizeHandle.removeEventListener('pointercancel', onEnd);
          save();
        };

        resizeHandle.setPointerCapture?.(pointerId);
        resizeHandle.addEventListener('pointermove', onMove);
        resizeHandle.addEventListener('pointerup', onEnd);
        resizeHandle.addEventListener('pointercancel', onEnd);
      });
      resizeHandle.addEventListener('keydown', (event) => {
        if (!canResizeDashboard(view.innerWidth)) return;
        const size = state.sizes[id];
        let next = null;
        if (event.key === 'ArrowRight') next = { columns: size.columns + RESIZE_COLUMN_STEP };
        if (event.key === 'ArrowLeft') next = { columns: size.columns - RESIZE_COLUMN_STEP };
        if (event.key === 'ArrowUp') next = { height: (size.height ?? card.getBoundingClientRect().height) + RESIZE_HEIGHT_STEP };
        if (event.key === 'ArrowDown') next = { height: (size.height ?? card.getBoundingClientRect().height) - RESIZE_HEIGHT_STEP };
        if (!next) return;
        event.preventDefault();
        state = resizeDashboardLayoutItem(state, id, next);
        applySize(card, state.sizes[id]);
        save();
      });
      if (supportsResize) card.append(resizeHandle);
      const controlsHost = card.querySelector('[data-layout-control-host]');
      if (controlsHost) controlsHost.append(controls);
      else card.insertBefore(controls, card.firstChild);
      applySize(card, state.sizes[id]);
    }

    let draggingId = null;
    container.addEventListener('dragstart', (event) => {
      const handle = event.target.closest('.layout-drag-handle');
      if (handle) draggingId = handle.closest('[data-layout-id]')?.dataset.layoutId || null;
    });
    container.addEventListener('dragover', (event) => {
      if (!draggingId) return;
      const target = event.target.closest('[data-layout-id]');
      if (!target || target.dataset.layoutId === draggingId) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      const targetRect = target.getBoundingClientRect();
      const after = event.clientY > targetRect.top + targetRect.height / 2;
      const draggedCard = cards.get(draggingId);
      const insertionPoint = after ? target.nextElementSibling : target;
      if (insertionPoint !== draggedCard && insertionPoint !== draggedCard.nextElementSibling) {
        container.insertBefore(draggedCard, insertionPoint);
      }
      container.querySelectorAll('.is-drop-target').forEach((element) => element.classList.remove('is-drop-target'));
      target.classList.add('is-drop-target');
    });
    container.addEventListener('drop', (event) => {
      if (!draggingId) return;
      event.preventDefault();
      draggingId = null;
      syncOrder();
    });

    view.addEventListener('resize', () => {
      for (const card of cards.values()) card.classList.toggle('is-narrow-layout', card.clientWidth <= 700);
    });
    applyOrder();
    return state;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      CARD_IDS,
      createDashboardLayout,
      moveDashboardLayoutItem,
      normalizeDashboardLayout,
      resizeDashboardLayoutItem,
      canResizeDashboard,
      hasCollapsedDashboardDisclosure,
    };
  } else {
    root.createDashboardLayout = createDashboardLayout;
  }
})(globalThis);