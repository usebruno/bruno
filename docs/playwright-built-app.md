# Run Playwright Tests on a Bruno Build

By default, the tests run on the code in your local repo. Set `BRUNO_APP` to run the same tests on a Bruno build instead: a nightly, a release, or an app on your computer.

## Run the Tests

macOS and Linux:

```bash
BRUNO_APP=nightly npx playwright test --project=default --grep @sanity
```

Windows (PowerShell):

```powershell
$env:BRUNO_APP = "nightly"
npx playwright test --project=default --grep "@sanity"

# Go back to testing your local code
Remove-Item Env:BRUNO_APP
```

The output has a line starting with `[builds] testing` that shows the build and version.

## Choose a Build

| `BRUNO_APP` | What is tested |
|---|---|
| not set | the code in your local repo |
| `nightly` | the newest nightly for your OS, downloaded for you |
| a version, such as `4.4.0` | that public release, downloaded for you |
| a GitHub release link, such as `https://github.com/usebruno/bruno-nightly-builds/releases/tag/<tag>` | that release, downloaded for you. Use this for an older nightly or a private repo |
| a path | an app that is already on your computer (see below) |

The path can point to:

| OS | Installed app | Downloaded file |
|---|---|---|
| Windows | `Bruno.exe` (the app, not the installer) | `.zip` |
| macOS | `Bruno.app` | `.zip` |
| Linux | the `bruno` executable (`/opt/Bruno/bruno` if you installed the `.deb`) | `.AppImage` |

`latest` and installer files (`.msi`, `.dmg`, `.deb` and others) are not supported. To test an installer, install the app first and use its path.

## Use Tests That Match the Build

Tests for a new feature fail on a build that does not have that feature yet. Before you run them, switch your repo to the tag or commit the build was made from.

This works only for tags and commits that already have `BRUNO_APP`. Older ones ignore it and test your local code.

## Good to Know

- Downloaded builds are kept in `node_modules/.cache/bruno-e2e-builds` and reused. A build that is not used for three days is deleted.
- The tests do not use your own Bruno settings. The app under test keeps its settings in a temp folder.
- For a release in a private repo, set `GITHUB_TOKEN`. It also helps if GitHub limits your downloads.
