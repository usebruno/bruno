# Running Playwright Tests Against a Built App

By default the suite launches the app from this checkout through the dev server. Set `BRUNO_APP` to run the same specs against a released, nightly or locally built app instead:

| `BRUNO_APP` | App under test |
|---|---|
| unset | this checkout (default) |
| `nightly` | newest build on `usebruno/bruno-nightly-builds` that has a build for your OS |
| `https://github.com/<owner>/<repo>/releases/tag/<tag>` | that release: stable, nightly or experimental (a private repo needs `GITHUB_TOKEN`) |
| a path | an installed app or a build archive: `Bruno.exe` or `.zip` on Windows, `.app` or `.zip` on macOS, the `bruno` executable or `.AppImage` on Linux. Give the app itself, not a shortcut to it: for the `.deb` that is `/opt/Bruno/bruno`, not `/usr/bin/bruno` |

```bash
# Run the sanity specs against the latest nightly (PowerShell: $env:BRUNO_APP="nightly"; npx playwright test ...)
BRUNO_APP=nightly npx playwright test --project=default --grep @sanity
```

The report records the app it tested (`app`, `appVersion`, `appPath`) in its metadata; the HTML report lists them when its URL ends in `#?show-metadata-other`.

How it works:

- `e2e/playwright/setup.ts` gets the build once per run through `e2e/playwright/builds.ts`, which downloads the portable build for the current OS and CPU and unpacks it into `node_modules/.cache/bruno-e2e-builds`.
- Later runs reuse that copy. Builds no run has used for three days are deleted.
- The fixtures launch it with `--user-data-dir` pointing at the test's temp folder, because a packaged build ignores `ELECTRON_USER_DATA_PATH`. The app only reads its unpacked files, so a cached build starts the same as a fresh one.
- The dev server is skipped; the `bruno-tests` server still starts, since specs send their requests to it.
- `GITHUB_TOKEN` (or `GH_TOKEN`), when set, raises GitHub's API rate limit and allows private releases. It is removed once read, so the app, the specs and the servers do not get it.
- The benchmarks (`playwright.benchmark.config.ts`) ignore `BRUNO_APP` and always run the checkout.

Match the specs to the app: check out the commit or tag the build came from before running against it. Specs newer than the app fail for features the app does not have yet. Commits from before `BRUNO_APP` was added ignore it and test the checkout instead. `nightly` is a convenience for local runs; CI passes the exact build and commit it is testing.
