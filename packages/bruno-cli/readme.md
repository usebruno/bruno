# Bruno CLI

With Bruno CLI, you can now run your API collections with ease using simple command line commands.

This makes it easier to test your APIs in different environments, automate your testing process, and integrate your API tests with your continuous integration and deployment workflows.

For detailed documentation, visit [Bruno CLI Documentation](https://docs.usebruno.com/bru-cli/overview).

## Installation

To install the Bruno CLI, use the node package manager of your choice, such as NPM:

```bash
npm install -g @usebruno/cli
```

## Getting started

Navigate to the directory where your API collection resides, and then run:

```bash
bru run
```

This command will run all the requests in your collection. You can also run a single request by specifying its filename:

```bash
bru run request.bru
```

Or run all requests in a collection's subfolder:

```bash
bru run folder
```

If you need to use an environment, you can specify it with the `--env` option:

```bash
bru run folder --env Local
```

If you need to collect the results of your API tests, you can specify the `--output` option:

```bash
bru run folder --output results.json
```

If you need to run a set of requests that connect to peers with both publicly and privately signed certificates respectively, you can add private CA certificates via the `--cacert` option. By default, these certificates will be used in addition to the default truststore:

```bash
bru run folder --cacert myCustomCA.pem
```

If you need to limit the trusted CA to a specified set when validating the request peer, provide them via `--cacert` and in addition use `--ignore-truststore` to disable the default truststore:

```bash
bru run request.bru --cacert myCustomCA.pem --ignore-truststore
```

## Importing Collections

You can import collections from other formats, such as OpenAPI, using the import command:

```bash
bru import openapi --source api.yml --output ~/Desktop/my-collections --collection-name "My API"
```

You can also use the shorter form with aliases:

```bash
bru import openapi -s api.yml -o ~/Desktop/my-collections -n "My API"
```

This creates the Bruno collection directory `~/Desktop/my-collections/My API`, which can be opened in Bruno.

You can also import directly from a URL:

```bash
bru import openapi --source https://example.com/api-spec.json --output ~/Desktop --collection-name "Remote API"
```

You can also export the collection as a JSON file:

```bash
bru import openapi --source api.yml --output-file ~/Desktop/my-collection.json --collection-name "My API"
```

Import Options:

| Option                    | Details                                            |
| ------------------------- | -------------------------------------------------- |
| --source, -s              | Path to the source file or URL (required)          |
| --output, -o              | Directory to create the collection in              |
| --output-file, -f         | Path to the output JSON file                       |
| --collection-name, -n     | Name for the imported collection                   |
| --insecure                | Skip SSL certificate validation when fetching from URLs |
| --auth-placement          | Where to set the spec's auth: request (default) on each request, collection on the collection for requests to inherit |
| --request-name-source     | Field used to name requests: summary (default), operationId, description or path. Missing fields fall back in that order |

## Mock Server

Create, run and manage the mock servers in a Bruno workspace from the command line. A mock server is a `.yml` file in the workspace's `mocks` folder, the same file the Bruno app creates and runs. Run these commands inside the workspace, or pass `--workspace-path`.

```bash
bru mock create orders-api --from-collection collections/orders
bru mock list
bru mock get orders-api
bru mock run orders-api
bru mock sync orders-api --dry-run
bru mock status
bru mock stop orders-api
bru mock delete orders-api
bru run --mock "https://api.example.com=orders-api"
```

`bru mock create` builds the routes from a collection's saved examples (`--from-collection`), from an OpenAPI file (`--from-spec`), or starts empty (`--empty`). A spec that isn't listed in `workspace.yml` is added there, so the Bruno app can sync the mock too.

`bru mock run` starts the mock server in the foreground, prints its routes and logs every request it receives. Press Ctrl+C to stop it. `--watch` reloads the routes when the mock file changes, and `--verbose` also logs each request's headers, query and body, with sensitive values such as `Authorization`, tokens and API keys shown as `[redacted]`.

`bru mock status` lists the mock servers running on this machine, whether started with `bru mock run` or in the Bruno app. `bru mock stop` stops one started with `bru mock run` from any shell (or all of them with `--all`); a mock running in the Bruno app is left for the app to stop. Running the same mock twice is refused with a message saying where it already runs. Running mocks are recorded in `~/.bruno/mock-servers/`.

`bru run --mock "<origin>=<mock>"` starts the mock for the run and sends every request whose URL starts with that origin to it, keeping the path and query. Use it more than once to mock several origins. The mocks stop when the run ends.

`bru mock sync` rebuilds the routes from the mock's collection or spec, keeping route rules, as the app's Sync does. `--dry-run` shows what would change without writing.

Port rules for `bru mock run`:

- A port given with `--port`, or set in the mock file, is used as is. If it is busy, the command fails with exit code 17.
- With no port anywhere, it uses 4000, or the next free port with a warning.
- `--port auto` uses the first free port, starting from the mock file's port or 4000.

Mock Server Commands:

| Command                                   | Details                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| bru mock create &lt;name&gt;              | Create a mock from `--from-collection <dir>`, `--from-spec <file>` or `--empty`; also takes `--port` and `--delay` |
| bru mock list                             | List the mock servers in the workspace                                      |
| bru mock get &lt;mock&gt;                 | Show a mock server's settings and routes                                    |
| bru mock run &lt;mock&gt;                 | Start a mock server and log its requests                                    |
| bru mock sync &lt;mock&gt;                | Rebuild the routes from the mock's collection or spec                       |
| bru mock delete &lt;mock&gt;              | Delete the mock file, after asking for confirmation                         |
| bru mock status                           | List the mock servers running on this machine                               |
| bru mock stop &lt;mock&gt;                | Stop a mock server started with `bru mock run`; `--all` stops every one     |
| bru run --mock "&lt;origin&gt;=&lt;mock&gt;" | Run a collection with requests for that origin answered by the mock      |

Mock Server Options:

| Option                            | Details                                                                     |
| --------------------------------- | --------------------------------------------------------------------------- |
| --port [number\|auto]             | `bru mock run`: port to listen on, or `auto` for the first free port. `bru mock create`: port to save (defaults to the first free port from 4000) |
| --delay [number]                  | `bru mock run` and `bru mock create`: delay every response by this many milliseconds |
| --host [string]                   | `bru mock run`: address to listen on (default `127.0.0.1`; `0.0.0.0` for containers) |
| --watch                           | `bru mock run`: reload the routes when the mock file changes                |
| --verbose                         | `bru mock run`: log request headers, query and body, with sensitive values redacted |
| --dry-run                         | `bru mock sync`: show the changes without writing them                      |
| --yes, -y                         | `bru mock delete`: delete without asking (required when there is no terminal, as in CI) |
| --all                             | `bru mock stop`: stop every mock server started with `bru mock run`         |
| --timeout [number]                | `bru mock stop`: seconds to wait for a clean stop before forcing it (default 10) |
| --workspace-path [string]         | Path to the workspace (defaults to the nearest folder with a `workspace.yml`) |
| --json                            | Every command except `bru mock run`: print JSON                             |

`<mock>` is a mock server name or the path to its `.yml` file.

Mock Server Exit Codes:

| Code | Meaning                                         |
| ---- | ----------------------------------------------- |
| 0    | Success, or stopped with Ctrl+C or SIGTERM      |
| 4    | `--from-collection` is not a Bruno collection   |
| 5    | A mock file, collection or spec was not found   |
| 10   | The mock file or spec could not be parsed       |
| 11   | No workspace found                              |
| 17   | The configured port is in use, or the mock is already running |
| 18   | No mock server with that name                   |
| 255  | Anything else, such as an invalid option, a duplicate name, or stopping a mock that runs in the Bruno app |

## Command Line Options

| Option                       | Details                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------- |
| -h, --help                   | Show help                                                                     |
| --version                    | Show version number                                                           |
| -r                           | Indicates a recursive run (default: false)                                    |
| --cacert [string]            | CA certificate to verify peer against                                         |
| --env [string]               | Specify environment to run with                                               |
| --env-var [string]           | Overwrite a single environment variable, multiple usages possible             |
| -o, --output [string]        | Path to write file results to                                                 |
| -f, --format [string]        | Format of the file results; available formats are "json" (default) or "junit" |
| --reporter-json [string]     | Path to generate a JSON report                                                |
| --reporter-junit [string]    | Path to generate a JUnit report                                               |
| --reporter-html [string]     | Path to generate an HTML report                                               |
| --insecure                   | Allow insecure server connections                                             |
| --tests-only                 | Only run requests that have tests                                             |
| --bail                       | Stop execution after a failure of a request, test, or assertion               |
| --csv-file-path              | CSV file to run the collection with                                           |
| --reporter--skip-all-headers | Skip all headers in the report                                                |
| --reporter-skip-headers      | Skip specific headers in the report                                           |
| --client-cert-config         | Client certificate configuration by passing a JSON file                       |
| --delay [number]             | Add delay to each request                                                     |

## Scripting

Bruno cli returns the following exit status codes:

- `0` -- execution successful
- `1` -- an assertion, test, or request in the executed collection failed
- `2` -- the specified output directory does not exist
- `3` -- the request chain seems to loop endlessly
- `4` -- bru was called outside of a collection root directory
- `5` -- the specified input file does not exist
- `6` -- the specified environment does not exist
- `7` -- the environment override was not a string or object
- `8` -- an environment override is malformed
- `9` -- an invalid output format was requested
- `255` -- another error occurred

## Demo

![demo](assets/images/cli-demo.png)

## Support

If you encounter any issues or have any feedback or suggestions, please raise them on our [GitHub repository](https://github.com/usebruno/bruno)

Thank you for using Bruno CLI!

## Changelog

<!-- An absolute link is used here because npm treats links differently -->

See [https://github.com/usebruno/bruno/releases](https://github.com/usebruno/bruno/releases)

## License

[MIT](license.md)
