// Grouped bar chart (completion rate per level × agent, with Wilson 95% whiskers) and summary table.
const AGENT_ORDER = ['random', 'greedy', 'mock', 'mc', 'ppo', 'jev'];
export const AGENT_LABELS = {random: 'Random', greedy: 'Greedy', mock: 'Mock', mc: 'Monte Carlo', ppo: 'PPO (DRL)', jev: 'Jev'};
const seriesColor = agent => `var(--s-${agent === 'mock' ? 'greedy' : agent})`;

const pct = v => v == null ? '—' : `${Math.round(v * 100)}%`;
const num = (v, digits = 1) => v == null ? '—' : v.toFixed(digits);
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

const sortRows = rows => [...rows].sort((a, b) => a.level - b.level || AGENT_ORDER.indexOf(a.agent) - AGENT_ORDER.indexOf(b.agent));

export function renderChart(container, rows, tooltip) {
  container.replaceChildren();
  if (!rows.length) {
    container.innerHTML = '<div class="chart-empty">Gösterilecek sonuç yok. Soldan bir simülasyon başlat.</div>';
    return;
  }
  rows = sortRows(rows);
  const levels = [...new Set(rows.map(r => r.level))];
  const agents = AGENT_ORDER.filter(a => rows.some(r => r.agent === a));

  // Legend (always shown for ≥2 series; identity never by color alone — the table repeats it).
  if (agents.length > 1) {
    const legend = document.createElement('div');
    legend.className = 'legend';
    legend.innerHTML = agents.map(a => `<span><i class="swatch" style="background:${seriesColor(a)}"></i>${AGENT_LABELS[a]}</span>`).join('');
    container.append(legend);
  }

  const W = 720, H = 300, M = {top: 12, right: 8, bottom: 40, left: 44};
  const plotW = W - M.left - M.right, plotH = H - M.top - M.bottom;
  const groupW = plotW / levels.length;
  const barW = Math.min(44, (groupW * 0.72) / agents.length - 2);
  const y = v => M.top + plotH * (1 - v);

  const svg = svgEl('svg', {viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': 'Seviye ve ajana göre tamamlama oranı'});

  for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
    svg.append(svgEl('line', {x1: M.left, x2: W - M.right, y1: y(tick), y2: y(tick), class: 'grid'}));
    const label = svgEl('text', {x: M.left - 8, y: y(tick) + 4, 'text-anchor': 'end'});
    label.textContent = `${tick * 100}%`;
    svg.append(label);
  }

  const bars = [];
  levels.forEach((level, gi) => {
    const groupX = M.left + gi * groupW;
    const clusterW = agents.length * (barW + 2) - 2;
    const startX = groupX + (groupW - clusterW) / 2;

    const label = svgEl('text', {x: groupX + groupW / 2, y: H - M.bottom + 20, 'text-anchor': 'middle', class: 'axis-title'});
    label.textContent = `Seviye ${level}`;
    svg.append(label);

    agents.forEach((agent, ai) => {
      const row = rows.find(r => r.level === level && r.agent === agent);
      if (!row || row.completion_rate == null) return;
      const x = startX + ai * (barW + 2);
      const top = y(row.completion_rate);
      const h = Math.max(0, y(0) - top);
      // Rounded data end (4px) anchored to the baseline.
      const r = Math.min(4, h, barW / 2);
      const bar = svgEl('path', {
        d: `M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${y(0)} Z`,
        fill: seriesColor(agent), class: 'bar',
      });
      svg.append(bar);
      if (row.ci95_low != null) {
        const cx = x + barW / 2;
        svg.append(svgEl('line', {x1: cx, x2: cx, y1: y(row.ci95_low), y2: y(row.ci95_high), class: 'ci'}));
        for (const v of [row.ci95_low, row.ci95_high]) svg.append(svgEl('line', {x1: cx - 4, x2: cx + 4, y1: y(v), y2: y(v), class: 'ci'}));
      }
      // Hit target larger than the mark: the full column height.
      const hit = svgEl('rect', {x: x - 1, y: M.top, width: barW + 2, height: plotH, class: 'hit'});
      hit.addEventListener('pointerenter', () => { svg.classList.add('hovering'); bar.classList.add('active'); });
      hit.addEventListener('pointermove', e => tooltip.show(e, `
        <b>Seviye ${row.level} · ${AGENT_LABELS[row.agent]}</b>
        ${row.wins} / ${row.completed_episodes} kazanç · ${pct(row.completion_rate)}<br>
        %95 aralık: ${pct(row.ci95_low)} – ${pct(row.ci95_high)}`));
      hit.addEventListener('pointerleave', () => { svg.classList.remove('hovering'); bar.classList.remove('active'); tooltip.hide(); });
      bars.push(hit);
    });
  });
  svg.append(svgEl('line', {x1: M.left, x2: W - M.right, y1: y(0), y2: y(0), stroke: 'var(--text-2)', 'stroke-width': 1}));
  bars.forEach(b => svg.append(b));
  container.append(svg);
}

export function renderTable(table, rows) {
  rows = sortRows(rows);
  const head = `<thead><tr><th>Seviye</th><th>Ajan</th><th>Kazanç</th><th>Oran</th><th>%95 aralık</th><th>Kazançta hamle</th><th>Kayıpta kalan</th><th>Ölü tahta</th></tr></thead>`;
  const body = rows.map(r => `<tr>
    <td>${r.level}</td>
    <td><i class="swatch" style="background:${seriesColor(r.agent)}"></i>${AGENT_LABELS[r.agent] ?? r.agent}</td>
    <td>${r.wins} / ${r.completed_episodes}</td>
    <td><b>${pct(r.completion_rate)}</b></td>
    <td>${pct(r.ci95_low)} – ${pct(r.ci95_high)}</td>
    <td>${num(r.mean_moves_on_wins)}</td>
    <td>${num(r.mean_remaining_on_losses)}</td>
    <td>${r.dead_boards}</td>
  </tr>`).join('');
  table.innerHTML = rows.length ? head + `<tbody>${body}</tbody>` : '';
}

export function toCsv(rows) {
  if (!rows.length) return '';
  const columns = Object.keys(rows[0]);
  return [columns.join(','), ...sortRows(rows).map(r => columns.map(k => r[k] ?? '').join(','))].join('\n') + '\n';
}
