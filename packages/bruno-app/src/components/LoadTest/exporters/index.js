/**
 * Turns a load-test report into shareable files: JSON, CSV, Markdown and a
 * self-contained HTML page (also used to print a PDF).
 */

const PROFILE_LABELS = {
  'fixed': 'Fixed users',
  'ramp': 'Ramp',
  'arrival-rate': 'Arrival rate',
  'burst': 'Burst',
  'per-user-iterations': 'Iterations per user',
  'shared-iterations': 'Shared iterations'
};

const THRESHOLD_LABELS = {
  p50: 'p50 latency',
  p90: 'p90 latency',
  p95: 'p95 latency',
  p99: 'p99 latency',
  errorRate: 'Error rate',
  checksFailed: 'Checks failed',
  rps: 'Requests/s'
};

const round = (value, digits = 1) => (value === null || value === undefined ? null : Number(value.toFixed(digits)));
const ms = (value) => (value === null || value === undefined ? '–' : value < 10 ? `${value.toFixed(1)} ms` : `${Math.round(value)} ms`);
const percent = (value) => `${((value || 0) * 100).toFixed(2)}%`;
const rate = (value) => (value === null || value === undefined ? '–' : value.toFixed(1));

const describeThreshold = (threshold) => {
  const format = threshold.metric === 'errorRate' ? percent : /^p\d+$/.test(threshold.metric) ? ms : (value) => `${value}`;
  return `${THRESHOLD_LABELS[threshold.metric] || threshold.metric} ${threshold.op} ${format(threshold.value)} (actual ${format(threshold.actual)})`;
};

export const statusCategory = (status) => {
  const code = Number(status);
  if (code >= 200 && code < 300) return 'success';
  if (code >= 500) return 'error';
  if (code >= 400) return 'warning';
  return 'neutral';
};

export const describeProfile = (profile = {}) => {
  const label = PROFILE_LABELS[profile.type] || profile.type;
  switch (profile.type) {
    case 'fixed':
      return `${label}: ${profile.vus} users for ${profile.durationSec} s`;
    case 'ramp':
      return `${label}: ${profile.stages.map((stage) => `${stage.target} users over ${stage.durationSec} s`).join(', then ')}`;
    case 'arrival-rate':
      return `${label}: ${profile.rate} iterations/s for ${profile.durationSec} s, up to ${profile.maxVUs} users`;
    case 'burst':
      return `${label}: ${profile.vus} users at once`;
    case 'per-user-iterations':
      return `${label}: ${profile.vus} users × ${profile.iterations} iterations`;
    case 'shared-iterations':
      return `${label}: ${profile.iterations} iterations shared by ${profile.vus} users`;
    default:
      return label;
  }
};

export const exportFileBaseName = (report, collectionName = 'collection') => {
  const safeName = collectionName.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'collection';
  const stamp = new Date(report.startedAt || Date.now()).toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `load-test-${safeName}-${stamp}`;
};

export const toJson = (report, meta = {}) => JSON.stringify({ collection: meta.collectionName, ...report }, null, 2);

