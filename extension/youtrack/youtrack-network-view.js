(() => {
  let revision = 0;
  let allRows = [];
  let activeFilter = 'all';
  let searchQuery = '';

  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };

  function categorize(row) {
    if (row.state === 'error') return 'error';
    if (row.method === 'TOKEN' || row.state === 'token') return 'token';
    if (row.source === 'cdr' || String(row.path || '').includes('activities')) return 'cdr';
    return 'report';
  }

  function sourceLabel(row) {
    if (row.method === 'TOKEN') return 'Сессия';
    if (row.source === 'cdr' || String(row.path || '').includes('activities')) return 'ЦДР';
    return 'Отчёт';
  }

  function statusInfo(row) {
    if (row.state === 'pending') return { text: 'Выполняется', cls: 'is-pending' };
    if (row.state === 'token') return { text: 'Токен обновлён', cls: 'is-ok' };
    if (row.state === 'error') return { text: row.status ? `Ошибка · HTTP ${row.status}` : 'Ошибка', cls: 'is-error' };
    if (row.status >= 200 && row.status < 300) return { text: `${row.status} OK`, cls: 'is-ok' };
    return { text: row.status ? `HTTP ${row.status}` : '—', cls: '' };
  }

  function renderKpis(rows) {
    const kpiEl = document.getElementById('net-kpis');
    if (!kpiEl) return;
    kpiEl.replaceChildren();
    const total = rows.length;
    const okCount = rows.filter(r => r.state === 'token' || (r.state !== 'error' && r.status >= 200 && r.status < 300)).length;
    const errCount = rows.filter(r => r.state === 'error').length;
    const timed = rows.filter(r => typeof r.ms === 'number' && Number.isFinite(r.ms));
    const avgMs = timed.length ? Math.round(timed.reduce((s, r) => s + r.ms, 0) / timed.length) : null;
    const okPct = total > 0 ? (okCount / total * 100).toFixed(1) : '0.0';

    const card = (label, value, sub, subCls) => {
      const c = el('article', null, 'yt-kpi-card');
      c.append(el('span', label, 'yt-kpi-label'));
      const main = el('div', null, 'yt-kpi-main');
      main.append(el('span', String(value), 'yt-kpi-value'));
      if (sub) main.append(el('span', sub, 'yt-kpi-sub' + (subCls ? ' ' + subCls : '')));
      c.append(main);
      return c;
    };

    kpiEl.append(
      card('Всего запросов', total, 'За сессию'),
      card('Успешно (2xx)', okCount, total > 0 ? `${okPct}%` : '—', 'ok'),
      card('Ошибки', errCount, errCount > 0 ? 'Требует внимания' : 'Без ошибок', errCount > 0 ? 'danger' : ''),
      card('Среднее время', avgMs !== null ? `${avgMs} мс` : '—', timed.length ? `по ${timed.length} зап.` : '')
    );
  }

  function updateFilterCounts(rows) {
    const counts = { all: rows.length, error: 0, report: 0, cdr: 0, token: 0 };
    for (const r of rows) {
      if (r.state === 'error') counts.error++;
      if (r.method === 'TOKEN' || r.state === 'token') counts.token++;
      else if (r.source === 'cdr' || String(r.path || '').includes('activities')) counts.cdr++;
      else counts.report++;
    }
    document.querySelectorAll('.net-filter-count[data-count]').forEach(span => {
      const key = span.dataset.count;
      if (key in counts) span.textContent = String(counts[key]);
    });
  }

  function getFilteredRows() {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter(row => {
      if (activeFilter !== 'all') {
        if (activeFilter === 'error' && row.state !== 'error') return false;
        if (activeFilter === 'token' && row.method !== 'TOKEN' && row.state !== 'token') return false;
        if (activeFilter === 'cdr' && !(row.source === 'cdr' || String(row.path || '').includes('activities'))) return false;
        if (activeFilter === 'report' && (row.method === 'TOKEN' || row.state === 'token' || row.source === 'cdr' || String(row.path || '').includes('activities'))) return false;
      }
      if (q) {
        const path = String(row.path || '').toLowerCase();
        const method = String(row.method || '').toLowerCase();
        if (!path.includes(q) && !method.includes(q)) return false;
      }
      return true;
    });
  }

  function paintTable() {
    const body = document.getElementById('reference-network-rows');
    if (!body) return;
    body.replaceChildren();
    const filtered = getFilteredRows();
    const maxMs = Math.max(200, ...allRows.map(r => typeof r.ms === 'number' ? r.ms : 0));

    for (const row of filtered) {
      const tr = document.createElement('tr');
      if (row.state === 'error') tr.className = 'net-row-error';

      const timeTd = el('td', new Date(row.at).toLocaleTimeString('ru-RU'), 'net-mono');
      const srcTd = el('td');
      srcTd.append(el('span', sourceLabel(row), 'net-badge'));

      const reqTd = el('td', null, 'net-mono');
      const isToken = row.method === 'TOKEN';
      const methodBadge = el('span', row.method || 'GET', 'net-method-pill' + (isToken ? ' is-token' : ''));
      const pathText = el('span', isToken ? 'Авторизация получена' : (row.path || '—'));
      reqTd.append(methodBadge, pathText);

      const pageText = [row.top != null ? `top ${row.top}` : '', row.skip != null ? `skip ${row.skip}` : ''].filter(Boolean).join(' · ') || '—';
      const pageTd = el('td', pageText, 'net-mono');

      const st = statusInfo(row);
      const statusTd = el('td');
      statusTd.append(el('span', st.text, 'net-status-pill' + (st.cls ? ' ' + st.cls : '')));

      const msTd = el('td');
      if (typeof row.ms === 'number' && Number.isFinite(row.ms)) {
        const wrap = el('div', null, 'net-time-cell');
        wrap.append(el('span', `${row.ms} мс`));
        const wf = el('div', null, 'net-waterfall');
        const fill = el('div', null, 'net-waterfall-fill ' + (row.ms < 200 ? 'fast' : row.ms <= 500 ? 'med' : 'slow'));
        fill.style.width = `${Math.max(8, Math.min(100, Math.round(row.ms / maxMs * 100)))}%`;
        wf.append(fill);
        wrap.append(wf);
        msTd.append(wrap);
      } else {
        msTd.textContent = '—';
      }

      tr.append(timeTd, srcTd, reqTd, pageTd, statusTd, msTd);
      body.append(tr);
    }

    if (!body.children.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.textContent = allRows.length
        ? 'Нет запросов, подходящих под выбранный фильтр.'
        : 'Запросов пока нет. Запустите загрузку в отчёте — события появятся здесь автоматически.';
      tr.append(td);
      body.append(tr);
    }
  }

  async function render() {
    const n = ++revision;
    let stored = {};
    try {
      stored = (await chrome.storage?.session?.get('youtrackRequestLog')) || {};
    } catch {}
    if (n !== revision) return;
    allRows = Array.isArray(stored.youtrackRequestLog) ? stored.youtrackRequestLog : [];
    renderKpis(allRows);
    updateFilterCounts(allRows);
    paintTable();
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.net-filter-btn[data-net-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.netFilter || 'all';
        document.querySelectorAll('.net-filter-btn[data-net-filter]').forEach(b => {
          b.setAttribute('aria-pressed', String(b === btn));
        });
        paintTable();
      });
    });

    document.getElementById('net-search')?.addEventListener('input', e => {
      searchQuery = e.target.value;
      paintTable();
    });

    const copyBtn = document.getElementById('net-copy');
    copyBtn?.addEventListener('click', async () => {
      const lines = getFilteredRows().map(r => {
        const t = new Date(r.at).toLocaleTimeString('ru-RU');
        const st = statusInfo(r).text;
        const ms = typeof r.ms === 'number' ? `${r.ms}мс` : '—';
        return `${t}\t${sourceLabel(r)}\t${r.method || 'GET'}\t${r.path || 'Авторизация'}\t${st}\t${ms}`;
      });
      try {
        await navigator.clipboard.writeText(lines.join('\n') || 'Лог пуст');
        const prev = copyBtn.textContent;
        copyBtn.textContent = 'Скопировано';
        setTimeout(() => { copyBtn.textContent = prev; }, 1500);
      } catch {}
    });

    document.getElementById('reference-network-clear')?.addEventListener('click', () => {
      try { chrome.runtime?.sendMessage({ type: 'youtrack-request-clear' }); } catch {}
    });

    try {
      chrome.storage?.onChanged?.addListener((c, a) => {
        if (a === 'session' && c.youtrackRequestLog) render();
      });
    } catch {}

    render();
  });
})();
