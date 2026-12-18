// Раздел «ЦДР»: задачи, на которые когда-либо навешивали тег, сгруппированные по полю задачи.
// Данные берутся только из YouTrack REST API с токеном текущей сессии; сохраняются лишь настройки формы.
(() => {
  'use strict';
  const ORIGIN = globalThis.YouTrackConfig?.ORIGIN || 'https://youtrack-mapps.sovcombank.ru';
  const SETTINGS_KEY = 'youtrackCdrSettings';
  const DEFAULTS = Object.freeze({ tag: 'Pasha', field: 'Разработчик', projects: [] });
  const AUTHOR = '[автор тега]';
  const EMPTY = '— не указано —';
  const PAGE = 400, ISSUE_CHUNK = 40, MAX_PAGES = 1500;
  const norm = value => String(value ?? '').trim().toLocaleLowerCase('ru');

  // ---------- чистая логика (без DOM), экспортируется для тестов ----------
  function personLabel(value) {
    if (value == null) return null;
    if (typeof value === 'string') return value.trim() || null;
    return (value.fullName || value.presentation || value.name || value.login || '').trim() || null;
  }
  function fieldValues(customFields, fieldName) {
    const wanted = norm(fieldName);
    const field = (customFields || []).find(f => norm(f?.name) === wanted);
    if (!field) return [];
    const raw = Array.isArray(field.value) ? field.value : [field.value];
    return [...new Set(raw.map(personLabel).filter(Boolean))];
  }
  // Находит все задачи выбранных проектов, где тег когда-либо был добавлен.
  function collectTagged(activities, tag, projectIds) {
    const wanted = norm(tag), allowed = new Set(projectIds), byIssue = new Map();
    for (const item of activities || []) {
      if (!(item.added || []).some(t => norm(t?.name) === wanted)) continue;
      const issue = item.target;
      if (!issue?.id || !allowed.has(issue.project?.id)) continue;
      let entry = byIssue.get(issue.id);
      if (!entry) {
        entry = { id: issue.id, idReadable: issue.idReadable || issue.id, project: issue.project?.shortName || issue.project?.name || '', firstAt: Infinity, author: null, adders: new Set() };
        byIssue.set(issue.id, entry);
      }
      const who = personLabel(item.author) || EMPTY;
      entry.adders.add(who);
      if ((item.timestamp ?? Infinity) < entry.firstAt) { entry.firstAt = item.timestamp ?? Infinity; entry.author = who; }
    }
    return [...byIssue.values()];
  }
  // Группировка: каждая задача считается один раз в каждой найденной группе.
  function aggregate(tagged, details, field) {
    const groups = new Map();
    for (const issue of tagged) {
      let labels;
      if (field === AUTHOR) labels = [...issue.adders];
      else labels = fieldValues(details.get(issue.id)?.customFields, field);
      if (!labels.length) labels = [EMPTY];
      for (const label of labels) {
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(issue);
      }
    }
    return [...groups.entries()]
      .map(([label, issues]) => ({ label, count: issues.length, issues: issues.sort((a, b) => a.idReadable.localeCompare(b.idReadable, 'en', { numeric: true })) }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ru'));
  }
  const api = Object.freeze({ norm, personLabel, fieldValues, collectTagged, aggregate, AUTHOR, EMPTY });
  globalThis.YouTrackCdr = api;
  if (typeof document === 'undefined') return;

  // ---------- интерфейс ----------
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
  const state = { projects: [], selected: new Set(), running: false, controller: null, rows: [], total: 0, selectedRowIndex: 0, inspectorProject: '', resultQuery: '' };
  const fetcher = (url, init) => (globalThis.YouTrackReferenceNetwork?.fetch || fetch)(url, init);

  const setStatus = (text, kind) => { const n = $('cdr-status'); n.textContent = text; n.dataset.kind = kind || ''; };
  const showError = message => { const n = $('cdr-error'); n.textContent = message || ''; n.hidden = !message; };

  async function loadToken() {
    if (globalThis.YouTrackConfig?.getSessionToken) return globalThis.YouTrackConfig.getSessionToken();
    const session = await chrome.storage.session.get(['youtrackLiveToken', 'youtrackExplicitConnection']);
    return session.youtrackExplicitConnection === true && session.youtrackLiveToken ? session.youtrackLiveToken : null;
  }
  async function api_get(path, params, signal) {
    const token = await loadToken();
    if (!token) throw new Error('Нет подключения к YouTrack. Нажмите «Обновить подключение» или откройте отчёт иконкой расширения на вкладке YouTrack.');
    const url = new URL(path, ORIGIN + '/');
    if (url.origin !== ORIGIN || !url.pathname.startsWith('/api/')) throw new Error('Недопустимый адрес запроса');
    for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, String(v));
    const response = await fetcher(url.toString(), { signal, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (response.status === 401 || response.status === 403) throw new Error('YouTrack отклонил токен. Нажмите «Обновить подключение».');
    if (!response.ok) throw new Error(`YouTrack вернул HTTP ${response.status}`);
    return response.json();
  }
  async function pages(path, params, signal, onPage) {
    const out = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const chunk = await api_get(path, { ...params, $skip: page * PAGE, $top: PAGE }, signal);
      out.push(...chunk);
      if (onPage) onPage(page + 1, out.length);
      if (chunk.length < PAGE) return out;
    }
    throw new Error('Слишком много событий. Задайте дату «С», чтобы сузить поиск.');
  }

  async function readSettings() {
    let stored = {};
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        stored = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] || {};
      }
    } catch {}
    return { tag: stored.tag || DEFAULTS.tag, field: stored.field || DEFAULTS.field, projects: Array.isArray(stored.projects) ? stored.projects : DEFAULTS.projects, from: stored.from || '' };
  }
  const saveSettings = () => {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ [SETTINGS_KEY]: { tag: $('cdr-tag').value.trim(), field: $('cdr-field').value.trim(), projects: [...state.selected], from: $('cdr-from').value } });
      }
    } catch {}
  };

  function renderProjects() {
    const box = $('cdr-projects'), query = norm($('cdr-project-search').value);
    box.replaceChildren();
    const shown = state.projects.filter(p => !query || norm(p.name).includes(query) || norm(p.shortName).includes(query));
    for (const project of shown) {
      const checked = state.selected.has(project.id);
      const option = document.createElement('label');
      option.className = 'cdr-project-option' + (checked ? ' selected' : '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = checked;
      cb.addEventListener('change', () => {
        if (cb.checked) state.selected.add(project.id); else state.selected.delete(project.id);
        renderProjects(); saveSettings(); suggestFields();
      });
      option.append(cb, el('span', project.name, 'cdr-project-name'));
      if (project.shortName) option.append(el('span', project.shortName, 'cdr-project-key'));
      box.append(option);
    }
    if (!shown.length) box.append(el('p', state.projects.length ? 'Ничего не найдено.' : 'Проекты ещё не загружены.', 'hint'));
    $('cdr-selected-count').textContent = `Выбрано: ${state.selected.size}`;
    const toggleBtn = $('cdr-projects-toggle');
    if (toggleBtn) {
      const open = toggleBtn.getAttribute('aria-expanded') === 'true';
      toggleBtn.replaceChildren(
        el('span', `Проекты: ${state.selected.size} выбрано`),
        el('span', open ? '▴' : '▾')
      );
    }

    const miniBox = $('cdr-selected-chips');
    if (miniBox) {
      miniBox.replaceChildren();
      const selectedProjects = state.projects.filter(p => state.selected.has(p.id));
      for (const project of selectedProjects.slice(0, 4)) {
        const chip = el('button', `${project.shortName || project.name} ×`, 'cdr-mini-chip');
        chip.type = 'button';
        chip.title = `Убрать ${project.name}`;
        chip.addEventListener('click', () => {
          state.selected.delete(project.id);
          renderProjects(); saveSettings(); suggestFields();
        });
        miniBox.append(chip);
      }
      if (selectedProjects.length > 4) {
        const more = el('span', `+${selectedProjects.length - 4}`, 'cdr-mini-more');
        miniBox.append(more);
      }
    }
  }
  async function loadProjects() {
    setStatus('Загружаю проекты…');
    try {
      const all = [];
      for (let skip = 0; skip < 5000; skip += 100) {
        const chunk = await api_get('/api/admin/projects', { fields: 'id,name,shortName,archived', $skip: skip, $top: 100 });
        all.push(...chunk);
        if (chunk.length < 100) break;
      }
      state.projects = all.filter(p => !p.archived).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
      const known = new Set(state.projects.map(p => p.id));
      state.selected = new Set([...state.selected].filter(id => known.has(id)));
      renderProjects(); setStatus(`Проектов: ${state.projects.length}.`); showError('');
      suggestFields();
    } catch (error) { setStatus(''); showError(error.message); }
  }
  let suggestTimer = 0;
  function suggestFields() {
    clearTimeout(suggestTimer);
    suggestTimer = setTimeout(async () => {
      const names = new Set();
      try {
        for (const id of [...state.selected].slice(0, 10)) {
          const list = await api_get(`/api/admin/projects/${encodeURIComponent(id)}/customFields`, { fields: 'field(name)', $top: 200 });
          for (const item of list) if (item?.field?.name) names.add(item.field.name);
        }
      } catch { /* подсказки необязательны */ }
      const datalist = $('cdr-field-options');
      datalist.replaceChildren();
      for (const value of [AUTHOR, ...[...names].sort((a, b) => a.localeCompare(b, 'ru'))]) { const o = document.createElement('option'); o.value = value; datalist.append(o); }
    }, 300);
  }

  async function run() {
    if (state.running) return;
    const tag = $('cdr-tag').value.trim(), field = $('cdr-field').value.trim(), from = $('cdr-from').value;
    if (!state.selected.size) return showError('Выберите хотя бы один проект.');
    if (!tag) return showError('Укажите тег.');
    if (!field) return showError('Укажите поле для группировки.');
    showError(''); saveSettings();
    state.running = true; state.controller = new AbortController();
    $('cdr-run').disabled = true; $('cdr-stop').disabled = false; $('cdr-stop').hidden = false; $('cdr-result').hidden = true;
    const signal = state.controller.signal;
    try {
      setStatus('Читаю историю тегов…');
      const params = { categories: 'TagsCategory', fields: 'id,timestamp,author(id,login,fullName),added(id,name),target(id,idReadable,project(id,name,shortName))' };
      const selectedProjects = state.projects.filter(p => state.selected.has(p.id));
      const projectTokens = selectedProjects
        .map(p => (p.shortName || p.name || '').trim())
        .filter(Boolean)
        .map(v => (/^[A-Za-z0-9_-]+$/.test(v) ? v : `{${v.replace(/[{}]/g, '')}}`));
      if (projectTokens.length) params.issueQuery = `project: ${projectTokens.join(', ')}`;
      if (from) params.start = Date.parse(`${from}T00:00:00Z`);
      const activities = await pages('/api/activities', params, signal, (page, count) => setStatus(`История тегов: страниц ${page}, событий ${count}…`));
      const tagged = collectTagged(activities, tag, state.selected);
      const details = new Map();
      if (tagged.length && field !== AUTHOR) {
        const ids = tagged.map(i => i.idReadable).filter(id => /^[A-Za-z0-9_]+-\d+$/.test(id));
        for (let i = 0; i < ids.length; i += ISSUE_CHUNK) {
          setStatus(`Читаю поля задач: ${Math.min(i + ISSUE_CHUNK, ids.length)} из ${ids.length}…`);
          const chunk = ids.slice(i, i + ISSUE_CHUNK);
          const list = await api_get('/api/issues', { fields: 'id,idReadable,summary,customFields(name,value(name,login,fullName,presentation))', query: `issue id: ${chunk.join(', ')}`, $top: chunk.length }, signal);
          for (const issue of list) details.set(issue.id, issue);
        }
      }
      for (const issue of tagged) issue.summary = details.get(issue.id)?.summary || '';
      state.rows = aggregate(tagged, details, field);
      render(tagged.length, tag, field);
      setStatus(tagged.length ? `Готово: задач ${tagged.length}, обработано событий ${activities.length}.` : 'Задач с таким тегом не найдено.', 'ok');
    } catch (error) {
      setStatus(''); showError(error.name === 'AbortError' ? 'Остановлено.' : error.message);
    } finally { state.running = false; state.controller = null; $('cdr-run').disabled = false; $('cdr-stop').disabled = true; $('cdr-stop').hidden = true; }
  }

  const pluralTasks = n => {
    const abs = Math.abs(Number(n) || 0) % 100;
    const mod = abs % 10;
    if (abs > 10 && abs < 20) return 'задач';
    if (mod === 1) return 'задача';
    if (mod >= 2 && mod <= 4) return 'задачи';
    return 'задач';
  };

  const initials = text => {
    const parts = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(text || '?').slice(0, 2).toUpperCase();
  };

  function renderInspector() {
    const row = state.rows[state.selectedRowIndex];
    const titleEl = $('cdr-inspector-title');
    const filtersEl = $('cdr-inspector-filters');
    const listEl = $('cdr-inspector-list');
    if (!titleEl || !filtersEl || !listEl) return;
    filtersEl.replaceChildren();
    listEl.replaceChildren();
    if (!row) {
      titleEl.textContent = 'Нет данных';
      listEl.append(el('p', 'Задачи не найдены.', 'hint'));
      return;
    }
    titleEl.textContent = `${row.label} · ${row.count} ${pluralTasks(row.count)}`;
    const projects = [...new Set(row.issues.map(i => i.project).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
    if (projects.length > 1) {
      const makeFilterBtn = (label, value) => {
        const btn = el('button', label, 'cdr-inspector-filter');
        btn.type = 'button';
        btn.setAttribute('aria-pressed', String(state.inspectorProject === value));
        btn.addEventListener('click', () => { state.inspectorProject = value; renderInspector(); });
        return btn;
      };
      filtersEl.append(makeFilterBtn('Все', ''));
      for (const proj of projects) filtersEl.append(makeFilterBtn(proj, proj));
    }
    const visible = state.inspectorProject ? row.issues.filter(i => i.project === state.inspectorProject) : row.issues;
    for (const issue of visible) {
      const card = document.createElement('a');
      card.className = 'cdr-issue-card';
      card.href = `${ORIGIN}/issue/${encodeURIComponent(issue.idReadable)}`;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';
      const top = el('div', null, 'cdr-issue-card-top');
      top.append(el('span', issue.idReadable, 'cdr-issue-key'));
      if (issue.project) top.append(el('span', issue.project, 'cdr-issue-proj'));
      card.append(top);
      if (issue.summary) card.append(el('div', issue.summary, 'cdr-issue-card-summary'));
      listEl.append(card);
    }
    if (!visible.length) listEl.append(el('p', 'Нет задач в выбранном проекте.', 'hint'));
  }

  function renderMasterTable() {
    const body = $('cdr-rows');
    body.replaceChildren();
    const q = norm(state.resultQuery);
    const total = state.total;
    state.rows.forEach((row, index) => {
      if (q && !norm(row.label).includes(q)) return;
      const pct = Math.round(row.count / Math.max(total, 1) * 100);
      const tr = el('tr', null, index === state.selectedRowIndex ? 'cdr-row-selected' : '');
      tr.tabIndex = 0;
      const rankTd = el('td'); rankTd.append(el('span', String(index + 1), 'cdr-rank'));
      const nameTd = el('td', null, 'cdr-name');
      nameTd.append(el('span', initials(row.label), 'cdr-avatar'), document.createTextNode(row.label));

      const shareTd = el('td');
      const share = el('div', null, 'cdr-share');
      const track = el('div', null, 'cdr-share-track');
      const fill = el('div', null, 'cdr-share-fill');
      fill.style.width = `${pct}%`;
      fill.style.animationDelay = `${index * 30}ms`;
      track.append(fill);
      share.append(track, el('span', `${pct}%`, 'cdr-share-pct'), el('span', '›', 'cdr-row-chevron'));
      shareTd.append(share);

      tr.append(rankTd, nameTd, el('td', String(row.count), 'cdr-num'), shareTd);
      const selectRow = () => {
        state.selectedRowIndex = index;
        state.inspectorProject = '';
        renderMasterTable();
        renderInspector();
      };
      tr.addEventListener('click', selectRow);
      tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectRow(); } });
      body.append(tr);
    });
    if (!body.children.length) {
      const tr = el('tr'), td = el('td', 'Ничего не найдено.', 'hint');
      td.colSpan = 4; tr.append(td); body.append(tr);
    }
  }

  function render(total, tag, field) {
    state.total = total;
    state.selectedRowIndex = 0;
    state.inspectorProject = '';
    const kpis = $('cdr-kpis');
    if (kpis) {
      kpis.replaceChildren();
      const top = state.rows[0];
      const kpiCard = (label, value, sub) => {
        const card = el('div', null, 'cdr-kpi-card');
        card.append(el('span', label, 'cdr-kpi-label'), el('strong', String(value), 'cdr-kpi-value'));
        if (sub) card.append(el('span', sub, 'cdr-kpi-sub'));
        return card;
      };
      kpis.append(
        kpiCard('Уникальных задач', total, `Тег «${tag}»`),
        kpiCard('Групп', state.rows.length, field === AUTHOR ? 'Автор тега' : field),
        kpiCard('Лидер', top ? top.label : '—', top ? `${top.count} ${pluralTasks(top.count)}` : 'Нет данных'),
        kpiCard('Проектов', state.selected.size, 'В выборке')
      );
    }

    $('cdr-result-title').textContent = `Тег «${tag}» · ${field === AUTHOR ? 'автор тега' : field}`;
    renderMasterTable();
    renderInspector();
    $('cdr-total').textContent = `Всего уникальных задач: ${total}`;
    $('cdr-result').hidden = false;
  }

  function exportCsv() {
    const quote = v => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [['Группа', 'Задач', 'Задачи'].map(quote).join(';')];
    for (const row of state.rows) lines.push([row.label, row.count, row.issues.map(i => i.idReadable).join(' ')].map(quote).join(';'));
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = 'cdr.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function refreshConnection() {
    setStatus('Обновляю подключение…');
    const result = await chrome.runtime.sendMessage({ type: 'ensure-youtrack-session' }).catch(() => ({ ok: false }));
    if (!result?.ok) { setStatus(''); return showError('Не удалось обновить подключение. Откройте вкладку YouTrack и повторите.'); }
    await loadProjects();
  }

  const MONTH_NAMES = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const WEEKDAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  let openCal = null;
  const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const formatRu = iso => {
    if (!iso) return 'Всё время';
    const [y, m, d] = iso.split('-');
    return `${d}.${m}.${y}`;
  };
  function syncDateBtn() {
    const input = $('cdr-from'), btn = $('cdr-from-btn');
    if (input && btn) btn.textContent = formatRu(input.value);
  }
  function closeCalendar() {
    if (openCal) {
      openCal.remove();
      openCal = null;
    }
    $('cdr-from-btn')?.classList.remove('yt-date-open');
    document.removeEventListener('mousedown', outsideCalClick, true);
  }
  function outsideCalClick(e) {
    if (openCal && !openCal.contains(e.target) && e.target !== $('cdr-from-btn')) closeCalendar();
  }
  globalThis.YouTrackReferenceCalendar = Object.freeze({ close: closeCalendar });

  function openCalendar() {
    const input = $('cdr-from'), btn = $('cdr-from-btn');
    if (!input || !btn) return;
    if (openCal) { closeCalendar(); return; }
    const initial = input.value ? new Date(input.value + 'T00:00:00') : new Date();
    let viewYear = initial.getFullYear(), viewMonth = initial.getMonth();
    const popup = document.createElement('div');
    popup.className = 'yt-cal-popup';
    popup.dataset.forBtn = btn.id;
    document.body.append(popup);
    openCal = popup;
    btn.classList.add('yt-date-open');

    const paintCal = () => {
      const firstDay = new Date(viewYear, viewMonth, 1);
      const startWeekday = (firstDay.getDay() + 6) % 7;
      const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
      const selectedIso = input.value, todayIso = isoOf(new Date());

      const head = el('div', null, 'yt-cal-header');
      const prev = el('button', '‹', 'yt-cal-nav'); prev.type = 'button';
      const title = el('span', `${MONTH_NAMES[viewMonth]} ${viewYear}`, 'yt-cal-title');
      const next = el('button', '›', 'yt-cal-nav'); next.type = 'button';
      prev.addEventListener('click', e => { e.stopPropagation(); viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } paintCal(); });
      next.addEventListener('click', e => { e.stopPropagation(); viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } paintCal(); });
      head.append(prev, title, next);

      const weekdays = el('div', null, 'yt-cal-weekdays');
      for (const w of WEEKDAY_NAMES) weekdays.append(el('span', w));

      const grid = el('div', null, 'yt-cal-grid');
      for (let i = 0; i < startWeekday; i++) grid.append(el('span', null, 'yt-cal-day yt-cal-empty'));
      for (let d = 1; d <= daysInMonth; d++) {
        const dateIso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const cell = el('button', String(d), 'yt-cal-day' + (dateIso === selectedIso ? ' selected' : '') + (dateIso === todayIso ? ' today' : ''));
        cell.type = 'button';
        cell.addEventListener('click', e => {
          e.stopPropagation();
          input.value = dateIso;
          syncDateBtn();
          document.querySelectorAll('.cdr-date-presets [data-days]').forEach(b => b.setAttribute('aria-pressed', 'false'));
          saveSettings();
          closeCalendar();
        });
        grid.append(cell);
      }

      const foot = el('div', null, 'yt-cal-footer');
      const resetBtn = el('button', 'Сбросить (всё время)', 'quiet yt-cal-reset');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', e => {
        e.stopPropagation();
        input.value = '';
        syncDateBtn();
        document.querySelectorAll('.cdr-date-presets [data-days]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.days === 'all')));
        saveSettings();
        closeCalendar();
      });
      foot.append(resetBtn);

      popup.replaceChildren(head, weekdays, grid, foot);
    };

    paintCal();
    const rect = btn.getBoundingClientRect();
    popup.style.position = 'fixed';
    popup.style.top = `${rect.bottom + 6}px`;
    popup.style.left = `${rect.left}px`;
    requestAnimationFrame(() => {
      const pr = popup.getBoundingClientRect();
      if (pr.right > window.innerWidth - 8) popup.style.left = `${Math.max(8, window.innerWidth - pr.width - 8)}px`;
    });
    setTimeout(() => document.addEventListener('mousedown', outsideCalClick, true), 0);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const settings = await readSettings();
    $('cdr-tag').value = settings.tag; $('cdr-field').value = settings.field; $('cdr-from').value = settings.from;
    syncDateBtn();
    $('cdr-from-btn')?.addEventListener('click', e => { e.stopPropagation(); openCalendar(); });
    state.selected = new Set(settings.projects);
    $('cdr-project-search').addEventListener('input', renderProjects);
    $('cdr-select-all').addEventListener('click', () => { const q = norm($('cdr-project-search').value); state.projects.filter(p => !q || norm(p.name).includes(q) || norm(p.shortName).includes(q)).forEach(p => state.selected.add(p.id)); renderProjects(); saveSettings(); suggestFields(); });
    $('cdr-clear').addEventListener('click', () => { state.selected.clear(); renderProjects(); saveSettings(); });
    $('cdr-reload').addEventListener('click', loadProjects);
    $('cdr-connect').addEventListener('click', refreshConnection);
    $('cdr-run').addEventListener('click', run);
    $('cdr-stop').addEventListener('click', () => state.controller?.abort());
    $('cdr-export').addEventListener('click', exportCsv);
    $('cdr-result-search')?.addEventListener('input', e => { state.resultQuery = e.target.value; renderMasterTable(); });
    const projToggle = $('cdr-projects-toggle'), projPopover = $('cdr-projects-popover');
    if (projToggle && projPopover) {
      const closeProj = () => {
        if (projPopover.hidden) return;
        projPopover.hidden = true;
        projToggle.setAttribute('aria-expanded', 'false');
        renderProjects();
      };
      projToggle.addEventListener('click', () => {
        const nextHidden = !projPopover.hidden;
        projPopover.hidden = nextHidden;
        projToggle.setAttribute('aria-expanded', String(!nextHidden));
        renderProjects();
        if (!nextHidden) $('cdr-project-search')?.focus();
      });
      document.addEventListener('pointerdown', e => {
        if (!e.target.closest('.cdr-projects-field')) closeProj();
      });
      document.addEventListener('keydown', e => {
        if (e.key === 'Escape') closeProj();
      });
    }
    for (const id of ['cdr-tag', 'cdr-field', 'cdr-from']) $(id).addEventListener('change', saveSettings);
    const presetButtons = document.querySelectorAll('.cdr-date-presets [data-days]');
    presetButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        presetButtons.forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        const mode = btn.dataset.days;
        const now = new Date();
        if (mode === 'all') $('cdr-from').value = '';
        else if (mode === 'year') $('cdr-from').value = `${now.getFullYear()}-01-01`;
        else {
          const d = new Date(now.getTime() - Number(mode) * 86400000);
          $('cdr-from').value = d.toISOString().slice(0, 10);
        }
        syncDateBtn();
        saveSettings();
      });
    });
    $('cdr-field-options').append(Object.assign(document.createElement('option'), { value: AUTHOR }));
    renderProjects();
    if (await loadToken()) loadProjects(); else showError('Нет подключения к YouTrack. Нажмите «Обновить подключение» или откройте отчёт иконкой расширения на вкладке YouTrack.');
  });
})();
