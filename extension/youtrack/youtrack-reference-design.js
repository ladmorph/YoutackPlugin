// Presentation only. Never aggregates, rounds, filters or changes exported data.
(() => {
  'use strict';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const COLOR_MAP = { '#dc2626': 'var(--danger, #ef4444)', '#16a34a': 'var(--ok, #22c55e)', '#f59e0b': 'var(--accent, #6366f1)' };
  const FONT = "var(--font-sans, 'Inter', 'Segoe UI', Arial, sans-serif)";

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function niceMax(values) {
    const raw = Math.max(100, ...values.map(v => (Number.isFinite(Number(v)) ? Number(v) : 0)));
    const step = raw <= 120 ? 20 : raw <= 250 ? 50 : 100;
    return Math.ceil((raw * 1.1) / step) * step;
  }

  function plot(target, traces, layout) {
    const container = typeof target === 'string' ? document.getElementById(target) : target;
    if (!container) return;
    container.textContent = '';

    const trace = (Array.isArray(traces) ? traces[0] : null) || {};
    const labels = Array.isArray(trace.x) ? trace.x : [];
    const values = Array.isArray(trace.y) ? trace.y.map(v => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0)) : [];
    const texts = Array.isArray(trace.text) ? trace.text : values.map(v => `${v}%`);
    const rawColors = Array.isArray(trace.marker?.color) ? trace.marker.color : [];

    if (!labels.length) return;

    const width = Math.max(680, Math.min(1120, labels.length * 110 + 140));
    const height = 340;
    const pad = { top: 32, right: 24, bottom: 72, left: 68 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const yMax = niceMax(values);
    const tickCount = 5;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      width: '100%',
      height: 'auto',
      role: 'img',
      'aria-label': 'График утилизации бизнес-емкости по проектам',
      style: `display:block;max-width:100%;font-family:${FONT};background:transparent;`
    });

    const yTitleText = typeof layout?.yaxis?.title === 'string'
      ? layout.yaxis.title
      : layout?.yaxis?.title?.text || '';
    if (yTitleText) {
      svg.append(svgEl('text', {
        x: 18,
        y: pad.top + plotH / 2,
        fill: 'var(--text-secondary, #a1a1aa)',
        'font-size': 13,
        'text-anchor': 'middle',
        transform: `rotate(-90 18 ${pad.top + plotH / 2})`
      }, yTitleText));
    }

    for (let i = 0; i <= tickCount; i++) {
      const val = Math.round((yMax / tickCount) * i);
      const y = pad.top + plotH - (val / yMax) * plotH;
      svg.append(svgEl('line', {
        x1: pad.left,
        y1: y,
        x2: width - pad.right,
        y2: y,
        stroke: i === 0 ? 'var(--border-strong, rgba(255,255,255,0.14))' : 'var(--border, rgba(255,255,255,0.08))',
        'stroke-width': 1
      }));
      svg.append(svgEl('text', {
        x: pad.left - 10,
        y: y + 4,
        fill: 'var(--text-secondary, #a1a1aa)',
        'font-size': 12,
        'text-anchor': 'end'
      }, val));
    }

    const slotW = plotW / labels.length;
    const barW = Math.max(22, Math.min(64, slotW * 0.5));

    labels.forEach((label, idx) => {
      const val = values[idx] || 0;
      const barH = (val / yMax) * plotH;
      const cx = pad.left + slotW * idx + slotW / 2;
      const x = cx - barW / 2;
      const y = pad.top + plotH - barH;
      const rawColor = rawColors[idx] || '#16a34a';
      const fill = COLOR_MAP[rawColor] || rawColor;

      const group = svgEl('g');
      group.append(svgEl('title', {}, `${label}: ${val}%`));

      if (barH > 0) {
        const radius = Math.min(6, barW / 2, barH);
        const pathD = [
          `M ${x} ${y + barH}`,
          `L ${x} ${y + radius}`,
          `Q ${x} ${y} ${x + radius} ${y}`,
          `L ${x + barW - radius} ${y}`,
          `Q ${x + barW} ${y} ${x + barW} ${y + radius}`,
          `L ${x + barW} ${y + barH}`,
          'Z'
        ].join(' ');
        group.append(svgEl('path', {
          d: pathD,
          fill,
          class: 'yt-svg-bar',
          style: `transform-origin: center ${pad.top + plotH}px; animation-delay: ${idx * 45}ms;`
        }));
      }

      group.append(svgEl('text', {
        x: cx,
        y: Math.max(16, y - 8),
        fill: 'var(--text, #f4f4f6)',
        'font-size': 13,
        'font-weight': 600,
        'text-anchor': 'middle'
      }, texts[idx] ?? `${val}%`));

      const labelStr = String(label ?? '');
      const maxChars = Math.max(10, Math.floor(slotW / 7.5));
      const shortLabel = labelStr.length > maxChars ? `${labelStr.slice(0, maxChars - 1)}…` : labelStr;
      const xText = svgEl('text', {
        x: cx,
        y: pad.top + plotH + 22,
        fill: 'var(--text, #f4f4f6)',
        'font-size': 12.5,
        'text-anchor': 'middle'
      }, shortLabel);
      xText.append(svgEl('title', {}, labelStr));
      group.append(xText);

      svg.append(group);
    });

    container.append(svg);
  }

  globalThis.YouTrackReferenceDesign = Object.freeze({ plot });
})();
