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

Run and inspect the mock servers in a Bruno workspace from the command line. A mock server is a `.yml` file in the workspace's `mocks` folder, the same file the Bruno app creates and runs. Create, change and delete mock servers in the app; the CLI never changes a mock file. Run these inside the workspace, or pass `--workspace-path`.

```bash
bru mock list
bru mock info orders-api
bru mock run orders-api
```

`bru mock run` starts the mock server in the foreground, prints its routes and logs every request it receives, with which response rules passed or failed. Press Ctrl+C to stop it. `--watch` reloads the routes when the mock file changes, and `--verbose` also logs each request's headers, query and body. Sensitive fields such as `Authorization`, tokens and API keys are shown as `<redacted>`; a body that is not JSON, or is larger than 64 KB, is shown only by its size.

A mock server names itself in the `Server` header of its responses, as `BrunoMock/<name>`, unless a response sets its own `Server` header. That is how a port conflict can name the mock holding the port even when it is running in another terminal, in the Bruno app or in another container, and it is also a readiness check: `curl -I http://localhost:4000`.

There is no `bru mock stop`. `bru mock run` is a foreground process, so Ctrl+C stops it, closing a terminal tab stops it, `docker stop` stops a container running it, and `kill` stops one you put in the background yourself.

Port rules for `bru mock run`:

- A port given with `--port`, or set in the mock file, is used as is. If it is busy, the command fails with exit code 17.
- With no port anywhere, it uses 4000, or any free port with a warning when 4000 is busy.
- `--port auto` uses any free port, chosen by the system.
- A port is checked on the address given with `--host`.
- Only ports in use right now count as busy. The Bruno app also refuses a port that another mock file in the workspace is set to use, even while that mock is stopped; `bru mock run` does not.

Mock Server Commands:

| Command                                   | Details                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| bru mock list                             | List the mock servers in the workspace                                      |
| bru mock info &lt;mock&gt;                | Show a mock server's settings and routes                                    |
| bru mock run &lt;mock&gt;                 | Start a mock server and log its requests                                    |

Mock Server Options:

| Option                            | Details                                                                     |
| --------------------------------- | --------------------------------------------------------------------------- |
| -p, --port [number\|auto]         | `bru mock run`: port to listen on, or `auto` for any free port              |
| -d, --delay [number]              | `bru mock run`: delay every response by this many milliseconds              |
| --host [string]                   | `bru mock run`: address to listen on (default `127.0.0.1`; `0.0.0.0` for containers) |
| -w, --watch                       | `bru mock run`: reload the routes when the mock file changes                |
| -v, --verbose                     | `bru mock run`: also log request headers, query and body, with sensitive fields redacted |
| --workspace-path [string]         | Path to the workspace (defaults to the nearest folder with a `workspace.yml`) |
| -j, --json                        | Every command except `bru mock run`: print JSON                             |

`<mock>` is a mock server name or the path to its `.yml` file.

Mock Server Exit Codes:

| Code | Meaning                                         |
| ---- | ----------------------------------------------- |
| 0    | Success, or stopped with Ctrl+C or SIGTERM      |
| 5    | A mock file path was not found                  |
| 10   | The mock file could not be parsed, or is not in a workspace's mocks folder |
| 11   | No workspace found                              |
| 17   | The configured port is in use                   |
| 18   | No mock server with that name                   |
| 255  | Anything else, such as an invalid option        |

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
| -f, --format [string]        | Format of the file results: "json" (default), "junit", or "html"              |
| --reporter-json [string]     | Path to generate a JSON report                                                |
| --reporter-junit [string]    | Path to generate a JUnit report                                               |
| --reporter-html [string]     | Path to generate an HTML report                                               |
| --insecure                   | Allow insecure server connections                                             |
| --http-version [string]      | 1.1, 2 or auto (HTTP/2 if supported). Default: collection's, else 1.1         |
| --tests-only                 | Only run requests that have tests                                             |
| --bail                       | Stop execution after a failure of a request, test, or assertion               |
| --csv-file-path              | CSV file to run the collection with                                           |
| --reporter-skip-all-headers  | Skip all headers in the report                                                |
| --reporter-skip-headers      | Skip specific headers in the report                                           |
| --client-cert-config         | Client certificate configuration by passing a JSON file                       |
| --delay [number]             | Add delay to each request                                                     |
| --env-file [string]          | Path to an environment file (.bru or .json), absolute or relative             |
| --global-env [string]        | Global environment name (workspace detected from path or --workspace-path)    |
| --global-env-var [string]    | Overwrite a single global environment variable, multiple usages possible      |
| --workspace-path [string]    | Path to the workspace directory (auto-detected when omitted)                  |
| --sandbox [string]           | JavaScript sandbox to use: "safe" (default) or "developer"                    |
| --cache-modules              | Share npm modules across script runs in the developer sandbox (default: false) |
| --experimental-cache-modules | Deprecated, use --cache-modules                                               |
| --disable-cookies            | Disable automatic cookie saving and sending (default: false)                  |
| --noproxy                    | Disable all proxy settings, both collection-defined and system (default: false) |
| --cache-ssl-session          | Reuse TLS sessions across requests for faster handshakes (default: false)     |
| --tags [string]              | Only run requests whose own or folder tags match                              |
| --exclude-tags [string]      | Skip requests whose own or folder tags match                                  |
| --verbose                    | Allow verbose output for debugging purposes                                   |
| --reporter-skip-request-body | Omit request bodies from the reporter output (default: false)                 |
| --reporter-skip-response-body | Omit response bodies from the reporter output (default: false)                |
| --reporter-skip-body         | Omit both request and response bodies from the reporter output (default: false) |

The body-omission flags only affect the report files. They do not remove response bodies that appear in test results, for example an assertion's `actual` value, so do not use them to redact sensitive data.

`auto` uses HTTP/2 only over HTTPS, for an `http://` server that speaks HTTP/2 (h2c), use `2`. Requests with NTLM auth always use HTTP/1.1.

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
