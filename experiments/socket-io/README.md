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

Node 22.16.0: all eight fake-socket tests passed. The new real-server suite passes JavaScript syntax checking but has not been executed because the environment cannot resolve registry.npmjs.org. The three real-server tests cover separate polling/WebSocket transports, a namespace with a custom path and authentication, binary arguments, and authentication failure followed by retry. The experiment pins its direct development dependencies; a lockfile has not been generated because installation is blocked.

Lifecycle cleanup now happens before terminal events are published, allowing immediate retry. Cancellation from the connecting notification is respected without creating an orphan connection.

## Remaining milestones

1. Agree on a distinct request type and persisted .bru/YAML representation with maintainers; preserve raw WebSocket behavior.
2. Execute the real-server suite and extend it to TLS, proxy parity, acknowledgements and additional error cases.
3. Add Electron IPC lifecycle integration and renderer event editor/timeline, collection cleanup and persistence.
4. Add Playwright integration tests, platform CI and documentation.

Automatic reconnection is disabled. Outgoing events represent local emit calls, not server acknowledgements. No claims of complete protocol or security compatibility are made. AI assistance was used significantly.
