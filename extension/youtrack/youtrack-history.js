// Session-persisted report snapshots. No API or disk storage access.
document.addEventListener('DOMContentLoaded', () => {
  const HISTORY_KEY = 'youtrackReportHistory';
  const SESSION_ID_KEY = 'youtrackHistorySessionId';
  const DB_NAME = 'youtrackReportHistoryDb';
  const STORE_NAME = 'reports';
  const MAX_HISTORY = 12;
  const reports = [];
  let last = null;
  let active = null;
  let restoring = false;
  let hydrated = false;
  let currentSessionId = null;
  let saveQueue = Promise.resolve();

  function newSessionId() {
    return typeof crypto?.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  async function getSessionId() {
    try {
      if (chrome.storage?.session) {
        const stored = await chrome.storage.session.get(SESSION_ID_KEY);
        if (stored?.[SESSION_ID_KEY]) return { sessionId: stored[SESSION_ID_KEY], isNew: false };
        const sessionId = newSessionId();
        await chrome.storage.session.set({ [SESSION_ID_KEY]: sessionId });
        return { sessionId, isNew: true };
      }
    } catch {}
    try {
      const existing = sessionStorage.getItem(SESSION_ID_KEY);
      if (existing) return { sessionId: existing, isNew: false };
      const sessionId = newSessionId();
      sessionStorage.setItem(SESSION_ID_KEY, sessionId);
      return { sessionId, isNew: true };
    } catch {}
    return { sessionId: newSessionId(), isNew: true };
  }

  function openHistoryDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
    });
  }

  async function readReportsFromDb(sessionId) {
    const db = await openHistoryDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          const all = Array.isArray(req.result) ? req.result : [];
          resolve(
            all
              .filter((r) => r && r.sessionId === sessionId)
              .sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0))
          );
        };
        req.onerror = () => reject(req.error || new Error('IndexedDB read error'));
      });
    } finally {
      db.close();
    }
  }

  async function writeReportsToDb(sessionId, items) {
    const db = await openHistoryDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.clear();
        for (const item of items) {
          store.put({ ...item, sessionId });
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB write error'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
      });
    } finally {
      db.close();
    }
  }

  async function clearReportsDb() {
    const db = await openHistoryDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB clear error'));
      });
    } finally {
      db.close();
    }
  }

  const aside = document.createElement('aside');
  aside.id = 'youtrack-history';
  aside.setAttribute('aria-label', 'История отчётов');
  aside.innerHTML =
    '<div class="history-head">' +
      '<h2>История отчётов</h2>' +
      '<div class="history-head-actions">' +
        '<button type="button" class="history-clear" title="Очистить историю">Очистить</button>' +
        '<button type="button" class="history-close" aria-label="Закрыть историю" title="Закрыть">\u00d7</button>' +
      '</div>' +
    '</div>' +
    '<p class="history-note">Отчёты, построенные в этой сессии браузера. Открытие из истории работает без запросов к YouTrack.</p>' +
    '<div class="history-list"></div>' +
    '<p class="history-status" role="status"></p>';
  document.body.append(aside);

  const backdrop = document.createElement('div');
  backdrop.className = 'history-backdrop';
  document.body.append(backdrop);

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.id = 'youtrack-history-toggle';
  toggle.className = 'history-open-button';
  toggle.textContent = 'История';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'youtrack-history');

  const head = document.querySelector('.youtrack-shared-header');
  const themeToggle = document.getElementById('youtrack-theme-toggle');
  if (head) {
    let bar = head.querySelector('.header-actions');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'header-actions';
      head.append(bar);
    }
    if (themeToggle && themeToggle.parentElement === bar) bar.insertBefore(toggle, themeToggle);
    else bar.append(toggle);
  } else {
    (document.querySelector('.app-header') || document.body).append(toggle);
  }

  let open = false;
  function setOpen(value, moveFocus = true) {
    open = value;
    document.body.classList.toggle('history-open', open);
    aside.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    aside.setAttribute('aria-hidden', String(!open));
    if (moveFocus) (open ? aside.querySelector('.history-close') : toggle).focus({ preventScroll: true });
  }

  toggle.onclick = () => setOpen(!open);
  aside.querySelector('.history-close').onclick = () => setOpen(false);
  aside.querySelector('.history-clear').onclick = async () => {
    reports.length = 0;
    active = null;
    last = null;
    try { await clearReportsDb(); } catch {}
    try { await chrome.storage.session?.remove(HISTORY_KEY); } catch {}
    aside.querySelector('.history-status').textContent = 'История очищена.';
    paint();
  };
  backdrop.onclick = () => setOpen(false);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) setOpen(false);
  });
  setOpen(false, false);

  const el = (tag, text) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  };

  function serializeReports() {
    return reports.map(({ id, label, savedAt, model, data, teams, config, explicit, capacity, values, projects, loadedProjects }) => ({
      id, label, savedAt, model, data, teams, config, explicit, capacity, values, projects, loadedProjects
    }));
  }

  function saveToSession() {
    const snapshot = serializeReports();
    saveQueue = saveQueue.catch(() => {}).then(async () => {
      if (!currentSessionId) {
        const session = await getSessionId();
        currentSessionId = session.sessionId;
      }
      await writeReportsToDb(currentSessionId, snapshot);
    }).catch(() => {});
    return saveQueue;
  }

  function paint() {
    toggle.textContent = reports.length ? `История (${reports.length})` : 'История';
    const list = aside.querySelector('.history-list');
    list.replaceChildren();
    if (!reports.length) list.append(el('p', 'Здесь появятся построенные отчёты.'));
    for (const r of [...reports].reverse()) {
      const row = el('div');
      row.className = 'history-entry';
      const button = el('button', r.label);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(active === r));
      button.onclick = () => restore(r);
      const projects = (r.loadedProjects && r.loadedProjects.length ? r.loadedProjects : r.model?.projectNames) || [];
      row.append(button, el('small', projects.length ? projects.join(', ') : 'Без проектов в данных'));
      list.append(row);
    }
  }

  function capture() {
    if (!hydrated || restoring || typeof lastComputed === 'undefined' || !lastComputed) return;
    if (lastComputed === last) {
      if (active) {
        active.capacity = structuredClone(capacityStore);
        saveToSession();
      }
      return;
    }
    last = lastComputed;
    const values = {};
    for (const id of ['dateFrom', 'dateTo', 'ytDateFrom', 'ytDateTo', 'ignorePeriod']) {
      const e = document.getElementById(id);
      if (e) values[id] = e.type === 'checkbox' ? e.checked : e.value;
    }
    const fromData = [...new Set((Array.isArray(workItemsData) ? workItemsData : []).map((w) => w?.issue?.project?.name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
    const projects = [...document.querySelectorAll('#ytProjectList .selected')].map((e) => e.dataset.name);
    const loadedProjects = fromData.length ? fromData : projects.filter(Boolean);
    const num = reports.length + 1;
    const r = {
      id: Date.now() + '-' + num,
      savedAt: Date.now(),
      model: structuredClone(lastComputed),
      data: structuredClone(workItemsData),
      teams: structuredClone(teamsData),
      config: structuredClone(fieldConfig),
      explicit: STATUS_FIELD_FROM_USER_CONFIG,
      capacity: structuredClone(capacityStore),
      values,
      projects,
      loadedProjects,
      label: `${lastComputed.periodLabel || 'Без периода'} · №${num}`
    };
    reports.push(r);
    if (reports.length > MAX_HISTORY) reports.splice(0, reports.length - MAX_HISTORY);
    active = r;
    paint();
    saveToSession();
  }

  function restore(r) {
    if (document.getElementById('ytFetchBtn')?.disabled) {
      aside.querySelector('.history-status').textContent = 'Дождитесь окончания текущей загрузки, затем откройте отчёт из истории.';
      return;
    }
    const keepScroll = window.scrollY;
    const wasOpen = !!active;
    restoring = true;
    try {
      workItemsData = structuredClone(r.data);
      teamsData = structuredClone(r.teams);
      applyFieldConfig(structuredClone(r.config));
      STATUS_FIELD_FROM_USER_CONFIG = r.explicit;
      Object.keys(capacityStore).forEach((k) => delete capacityStore[k]);
      Object.assign(capacityStore, structuredClone(r.capacity || {}));
      active = r;
      expandedTeams.clear();
      lastBreakdownExport = null;
      closeBreakdown();

      for (const [id, value] of Object.entries(r.values || {})) {
        const e = document.getElementById(id);
        if (e) {
          if (e.type === 'checkbox') e.checked = value;
          else e.value = value;
        }
      }
      if (typeof window.ytSelectProjectsByNames === 'function') {
        window.ytSelectProjectsByNames(r.projects || []);
      }
      for (const [id, source] of [['ytDateFrom', 'dateFrom'], ['ytDateTo', 'dateTo']]) {
        const input = document.getElementById(id);
        const button = document.getElementById(id + 'Btn');
        if (input && button) {
          input.value = r.values?.[source] || r.values?.[id] || '';
          button.textContent = input.value ? input.value.split('-').reverse().join('.') : 'Выберите дату';
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }

      if (r.model) {
        lastComputed = structuredClone(r.model);
        last = lastComputed;
        renderTable();
        renderProjectChart();
        document.getElementById('tablePanel').style.display = 'block';
      } else if (typeof window.processFiles === 'function') {
        window.processFiles();
        r.model = typeof lastComputed !== 'undefined' && lastComputed ? structuredClone(lastComputed) : null;
        last = lastComputed;
      }

      aside.querySelector('.history-status').textContent = 'Открыт сохранённый отчёт: ' + r.label;
      paint();
      setOpen(false, false);

      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (wasOpen) {
        requestAnimationFrame(() => window.scrollTo({ top: Math.min(keepScroll, Math.max(0, document.documentElement.scrollHeight - innerHeight)), behavior: 'auto' }));
      } else {
        (document.querySelector('.app-header') || document.body).scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
      }
    } finally {
      // Allow MutationObserver callbacks queued synchronously during DOM updates to see restoring=true.
      queueMicrotask(() => { restoring = false; });
    }
  }

  async function hydrateFromSession() {
    try {
      const { sessionId, isNew } = await getSessionId();
      currentSessionId = sessionId;
      try { await chrome.storage.session?.remove(HISTORY_KEY); } catch {}
      if (isNew) {
        await clearReportsDb();
      } else {
        const list = await readReportsFromDb(currentSessionId);
        if (list.length) {
          reports.push(...list.slice(-MAX_HISTORY));
        }
      }
    } catch {} finally {
      hydrated = true;
      paint();
    }
  }

  const container = document.getElementById('tableContainer');
  if (container) new MutationObserver(capture).observe(container, { childList: true });
  paint();
  hydrateFromSession().then(capture);
});
