# Native Socket.IO format experiment

Upstream request: https://github.com/usebruno/bruno/issues/5887

This experimental branch adds a distinct draft request model and round-trip codecs inside Bruno's language/filestore packages. It does not add a production Request union member, main application routing, or OpenCollection standard support. The ordinary .bru parser rejects draft requests instead of falling back to HTTP; ordinary YAML parsing already rejects an unknown item type. Use the dedicated draft codecs for development.

## Draft .bru syntax

```bru
meta {
  type: socketio
  name: Chat
  seq: 1
}

socketio {
  url: {{baseUrl}}/chat
  path: /socket.io
  transport: websocket
  events: [{"event":"echo","args":["hello",false,0],"acknowledgement":true,"timeout":5000}]
}
```

## Draft YAML syntax

```yaml
info:
  type: socketio
  name: Chat
  seq: 1
socketio:
  url: "{{baseUrl}}/chat"
  path: /socket.io
  transport: websocket
  events:
    - event: echo
      args: [hello, false, 0]
      acknowledgement: true
      timeout: 5000
```

The YAML block is a proposal, not an approved OpenCollection type. The codecs reject unknown fields, invalid JSON arguments, reserved event names and invalid settings instead of dropping data. Authentication, headers, proxy settings and file attachments are outside this draft; they require a shared production schema and runtime policy. New regression tests and package build checks are configured in CI, but results are not yet verified. Do not import these files into the released app.

## Integrated transport experiment

`runNativeDraft` uses the built filestore package to load a `.bru` or YAML draft, opens a local Socket.IO connection using the verified transport, sends the declared events in order, collects requested acknowledgements and disconnects on success or failure. Authentication is passed separately at runtime. It deliberately rejects non-loopback destinations, does not interpolate variables, and does not provide production CLI or GUI routing. Tests exercise both saved formats against a real server, plus authentication failure, timeout and remote URL rejection. The new CI checks are not yet verified. Non-acknowledged sends are local emit operations, not confirmed delivery; use acknowledgement events when confirmation is required.

## Desktop import

The standalone Electron demo on this branch can import a selected `.bru` or YAML draft through an authorized IPC handler and bounded file reader. It populates the connection form and named-event selector; it never connects or sends on import, and clears existing authentication. Build filestore before launching the demo. This is not collection sidebar integration in the production app. Two file-import regression tests have been added to the native integration suite; verification is pending.
