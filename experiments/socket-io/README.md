# Socket.IO transport feasibility prototype

Related upstream issue: https://github.com/usebruno/bruno/issues/5887

This is an isolated experiment, not a working Bruno protocol integration. It is intentionally outside the production package until request format and UX are agreed. The adapter expects a Socket.IO-compatible factory and is tested with a fake socket. No dependency or lockfile changes.

Run: `node --test experiments/socket-io/socket-io-client.test.mjs`

Locally executed on Node 22.16.0: six tests passed. No real Socket.IO server or desktop application was tested.

Proposed next milestones:
1. Agree on a distinct request type and persisted .bru/YAML representation with maintainers; preserve raw WebSocket behavior.
2. Integrate a supported socket.io-client dependency and test with a real local server, including namespace/path, authentication, TLS, proxy behavior, acknowledgements and binary arguments.
3. Add Electron IPC lifecycle integration and renderer event editor/timeline, collection cleanup and persistence.
4. Add Playwright integration tests, platform CI and documentation.

Automatic reconnection is deliberately disabled in this experiment. Outgoing events represent local emit calls, not server acknowledgements. No claims of complete protocol or security compatibility are made. AI assistance was used significantly.