const csvCell = (value) => {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const toCsv = (header, rows) => [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';

export const toRequestsCsv = (report) => toCsv(
  ['request', 'count', 'requests_per_second', 'mean_ms', 'p50_ms', 'p90_ms', 'p95_ms', 'p99_ms', 'max_ms', 'http_errors', 'transport_errors', 'script_errors', 'checks_failed', 'error_rate', 'status_codes'],
  report.byRequest.map((row) => [
    row.name,
    row.count,
    round(row.rps, 2),
    round(row.latency.mean, 2),
    round(row.latency.p50, 2),
    round(row.latency.p90, 2),
    round(row.latency.p95, 2),
    round(row.latency.p99, 2),
    round(row.latency.max, 2),
    row.httpErrors,
    row.transportErrors,
    row.scriptErrors,
    row.checksFailed,
    round(row.errorRate, 4),
    Object.entries(row.statuses).map(([status, count]) => `${status}:${count}`).join(' ')
  ])
);

export const toTimelineCsv = (report) => toCsv(
  ['second', 'active_users', 'requests_per_second', 'mean_ms', 'p50_ms', 'p90_ms', 'p95_ms', 'p99_ms', 'error_rate', 'checks_failed', 'generator_cpu_percent', 'generator_memory_mb', 'saturated'],
  report.timeline.map((point) => [
    point.second,
    point.activeVirtualUsers,
    point.rps,
    round(point.latency?.mean, 2),
    round(point.latency?.p50, 2),
    round(point.latency?.p90, 2),
    round(point.latency?.p95, 2),
    round(point.latency?.p99, 2),
    round(point.errorRate, 4),
    point.checksFailed,
    round(point.machine?.cpuPercent, 1),
    round(point.machine?.memoryMb, 0),
    point.saturated ? 'yes' : 'no'
  ])
);

const markdownCell = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

export const toMarkdown = (report, meta = {}) => {
  const { totals } = report;
  const lines = [];
  lines.push(`# Load test: ${meta.collectionName || 'collection'}`);
  lines.push('');
  lines.push(`- **Started:** ${new Date(report.startedAt).toLocaleString()}`);
  lines.push(`- **Mode:** ${report.mode === 'quick' ? 'Quick' : 'Scenario'} · **Profile:** ${describeProfile(report.profile)}`);
  lines.push(`- **Duration:** ${report.durationSec.toFixed(1)} s · **Requests:** ${totals.count} · **Req/s:** ${rate(totals.rps)} · **Iterations:** ${totals.iterationsCompleted}`);
  lines.push(`- **Response time:** avg ${ms(totals.latency.mean)} · p90 ${ms(totals.latency.p90)} · p95 ${ms(totals.latency.p95)} · p99 ${ms(totals.latency.p99)} · max ${ms(totals.latency.max)}`);
  lines.push(`- **Failed:** ${totals.failed} (${percent(totals.errorRate)}) · **Checks failed:** ${totals.checksFailed}`);
  if (report.machine) lines.push(`- **Load generator:** peak CPU ${Math.round(report.machine.peakCpuPercent)}% · peak memory ${Math.round(report.machine.peakMemoryMb)} MB`);
  if (report.virtualUsers) lines.push(`- **Virtual users:** ${report.virtualUsers.peakActive} of ${report.virtualUsers.configured} active at peak`);
  if (report.burst) lines.push(`- **Burst:** all ${report.burst.users} users started within ${Math.round(report.burst.startSpreadMs)} ms`);

  if (report.thresholds.length) {
    lines.push('', '## Thresholds', '');
    report.thresholds.forEach((threshold) => {
      lines.push(`- ${threshold.passed ? '✅' : '❌'} ${describeThreshold(threshold)}`);
    });
  }

  lines.push('', '## Requests', '');
  lines.push('| Request | Count | Req/s | p50 | p95 | p99 | Max | HTTP errors | Transport errors | Script errors | Checks failed | Status codes |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|');
  report.byRequest.forEach((row) => {
    lines.push(`| ${markdownCell(row.name)} | ${row.count} | ${rate(row.rps)} | ${ms(row.latency.p50)} | ${ms(row.latency.p95)} | ${ms(row.latency.p99)} | ${ms(row.latency.max)} | ${row.httpErrors} | ${row.transportErrors} | ${row.scriptErrors} | ${row.checksFailed} | ${Object.entries(row.statuses).map(([status, count]) => `${status}×${count}`).join(' ')} |`);
  });

  const withErrors = report.byRequest.filter((row) => row.errors?.length);
  if (withErrors.length) {
    lines.push('', '## Errors', '');
    withErrors.forEach((row) => row.errors.forEach((error) => lines.push(`- **${markdownCell(row.name)}:** ${markdownCell(error.message)} ×${error.count}`)));
  }

  if (report.warnings.length) {
    lines.push('', '## Warnings', '');
    report.warnings.forEach((warning) => lines.push(`- ${warning}`));
  }

  return `${lines.join('\n')}\n`;
};

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const niceMax = (value) => {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  return (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude;
};

// A small static line chart for the HTML report: one measure, its own axis.
const svgChart = (title, values, format) => {
  const width = 520;
  const height = 120;
  const left = 56;
  const plotWidth = width - left - 8;
  const present = values.filter((value) => value !== null && value !== undefined);
  const max = niceMax(present.length ? Math.max(...present) : 0);
  let path = '';
  let penDown = false;
  values.forEach((value, index) => {
    if (value === null || value === undefined) {
      penDown = false;
      return;
    }
    const x = left + (values.length > 1 ? (index / (values.length - 1)) * plotWidth : plotWidth / 2);
    const y = 10 + (1 - Math.min(value, max) / max) * (height - 30);
    path += `${penDown ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)} `;
    penDown = true;
  });
  const grid = [0, 0.5, 1].map((fraction) => {
    const y = 10 + fraction * (height - 30);
    return `<line x1="${left}" x2="${width - 8}" y1="${y}" y2="${y}" class="grid"/><text x="${left - 6}" y="${y + 3}" text-anchor="end">${escapeHtml(format(max * (1 - fraction)))}</text>`;
  }).join('');
  const last = values.length - 1;
  const xLabels = [0, 0.5, 1].map((fraction) => {
    const x = left + fraction * plotWidth;
    return `<text x="${x}" y="${height - 4}" text-anchor="${fraction === 0 ? 'start' : fraction === 1 ? 'end' : 'middle'}">${Math.round(fraction * last)}s</text>`;
  }).join('');
  return `<figure><figcaption>${escapeHtml(title)}</figcaption><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(title)}">${grid}<path d="${path.trim()}" class="series"/>${xLabels}</svg></figure>`;
};

export const toHtml = (report, meta = {}) => {
  const { totals } = report;
  const title = `Load test: ${meta.collectionName || 'collection'}`;
  const statusChips = (statuses) => Object.entries(statuses)
    .map(([status, count]) => `<span class="chip ${statusCategory(status)}">${escapeHtml(status)} × ${count}</span>`)
    .join(' ');
  const tile = (label, value, tone = '') => `<div class="tile"><div class="label">${escapeHtml(label)}</div><div class="value ${tone}">${escapeHtml(value)}</div></div>`;
  const charts = report.timeline.length > 1
    ? `<section class="charts">
        ${svgChart('Active users', report.timeline.map((point) => point.activeVirtualUsers ?? null), (value) => `${Math.round(value)}`)}
        ${svgChart('Throughput (requests/s)', report.timeline.map((point) => point.rps ?? 0), (value) => `${Math.round(value)}/s`)}
        ${svgChart('Response time (p95)', report.timeline.map((point) => point.latency?.p95 ?? null), (value) => ms(value))}
        ${svgChart('Error rate (%)', report.timeline.map((point) => (point.rps ? (point.errorRate || 0) * 100 : null)), (value) => `${value.toFixed(1)}%`)}
      </section>`
    : '<p class="muted">The run finished within a second, so there is no timeline.</p>';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { --ink: #1f2328; --muted: #656d76; --line: #d8dee4; --surface: #ffffff; --series: #2f6fb3; --pass: #1a7f37; --warn: #9a6700; --fail: #cf222e; }
  @media (prefers-color-scheme: dark) { :root { --ink: #e6edf3; --muted: #9198a1; --line: #30363d; --surface: #0d1117; --series: #6ca4e8; --pass: #3fb950; --warn: #d29922; --fail: #f85149; } }
  body { margin: 0; padding: 24px; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; color: var(--ink); background: var(--surface); }
  h1 { font-size: 20px; margin: 0 0 4px; } h2 { font-size: 15px; margin: 24px 0 8px; }
  .muted { color: var(--muted); }
  .tiles { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
  .tile { border: 1px solid var(--line); border-radius: 6px; padding: 8px 12px; min-width: 110px; }
  .tile .label { font-size: 12px; color: var(--muted); } .tile .value { font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .pass { color: var(--pass); } .fail { color: var(--fail); }
  .charts { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 24px; }
  @media (max-width: 700px) { .charts { grid-template-columns: 1fr; } }
  figure { margin: 0; } figcaption { font-weight: 600; font-size: 13px; margin-bottom: 4px; }
  svg { width: 100%; height: auto; } svg text { font-size: 10px; fill: var(--muted); }
  svg .grid { stroke: var(--line); stroke-width: 1; } svg .series { fill: none; stroke: var(--series); stroke-width: 2; stroke-linejoin: round; }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { padding: 6px 8px; border-bottom: 1px solid var(--line); text-align: right; white-space: nowrap; }
  td:last-child { white-space: normal; } th:first-child, td:first-child { text-align: left; }
  th { font-weight: 500; color: var(--muted); }
  .chip { display: inline-block; padding: 0 6px; border-radius: 4px; border: 1px solid currentColor; font-size: 12px; }
  .chip.success { color: var(--pass); } .chip.warning { color: var(--warn); } .chip.error { color: var(--fail); } .chip.neutral { color: var(--muted); }
  ul { padding-left: 20px; }
  @media print { body { padding: 0; } .charts { grid-template-columns: 1fr 1fr; } }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<div class="muted">${escapeHtml(new Date(report.startedAt).toLocaleString())} · ${report.mode === 'quick' ? 'Quick' : 'Scenario'} · ${escapeHtml(describeProfile(report.profile))} · ${report.durationSec.toFixed(1)} s${report.stoppedEarly ? ' · stopped early' : ''}</div>

<div class="tiles">
  ${tile('Requests', totals.count)}
  ${tile('Req/s', rate(totals.rps))}
  ${tile('Avg', ms(totals.latency.mean))}
  ${tile('p90', ms(totals.latency.p90))}
  ${tile('p95', ms(totals.latency.p95))}
  ${tile('p99', ms(totals.latency.p99))}
  ${tile('Failed', `${totals.failed} (${percent(totals.errorRate)})`, totals.failed ? 'fail' : '')}
  ${tile('Checks failed', totals.checksFailed, totals.checksFailed ? 'fail' : '')}
  ${report.virtualUsers ? tile('Peak users', `${report.virtualUsers.peakActive} / ${report.virtualUsers.configured}`) : ''}
  ${report.machine ? tile('Generator peak CPU', `${Math.round(report.machine.peakCpuPercent)}%`) : ''}
</div>

${report.thresholds.length ? `<h2>Thresholds</h2><ul>${report.thresholds.map((threshold) => `<li class="${threshold.passed ? 'pass' : 'fail'}">${threshold.passed ? '✓' : '✗'} ${escapeHtml(describeThreshold(threshold))}</li>`).join('')}</ul>` : ''}

<h2>Over time</h2>
${charts}

<h2>Requests</h2>
<table>
  <thead><tr><th>Request</th><th>Count</th><th>Req/s</th><th>p50</th><th>p95</th><th>p99</th><th>Max</th><th>HTTP errors</th><th>Transport errors</th><th>Script errors</th><th>Checks failed</th><th>Status codes</th></tr></thead>
  <tbody>
    ${report.byRequest.map((row) => `<tr><td>${escapeHtml(row.name)}</td><td>${row.count}</td><td>${rate(row.rps)}</td><td>${ms(row.latency.p50)}</td><td>${ms(row.latency.p95)}</td><td>${ms(row.latency.p99)}</td><td>${ms(row.latency.max)}</td><td>${row.httpErrors}</td><td>${row.transportErrors}</td><td>${row.scriptErrors}</td><td>${row.checksFailed}</td><td>${statusChips(row.statuses)}</td></tr>`).join('')}
  </tbody>
</table>

${report.byRequest.some((row) => row.errors?.length) ? `<h2>Errors</h2><ul>${report.byRequest.flatMap((row) => (row.errors || []).map((error) => `<li><strong>${escapeHtml(row.name)}:</strong> <span class="fail">${escapeHtml(error.message)}</span> × ${error.count}</li>`)).join('')}</ul>` : ''}
${report.warnings.length ? `<h2>Warnings</h2><ul>${report.warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join('')}</ul>` : ''}
<p class="muted">Generated by Bruno.</p>
</body>
</html>
`;
};

export const EXPORT_FORMATS = [
  { value: 'json', label: 'JSON', extension: 'json', build: toJson },
  { value: 'csv-requests', label: 'CSV (requests)', extension: 'csv', suffix: '-requests', build: toRequestsCsv },
  { value: 'csv-timeline', label: 'CSV (per second)', extension: 'csv', suffix: '-timeline', build: toTimelineCsv },
  { value: 'markdown', label: 'Markdown', extension: 'md', build: toMarkdown },
  { value: 'html', label: 'HTML', extension: 'html', build: toHtml },
  { value: 'pdf', label: 'PDF', extension: 'pdf', build: toHtml }
];
