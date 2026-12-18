# HarmonyOS PC port status (community-maintained)

> This document is a **proposal** contributed by a community port. It is not an official support statement from the Bruno maintainers.
> Tracking issues: #8326 and #10167.

## Status

A community adaptation of Bruno 4.3.x was built against the **OpenHarmony-SIG Electron 37 runtime** (`libelectron.so`, Chromium + Node 22) and released as **version 4.3.5** on Huawei AppGallery Connect on 2026-12-01 (`versionCode 4030005`, AGC notice `4613231990559570`).

Source and detailed port notes: https://atomgit.com/JaneConan/bruno4HarmonyOS

## Runtime constraints

HarmonyOS PC does not provide the desktop assumptions that `bruno-electron` normally relies on:

| Upstream dependency | Constraint | Community adaptation |
| --- | --- | --- |
| `keytar` | No OHOS native ABI | File-based encrypted credentials |
| `nodegit` / system `git` | No native git binary | `isomorphic-git` |
| `sharp` | No native image binding | Pure-JS image handling |
| `@grpc/grpc-js` | Native/Node extension unavailable | Node `http2` + `protobufjs` |
| `@lydell/node-pty` | No native PTY | `spawn('/bin/sh', '-i')` pseudo-terminal |
| `chokidar` / file watchers | Sandbox-restricted | Polling / explicit refresh |
| `node:sqlite` | Trimmed Node build | Explicit degraded mode |
| Free filesystem paths | App sandbox only | Allowlist rooted at `userData` plus explicitly granted directories |

## Security hardening used by the port

- `shell.openExternal` only accepts `http:` and `https:`, and logs only scheme + host (no query strings or tokens).
- The preload `ipcRenderer` bridge uses an explicit channel whitelist; unknown channels receive the same structured fallback values as unimplemented channels in the renderer.
- User pre/post-request scripts and test blocks run in an isolated Node `vm` context with `codeGeneration.strings = false`, replacing `with(this)` and `new Function`.
- Release builds physically strip the `renderer:dev-inject` debug channel.

## Known limitations

- A subset of official IPC channels is still protocol-compatible stubs (cookies, snapshot, some import/export and file-location channels).
- Official gRPC IPC channels are not the same protocol as the community `http2` + `protobufjs` engine.
- gRPC, WebSocket, Runner and Git have been exercised on device, but results are documented in the community repo rather than in upstream CI.

## Proposal to maintainers

1. Add optional capability probes and pure-JS fallbacks for the dependencies above.
2. Upstream the generic IPC hardening (scheme allowlist and channel whitelist) as small standalone PRs.
3. Maintain a short "restricted Electron runtime" profile document like this one, reviewed by maintainers.
