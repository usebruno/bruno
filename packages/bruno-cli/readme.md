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
| --http-version [string]      | HTTP version: http1 (default), http2 (forced) or auto (HTTP/2 if supported)   |
| --http2                      | Shorthand for --http-version http2                                            |
| --tests-only                 | Only run requests that have tests                                             |
| --bail                       | Stop execution after a failure of a request, test, or assertion               |
| --csv-file-path              | CSV file to run the collection with                                           |
| --reporter--skip-all-headers | Skip all headers in the report                                                |
| --reporter-skip-headers      | Skip specific headers in the report                                           |
| --client-cert-config         | Client certificate configuration by passing a JSON file                       |
| --delay [number]             | Add delay to each request                                                     |

## HTTP version

By default the CLI sends requests over HTTP/1.1. To use HTTP/2, pass `--http-version`:

```bash
# HTTP/2 when the server supports it, otherwise HTTP/1.1
bru run --env Local --http-version auto

# Always HTTP/2
bru run requests/ping.bru --http2
```

- `auto` checks during the TLS handshake (ALPN) whether the server supports HTTP/2, and uses HTTP/1.1 if not.
- Without the flag, the collection's setting is used: `requestSettings.http.httpVersion` in `bruno.json`, or `request.settings.http.httpVersion` in `opencollection.yml`. With neither, HTTP/1.1 is used. The CLI does not read the app's Preferences.
- GraphQL requests use the collection's GraphQL setting (`requestSettings.graphql.httpVersion`), which can differ from the HTTP one.
- Requests with NTLM auth always use HTTP/1.1, even with `--http2`.
- For `http://` URLs, `auto` uses HTTP/1.1. Only `http2` sends unencrypted HTTP/2 (h2c), and h2c does not work through a proxy.
- In `auto`, if a server refuses HTTP/2 with `HTTP_1_1_REQUIRED`, the request is retried once over HTTP/1.1, and that server stays on HTTP/1.1 for 10 minutes.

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
