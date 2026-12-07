# Socket.IO transport feasibility prototype

Related upstream issue: https://github.com/usebruno/bruno/issues/5887

This is an isolated experiment, not a working Bruno protocol integration. It lives outside the production package pending agreement on request format and UX. The adapter expects a Socket.IO-compatible factory and is tested with a fake socket and a separate localhost server suite. No production dependency or root lockfile changes.

## Validation

From the repository root:

```sh
node --test experiments/socket-io/socket-io-client.test.mjs
cd experiments/socket-io
npm install --workspaces=false --ignore-scripts
npm run test:integration --workspaces=false
```

Node 22.16.0: all twelve fake-socket tests passed. The new real-server suite passes JavaScript syntax checking but has not been executed because the environment cannot resolve registry.npmjs.org. The four real-server tests cover separate polling/WebSocket transports, a namespace with a custom path and authentication, binary arguments, authentication failure followed by retry, and outgoing acknowledgement arguments and timeout. The experiment pins its direct development dependencies; a lockfile has not been generated because installation is blocked.

Lifecycle cleanup now happens before terminal events are published, allowing immediate retry. Cancellation from the connecting notification is respected without creating an orphan connection.

## Remaining milestones

1. Agree on a distinct request type and persisted .bru/YAML representation with maintainers; preserve raw WebSocket behavior.
2. Execute the real-server suite and extend it to TLS, proxy parity, server-initiated acknowledgement replies and additional error cases.
3. Add Electron IPC lifecycle integration and renderer event editor/timeline, collection cleanup and persistence.
4. Add Playwright integration tests, platform CI and documentation.

Automatic reconnection is disabled. Outgoing events represent local emit calls; `sendWithAck` separately returns all acknowledgement arguments or rejects on failure. Incoming acknowledgement callbacks are removed from event data for future IPC serialization, and `expectsAck` indicates that the server requested one. Replying to server-initiated acknowledgements is not implemented. No claims of complete protocol or security compatibility are made. AI assistance was used significantly.

## Standalone Electron demo

The demo is a local-only desktop client, not a feature in Bruno's normal UI. It uses a context-isolated, sandboxed preload with explicit IPC channels and restricts connections to HTTP(S) loopback addresses without embedded credentials. It includes a connection form, event arguments, acknowledgements, a bounded event timeline, and window cleanup. No auth configuration is saved to disk.

After installing the experiment dependencies, install the same Electron version used by Bruno and run:

```sh
npm install --workspaces=false --no-save --package-lock=false electron@43.8.4
npm run demo --workspaces=false
npm run test:desktop --workspaces=false
```

On a headless Linux host use `xvfb-run -a npm run test:desktop --workspaces=false`. The desktop smoke test starts a real local Socket.IO server and verifies the preload/IPC connection, named event, acknowledgement, rendered timeline and disconnect. CI adds separate Linux and Windows desktop smoke jobs; results are pending for this revision. The previous transport-only CI run passed both platforms: https://github.com/nikkkhil2935/bruno/actions/runs/47947251237 . Production request schema, collection persistence, proxy/TLS parity and integration with the main application still require architectural agreement.

### Demo profiles and screenshot evidence

Save/load uses native file dialogs, with a versioned JSON profile independent of Bruno's collection format. Profiles allow only local URL/namespace, Engine.IO path and transport. Auth and message arguments are excluded, and query-bearing URLs cannot be exported. Loading clears the authentication field. The reader rejects unsupported versions, non-files and content larger than 16 KiB. CI captures a PNG after the real desktop smoke test and uploads it as a platform-specific artifact. The new profile tests and screenshots require CI verification. This does not implement native `.bru` or OpenCollection persistence.
