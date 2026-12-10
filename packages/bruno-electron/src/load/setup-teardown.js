/**
 * Setup and teardown requests.
 *
 * Two scopes:
 * - 'test': run once before the load starts (in the coordinator) and once after
 *   every virtual user has finished. Variables set by setup reach every user;
 *   teardown sees setup's variables, not ones set during the test.
 * - 'user': run once per virtual user, before its first iteration and after its
 *   last (for example: log in once, loop, log out).
 *
 * Setup and teardown requests are not counted in the load metrics; their
 * results are reported separately.
 */
const { cloneDeep } = require('lodash');

const SETUP_OPTIONS = { runScripts: true, runPostResponseVars: true, runAssertions: true, runTests: true, parseResponseBody: true };

const isFailure = (result) => Boolean(
  result.cancelled
  || result.errorKind
  || result.scriptErrors?.length
  || (typeof result.status === 'number' && result.status >= 400)
);

const describeFailure = (result) => {
  if (result.cancelled) return 'Cancelled';
  if (result.errorKind === 'transport') return result.code ? `${result.code} ${result.error || ''}`.trim() : result.error || 'Request failed';
  if (result.errorKind === 'script' || result.scriptErrors?.length) return result.error || result.scriptErrors?.[0]?.message || 'Script error';
  if (result.status >= 400) return `${result.status} ${result.statusText || ''}`.trim();
  return result.error || 'Failed';
};

// Runs the items in order. Stops at the first failure when `stopOnFailure` is set.
const runItemsInOrder = async ({ engine, context, items, signal, stopOnFailure = false }) => {
  const results = [];
  for (const item of items) {
    if (signal?.aborted) break;
    const result = await engine.runRequest({ item: cloneDeep(item), context, signal, options: SETUP_OPTIONS });
    const failed = isFailure(result);
    results.push({
      name: item.name,
      status: result.status ?? null,
      durationMs: typeof result.durationMs === 'number' ? Math.round(result.durationMs) : null,
      ok: !failed,
      error: failed ? describeFailure(result) : null
    });
    if (failed && stopOnFailure) break;
  }
  return { results, failed: results.some((result) => !result.ok) };
};

module.exports = { runItemsInOrder, isFailure, describeFailure };
