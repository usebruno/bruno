import { toRequestsCsv, toTimelineCsv, toMarkdown, toHtml, statusCategory, describeProfile, exportFileBaseName } from './index';

const report = {
  mode: 'scenario',
  profile: { type: 'per-user-iterations', vus: 10, iterations: 5 },
  startedAt: Date.UTC(2026, 10, 17, 9, 30, 0),
  durationSec: 4.2,
  stoppedEarly: false,
  totals: { count: 100, rps: 23.8, failed: 1, errorRate: 0.01, checksFailed: 0, iterationsCompleted: 50, latency: { mean: 40, p50: 35, p90: 80, p95: 95, p99: 140, max: 210 } },
  byRequest: [
    {
      name: 'Create order, "fast"', count: 100, rps: 23.8, failed: 1, errorRate: 0.01, httpErrors: 1, transportErrors: 0, scriptErrors: 0, checksFailed: 0,
      statuses: { 201: 99, 503: 1 }, latency: { mean: 40, p50: 35, p90: 80, p95: 95, p99: 140, max: 210 },
      errors: [{ message: 'HTTP: 503 Service Unavailable', count: 1 }]
    }
  ],
  timeline: [
    { second: 0, rps: 20, activeVirtualUsers: 10, errorRate: 0, checksFailed: 0, latency: { mean: 30, p50: 30, p90: 60, p95: 70, p99: 90 }, machine: { cpuPercent: 12.34, memoryMb: 210.4 } },
    { second: 1, rps: 25, activeVirtualUsers: 10, errorRate: 0.04, checksFailed: 0, latency: { mean: 45, p50: 40, p90: 90, p95: 99, p99: 150 }, saturated: true }
  ],
  thresholds: [{ metric: 'p95', op: '<', value: 500, actual: 95, passed: true }],
  virtualUsers: { configured: 10, peakActive: 10, started: 10 },
  machine: { peakCpuPercent: 40, peakMemoryMb: 300 },
  warnings: ['<b>saturated</b>']
};

describe('load test exporters', () => {
  it('classifies status codes', () => {
    expect([200, 201, 302, 404, 429, 500, 503].map(statusCategory)).toEqual(['success', 'success', 'neutral', 'warning', 'warning', 'error', 'error']);
  });

  it('describes profiles in plain words', () => {
    expect(describeProfile(report.profile)).toBe('Iterations per user: 10 users × 5 iterations');
    expect(describeProfile({ type: 'shared-iterations', vus: 3, iterations: 7 })).toBe('Shared iterations: 7 iterations shared by 3 users');
  });

  it('builds a safe file name', () => {
    expect(exportFileBaseName(report, 'My API / v2')).toBe('load-test-my-api-v2-2026-11-17-09-30-00');
  });

  it('writes the per-request CSV with quoting', () => {
    const lines = toRequestsCsv(report).trim().split('\r\n');
    expect(lines[0]).toBe('request,count,requests_per_second,mean_ms,p50_ms,p90_ms,p95_ms,p99_ms,max_ms,http_errors,transport_errors,script_errors,checks_failed,error_rate,status_codes');
    expect(lines[1]).toBe('"Create order, ""fast""",100,23.8,40,35,80,95,140,210,1,0,0,0,0.01,201:99 503:1');
  });

  it('writes one CSV row per second', () => {
    const lines = toTimelineCsv(report).trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('0,10,20,30,30,60,70,90,0,0,12.3,210,no');
    expect(lines[2].endsWith(',yes')).toBe(true);
  });

  it('writes a Markdown summary with a request table', () => {
    const markdown = toMarkdown(report, { collectionName: 'Shop' });
    expect(markdown).toContain('# Load test: Shop');
    expect(markdown).toContain('✅ p95 latency < 500 ms (actual 95 ms)');
    expect(markdown).toContain('| Create order, "fast" | 100 | 23.8 |');
    expect(markdown).toContain('HTTP: 503 Service Unavailable ×1');
  });

  it('writes a self-contained HTML report and escapes names', () => {
    const html = toHtml(report, { collectionName: '<Shop>' });
    expect(html).toContain('<title>Load test: &lt;Shop&gt;</title>');
    expect(html).toContain('&lt;b&gt;saturated&lt;/b&gt;');
    expect(html).toContain('class="chip error">503 × 1');
    expect(html).toContain('class="chip success">201 × 99');
    expect(html).not.toMatch(/<script/i);
    expect((html.match(/<svg/g) || []).length).toBe(4);
  });
});
