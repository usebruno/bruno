import React, { useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons';
import toast from 'react-hot-toast';
import Button from 'ui/Button/index';
import { startLoadTest, stopLoadTest } from 'providers/ReduxStore/slices/load-tests-actions';
import { DEFAULT_LOAD_TEST_CONFIG, selectLoadTest, updateLoadTestConfig } from 'providers/ReduxStore/slices/load-tests';
import LoadTestCharts from './LoadTestCharts';
import ProfilePreview from './ProfilePreview';
import RequestTable from './RequestTable';
import RunSummary from './RunSummary';
import SelectMenu from './SelectMenu';
import RunOrderPanel from './RunOrderPanel';
import GroupTabs from './GroupTabs';
import { configGroups, newGroup, totalShare, withEvenShares } from './groups';
import { LOAD_BY_OPTIONS, MAX_REQUESTS_PER_SECOND, PROFILE_OPTIONS, buildProfile, describePlan, durationSecOf, isRateMode, markersFor, previewPoints } from './profiles';

const MARKER_LABELS = {
  ramp: ['Ramp-up start', 'Ramp-up end'],
  spike: ['Spike start', 'Spike top', 'Spike end'],
  peak: ['Ramp-up start', 'Peak start', 'Peak end', 'Ramp-down end']
};
import StyledWrapper from './StyledWrapper';

const isRequestItem = (item) => (item.type === 'http-request' || item.type === 'graphql-request') && !item.partial && !item.isTransient;
const bySequence = (a, b) => (a.seq ?? 0) - (b.seq ?? 0) || String(a.name).localeCompare(String(b.name));

// Requests in collection order (folders first, then requests, each by sequence), with their folder path.
const collectRequests = (items = [], folderPath = '') => {
  const folders = items.filter((item) => item.type === 'folder' && !item.isTransient).sort(bySequence);
  const requests = items.filter(isRequestItem).sort(bySequence);
  return [
    ...folders.flatMap((folder) => collectRequests(folder.items || [], folderPath ? `${folderPath} / ${folder.name}` : folder.name)),
    ...requests.map((item) => ({ uid: item.uid, name: item.name, type: item.type, request: { method: item.request?.method }, folderPath }))
  ];
};

// The saved order first, then any requests it doesn't mention, in collection order.
const applyOrder = (requests, order = []) => {
  const byUid = new Map(requests.map((item) => [item.uid, item]));
  const ordered = order.map((uid) => byUid.get(uid)).filter(Boolean);
  const listed = new Set(ordered.map((item) => item.uid));
  return [...ordered, ...requests.filter((item) => !listed.has(item.uid))];
};

const SetupTeardownSummary = ({ summary }) => {
  const entries = summary.groups?.length ? summary.groups : [summary];
  const named = entries.length > 1;
  const describe = (entry, label, part) => {
    if (!part) return null;
    const prefix = named ? `${entry.name} · ` : '';
    if (entry.scope === 'user') {
      return `${prefix}${label} ran ${part.runs.toLocaleString()} time${part.runs === 1 ? '' : 's'} (once per user)${part.failures ? `, ${part.failures} failed: ${part.sampleError}` : ', all passed'}`;
    }
    return `${prefix}${label}: ${(part.results || []).map((result) => `${result.name} ${result.ok ? '✓' : `✗ (${result.error})`}`).join(' → ') || 'not run'}`;
  };
  const failed = summary.skippedTest || entries.some((entry) => entry.setup?.failed || entry.teardown?.failed || entry.setup?.failures || entry.teardown?.failures);
  return (
    <div className={`text-xs ${failed ? 'warning' : 'text-muted'}`} data-testid="load-test-setup-summary">
      {summary.skippedTest && <div className="text-fail font-medium">The test didn't run because setup failed or was stopped. Teardown still ran.</div>}
      {entries.map((entry) => (
        <React.Fragment key={entry.id || 'only'}>
          {describe(entry, 'Setup', entry.setup) && <div>{describe(entry, 'Setup', entry.setup)}</div>}
          {describe(entry, 'Teardown', entry.teardown) && <div>{describe(entry, 'Teardown', entry.teardown)}</div>}
        </React.Fragment>
      ))}
    </div>
  );
};

const NumberField = ({ label, value, onChange, min = 0, step, testId, suffix }) => (
  <label className="flex flex-col gap-1">
    <span className="field-label">{label}</span>
    <span className="flex items-stretch">
      <input className={`textbox w-full ${suffix ? 'with-suffix' : ''}`} type="number" min={min} step={step} value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId} />
      {suffix && <span className="suffix">{suffix}</span>}
    </span>
  </label>
);

const LoadTest = ({ collection }) => {
  const dispatch = useDispatch();

  // Kept in Redux so switching tabs or closing this one doesn't lose the run.
  const loadTest = useSelector(selectLoadTest(collection.uid));
  const config = { ...DEFAULT_LOAD_TEST_CONFIG, ...(loadTest?.config || {}) };
  const status = loadTest?.status || 'idle';
  const { runUid, progress, report, runInfo } = loadTest || {};
  const timeline = loadTest?.timeline || [];
  const {
    scriptsEnabled, sharedSandbox, maxWorkers, profileType, vus, baseVus, rps, baseRps, durationMin,
    thinkTimeMs, p95Limit, errorRateLimit
  } = config;
  const rateMode = isRateMode(config);
  const mode = scriptsEnabled ? 'scenario' : 'quick';

  const allRequests = useMemo(() => collectRequests(collection.items), [collection.items]);
  const knownUids = new Set(allRequests.map((item) => item.uid));

  // User groups: each with its own requests, order and setup/teardown. One group = the classic setup.
  const groups = configGroups(config);
  const multipleGroups = groups.length > 1;
  const groupViews = groups.map((group) => {
    const ordered = applyOrder(allRequests, group.order);
    const included = ordered.filter((item) => !group.excludedItemUids.includes(item.uid));
    return {
      ...group,
      requests: ordered,
      includedRequests: included,
      includedUids: included.map((item) => item.uid),
      setupUids: group.setupItemUids.filter((uid) => knownUids.has(uid)),
      teardownUids: group.teardownItemUids.filter((uid) => knownUids.has(uid))
    };
  });
  const activeGroup = groupViews.find((group) => group.id === config.activeGroupId) || groupViews[0];
  const { requests, includedRequests, setupUids, teardownUids, setupScope, excludedItemUids } = activeGroup;
  const allIncludedUids = [...new Set(groupViews.flatMap((group) => group.includedUids))];
  const sharesTotal = totalShare(groups);

  const sandboxMode = collection.securityConfig?.jsSandboxMode === 'developer' ? 'developer' : 'safe';
  const reuseSandboxes = Boolean(scriptsEnabled && sharedSandbox && sandboxMode === 'safe');
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;

  const setConfig = (changes) => dispatch(updateLoadTestConfig({ collectionUid: collection.uid, changes }));
  const isActive = status === 'starting' || status === 'running' || status === 'stopping';

  // Changes to the selected group (materialises the groups list on first edit).
  const updateGroups = (next, extra = {}) => setConfig({ groups: next, ...extra });
  const updateActiveGroup = (changes) => updateGroups(groups.map((group) => (group.id === activeGroup.id ? { ...group, ...changes } : group)));

  const toggleRequest = (uid) => {
    updateActiveGroup({ excludedItemUids: excludedItemUids.includes(uid) ? excludedItemUids.filter((excluded) => excluded !== uid) : [...excludedItemUids, uid] });
  };
  const toggleAll = (include) => updateActiveGroup({ excludedItemUids: include ? [] : allRequests.map((item) => item.uid) });
  const moveRequest = (uid, toIndex) => {
    const uids = requests.map((item) => item.uid).filter((value) => value !== uid);
    const target = Math.max(0, Math.min(toIndex, uids.length));
    uids.splice(target, 0, uid);
    updateActiveGroup({ order: uids });
  };
  const resetOrder = () => updateActiveGroup({ order: [], excludedItemUids: [] });

  const addGroup = () => {
    const renamed = groups.map((group) => (group.name === 'All users' ? { ...group, name: 'Group 1' } : group));
    const added = newGroup(`Group ${groups.length + 1}`, allRequests.map((item) => item.uid));
    updateGroups(withEvenShares([...renamed, added]), { activeGroupId: added.id });
  };
  const duplicateGroup = () => {
    const source = groups.find((group) => group.id === activeGroup.id);
    const copy = { ...source, id: newGroup('', []).id, name: `${source.name} copy` };
    updateGroups(withEvenShares([...groups, copy]), { activeGroupId: copy.id });
  };
  const deleteGroup = () => {
    const rest = groups.filter((group) => group.id !== activeGroup.id);
    updateGroups(rest.length === 1 ? [{ ...rest[0], share: 100 }] : withEvenShares(rest), { activeGroupId: rest[0].id });
  };

  const groupPayload = () => (multipleGroups
    ? {
        groups: groupViews.map((group) => ({
          id: group.id,
          name: group.name,
          share: Number(group.share) || 0,
          itemUids: group.includedUids,
          setupItemUids: group.setupUids,
          teardownItemUids: group.teardownUids,
          setupScope: group.setupScope
        }))
      }
    : { setupItemUids: setupUids, teardownItemUids: teardownUids, setupScope });

  // Problems that stop a run from starting, with the message to show.
  const startProblem = () => {
    const empty = groupViews.find((group) => !group.includedUids.length);
    if (empty) return multipleGroups ? `Group "${empty.name}" has no requests selected` : 'Select at least one request to run';
    if (multipleGroups && sharesTotal !== 100) return `Group shares add up to ${sharesTotal}%; they must total 100%`;
    return null;
  };

  const handleStart = () => {
    const problem = startProblem();
    if (problem) {
      toast.error(problem);
      return;
    }

    const runConfig = {
      mode,
      profile: buildProfile(config),
      thinkTimeMs: rateMode ? 0 : Number(thinkTimeMs) || 0,
      sharedSandbox: reuseSandboxes,
      maxWorkers,
      thresholds: [
        { metric: 'p95', op: '<', value: Number(p95Limit) },
        { metric: 'errorRate', op: '<', value: Number(errorRateLimit) / 100 }
      ],
      ...groupPayload()
    };

    dispatch(startLoadTest({ collectionUid: collection.uid, itemUids: allIncludedUids, config: runConfig }))
      .catch((error) => toast.error(error?.message || 'Could not start the load test'));
  };

  const handleStop = () => {
    dispatch(stopLoadTest(runUid));
  };

  const plan = multipleGroups
    ? `${describePlan(config, { requestCount: 2 }).replace('each executing all requests sequentially', 'each running its group\'s requests in order')} Groups: ${groupViews.map((group) => `${group.name} ${Number(group.share) || 0}% (${group.includedRequests.map((item) => item.name).join(' → ') || 'no requests'})`).join('; ')}.`
    : describePlan({ ...config, setupScope }, { requestCount: includedRequests.length, setupCount: setupUids.length, teardownCount: teardownUids.length });

  return (
    <StyledWrapper className="flex flex-col gap-4 p-4 h-full overflow-auto" data-testid="load-test">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-lg font-medium">Load test <span className="text-xs text-muted ml-1">beta</span></div>
          <div className="text-xs text-muted">
            Runs on this machine, outside the app process.
          </div>
        </div>
        {isActive ? (
          <Button color="danger" icon={<IconPlayerStop size={16} />} onClick={handleStop} disabled={status !== 'running'} data-testid="load-test-stop">
            {status === 'stopping' ? 'Stopping…' : 'Stop'}
          </Button>
        ) : (
          <Button icon={<IconPlayerPlay size={16} />} onClick={handleStart} data-testid="load-test-start">
            Start run
          </Button>
        )}
      </div>

      <div className="load-test-columns">
        <fieldset disabled={isActive} className="settings flex flex-col gap-3 min-w-0">
          <div className="font-medium">Set up your load test</div>

          <div className="segmented" role="radiogroup" aria-label="Load by" data-testid="load-test-load-by">
            {LOAD_BY_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={(config.loadBy || 'users') === option.value}
                className={(config.loadBy || 'users') === option.value ? 'active' : ''}
                onClick={() => setConfig({ loadBy: option.value })}
                data-testid={`load-test-load-by-${option.value}`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="text-xs text-muted -mt-1">
            {rateMode
              ? 'Requests go out on a fixed schedule, whatever the response time. Shows whether the server keeps up with this much traffic.'
              : 'Each user runs the requests in a loop, waiting for every response. Shows how the server behaves with this many people at once.'}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="flex flex-col gap-1">
              <span className="field-label">Load profile</span>
              <SelectMenu value={profileType} options={PROFILE_OPTIONS} disabled={isActive} onChange={(value) => setConfig({ profileType: value })} testId="load-test-profile" ariaLabel="Load profile" />
            </label>
            {rateMode ? (
              <label className="flex flex-col gap-1">
                <span className="field-label">{profileType === 'fixed' ? 'Requests per second' : 'Max requests per second'}</span>
                <input className="textbox" type="number" min="1" max={MAX_REQUESTS_PER_SECOND} value={rps} onChange={(e) => setConfig({ rps: e.target.value })} data-testid="load-test-rps-target" />
              </label>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="field-label">{profileType === 'fixed' ? 'Virtual users' : 'Max virtual users'}</span>
                <input className="textbox" type="number" min="1" value={vus} onChange={(e) => setConfig({ vus: e.target.value })} data-testid="load-test-vus" />
              </label>
            )}
            <NumberField label="Test duration" value={durationMin} min={0.1} step="0.5" onChange={(value) => setConfig({ durationMin: value })} testId="load-test-duration" suffix="mins" />
          </div>

          <div className="preview-box">
            <ProfilePreview
              points={previewPoints(config)}
              unit={rateMode ? 'req/s' : 'VUs'}
              durationSec={durationSecOf(config)}
              markers={markersFor(config)}
              markerLabels={MARKER_LABELS[profileType] || []}
              disabled={isActive}
              onMarkerChange={(index, seconds) => {
                const total = durationSecOf(config);
                const fractions = markersFor(config).map((value) => value / total);
                fractions[index] = seconds / total;
                setConfig({ markers: { ...(config.markers || {}), [profileType]: fractions } });
              }}
            />
            <div className="text-xs text-muted mt-2" data-testid="load-test-plan">{plan}</div>
            {profileType !== 'fixed' && (
              <div className="grid grid-cols-3 gap-3 mt-3">
                {rateMode
                  ? <NumberField label={profileType === 'ramp' ? 'Initial requests per second' : 'Base requests per second'} value={baseRps} onChange={(value) => setConfig({ baseRps: value })} testId="load-test-base-rps" />
                  : <NumberField label={profileType === 'ramp' ? 'Initial load' : 'Base load'} value={baseVus} onChange={(value) => setConfig({ baseVus: value })} testId="load-test-base-vus" />}
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3 items-end">
            {!rateMode && (
              <NumberField label="Pause between runs" value={thinkTimeMs} onChange={(value) => setConfig({ thinkTimeMs: value })} testId="load-test-think-time" suffix="ms" />
            )}
            <label className="flex flex-col gap-1">
              <span className="field-label">Workers</span>
              <SelectMenu
                value={String(maxWorkers || 'auto')}
                disabled={isActive}
                onChange={(value) => setConfig({ maxWorkers: value === 'auto' || value === 'max' ? value : Number(value) })}
                testId="load-test-workers"
                ariaLabel="Workers"
                options={[
                  { value: 'auto', label: 'Auto (recommended)' },
                  { value: 'max', label: `Maximum (${Math.max(1, cores - 1)})` },
                  ...Array.from({ length: Math.max(1, cores - 1) }, (_, index) => ({ value: String(index + 1), label: `${index + 1} of ${cores} cores` }))
                ]}
              />
            </label>
            <label className="flex items-start gap-2 col-span-3">
              <input type="checkbox" checked={scriptsEnabled} onChange={(e) => setConfig({ scriptsEnabled: e.target.checked })} data-testid="load-test-scripts" />
              <span>
                <span className="text-sm">Run scripts and tests</span>
                <span className="block text-xs text-muted">
                  Off sends each request as prepared once per user: much more load from this machine, but no scripts, variables from responses or tests.
                </span>
              </span>
            </label>
          </div>
          {scriptsEnabled && sandboxMode === 'safe' && (
            <div className="shared-sandbox" data-testid="load-test-shared-sandbox">
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={Boolean(sharedSandbox)} onChange={(e) => setConfig({ sharedSandbox: e.target.checked })} data-testid="load-test-shared-sandbox-toggle" />
                <span>
                  <span className="text-sm">Reuse script sandboxes <span className="text-xs text-muted">(experimental)</span></span>
                  <span className="block text-xs text-muted">
                    Builds each Safe Mode sandbox once and reuses it for later scripts, like Postman. Several times faster with scripts and tests, but scripts stop being fully isolated from each other.
                  </span>
                </span>
              </label>
              <details className="mt-1 text-xs" open={Boolean(sharedSandbox)} data-testid="load-test-shared-sandbox-risks">
                <summary className={sharedSandbox ? 'warning' : 'text-muted'}>What might break</summary>
                <ul className="list-disc ml-5 mt-1 flex flex-col gap-1">
                  <li>Values a script puts on the global object (<code>counter = counter || 0</code>, <code>globalThis.token = …</code>) carry over to later scripts, including other users'. <code>bru.setVar</code>, environment variables and cookies stay per user.</li>
                  <li>Changes to built-in objects or libraries (<code>Array.prototype</code>, <code>JSON</code>, <code>Date</code>, chai plugins, a moment locale) affect later scripts on the same sandbox. Their tests can fail for no visible reason, or pass when they shouldn't.</li>
                  <li>A script that leaks memory or breaks the sandbox affects other users until it is rebuilt (after any script error, or every 500 scripts).</li>
                  <li>Results can differ from the Runner, where every script starts clean. If tests fail only with this on, turn it off.</li>
                </ul>
              </details>
            </div>
          )}
          <div className="text-xs text-muted -mt-1" data-testid="load-test-workers-note">
            Workers: each one runs a share of the users on its own CPU core. Auto uses this machine's performance cores (about half the cores where that isn't known), fewer if other apps are busy. Maximum uses every core but one.
          </div>
          {!rateMode && (
            <div className="text-xs text-muted -mt-1">Pause between runs: 0 sends the next run as soon as the last one finishes; 1,000–3,000 ms mimics people reading a page.</div>
          )}

          <details className="section" data-testid="load-test-pass-criteria">
            <summary>Pass test if…</summary>
            <div className="grid grid-cols-2 gap-3 mt-2">
              <NumberField label="p95 response time below" value={p95Limit} min={1} onChange={(value) => setConfig({ p95Limit: value })} testId="load-test-p95-limit" suffix="ms" />
              <NumberField label="Error rate below" value={errorRateLimit} step="0.1" onChange={(value) => setConfig({ errorRateLimit: value })} testId="load-test-error-limit" suffix="%" />
            </div>
          </details>

        </fieldset>

        <div className="flex flex-col gap-3 min-w-0">
          <GroupTabs
            groups={groups}
            activeId={activeGroup.id}
            users={Math.max(1, Number(vus) || 1)}
            disabled={isActive}
            onSelect={(id) => setConfig({ activeGroupId: id })}
            onAdd={addGroup}
            onRename={(name) => updateActiveGroup({ name })}
            onShare={(share) => updateActiveGroup({ share: share === '' ? '' : Math.max(0, Math.min(100, Math.round(Number(share) || 0))) })}
            onDuplicate={duplicateGroup}
            onDelete={deleteGroup}
            onBalance={() => updateGroups(withEvenShares(groups))}
          />
          <RunOrderPanel
            requests={requests}
            excludedUids={excludedItemUids}
            disabled={isActive}
            onToggle={toggleRequest}
            onToggleAll={toggleAll}
            onMove={moveRequest}
            onReset={resetOrder}
            setupUids={setupUids}
            teardownUids={teardownUids}
            setupScope={setupScope}
            onChangeSetup={(uids) => updateActiveGroup({ setupItemUids: uids })}
            onChangeTeardown={(uids) => updateActiveGroup({ teardownItemUids: uids })}
            onChangeSetupScope={(value) => updateActiveGroup({ setupScope: value })}
          />
        </div>
      </div>

      {status === 'failed' && loadTest?.error && (
        <div className="text-fail text-sm" data-testid="load-test-error">{loadTest.error}</div>
      )}

      {status !== 'idle' && (
        <>
          <RunSummary status={status} phase={loadTest?.phase} report={report} progress={progress} collectionName={collection.name} timeline={timeline} onStop={handleStop} />
          {runInfo && (
            <div className="text-xs text-muted" data-testid="load-test-run-info">
              {runInfo.mode === 'quick' ? 'Scripts and tests off' : 'Scripts and tests on'}
              {runInfo.groups?.length ? ` · groups: ${runInfo.groups.map((group) => `${group.name} ${group.share}%`).join(', ')}` : `: ${runInfo.items.join(' → ')}`}
              {runInfo.setup?.length > 0 && ` · setup ${runInfo.setupScope === 'user' ? 'per user' : 'once'}: ${runInfo.setup.join(' → ')}`}
              {runInfo.teardown?.length > 0 && ` · teardown ${runInfo.setupScope === 'user' ? 'per user' : 'once'}: ${runInfo.teardown.join(' → ')}`}
            </div>
          )}
          <LoadTestCharts
            timeline={timeline}
            requestNames={report?.byRequest?.map((row) => row.name) || runInfo?.items || []}
            startedAt={report?.startedAt || loadTest?.startedAt || null}
          />
          <RequestTable rows={report?.byRequest || progress?.byRequest} />
          {(report?.warnings || progress?.warnings || []).filter((warning) => !warning.includes('was saturated')).length > 0 && (
            <ul className="warning text-xs list-disc pl-4" data-testid="load-test-warnings">
              {(report?.warnings || progress.warnings).filter((warning) => !warning.includes('was saturated')).map((warning) => <li key={warning}>{warning}</li>)}
            </ul>
          )}
          {report?.setupTeardown && <SetupTeardownSummary summary={report.setupTeardown} />}
        </>
      )}
    </StyledWrapper>
  );
};

export default LoadTest;
