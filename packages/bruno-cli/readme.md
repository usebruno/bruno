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

If you want to use a response in a shell script, add `--print-response`. The response body is written to stdout exactly as the server sent it, and everything else the CLI prints (test results, the summary) goes to stderr, so you can pipe it straight into tools like `jq` or redirect a binary response to a file:

```bash
bru run request.bru --env Local --print-response | jq .id
bru run download-logo.bru --print-response > logo.png
```

Use `--print-response-mode headers` to print the status line and headers instead (like `curl -I`), or `--print-response-mode full` for both (like `curl -i`). `--print-response-mode` turns printing on by itself.

When more than one response is printed (several requests were selected, or `bru.setNextRequest()` ran a request again), each response is preceded by a `### <path>` line with the request's path relative to the collection, for example `### users/get-user.bru`. A request that was skipped or failed before a response arrived still gets its line, marked `[skipped]` or `[error: <message>]`, with nothing under it. A selected file that could not be parsed is listed the same way, marked `[skipped]`. Only the responses of the requests the runner runs are printed, not those of nested `bru.runRequest()` calls.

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
| --print-response             | Print each response body to stdout; all other output goes to stderr           |
| --print-response-mode        | What to print: "body" (default), "headers" or "full"                          |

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
