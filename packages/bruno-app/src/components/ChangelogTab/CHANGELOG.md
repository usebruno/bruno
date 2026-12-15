## What's New in Bruno v4.5.0

Bruno v4.5.0 puts every way of adding a collection in one place, adds a Variables panel and HTTP/2 support in Beta, and takes Mock Servers out of beta. It also brings GitHub Copilot as an AI provider, intellisense for the Script API, and Postman Collection Format v3 import.

### One Place to Open, Import or Clone Collections

The new **Open collection** modal brings every way of adding a collection together: choose a folder, import from a file or URL, reopen a recent collection, or clone from Git.

* **My computer.** Bruno lists the collections it finds in your default collection location and workspace folders. Add more folders or search your whole computer, then open several at once.
* **Recents.** Reopen collections you used before, including ones you closed.
* **Git.** Search for collections across your connected GitHub accounts and clone the repository a collection lives in.

![Open collection modal](https://d3icksk7srk4uh.cloudfront.net/4.5.0/open-collection.png)

[Read Docs →](https://link.usebruno.com/docs/open-collection?version=4.5.0)

### Connecting GitHub Is Now Free

Anyone can now connect GitHub and search public collections. Searching private and company repositories needs a Pro plan or above, and you can start a trial right from the search results.

### Variables Panel

A new **Variables** panel in the right sidebar shows the variables a request uses, their resolved values and the scope each one comes from. Switch to **All Variables** to see everything available to the request, spot undefined variables, and edit values without leaving the request.

![Variables panel](https://d3icksk7srk4uh.cloudfront.net/4.5.0/variables-panel.png)

[Read Docs →](https://link.usebruno.com/docs/variables-panel?version=4.5.0)

### HTTP/2 (Beta)

Bruno can now send requests over HTTP/2. Choose HTTP/2, or Auto to let Bruno agree on the version with the server. HTTP/1.1 stays the default.

[Read Docs →](https://link.usebruno.com/docs/http2?version=4.5.0)

### Mock Servers Are Generally Available

Mock Servers are out of beta. Mocks you created in beta builds open and run unchanged.

* **Presence and null checks in rules.** A rule can now match when a header, query param or body field exists, does not exist, or is null. For example, return a 401 when there is no `Authorization` header.

![Mock server rules](https://d3icksk7srk4uh.cloudfront.net/4.5.0/mock-rules.png)

### GitHub Copilot and AI Controls

* **GitHub Copilot provider.** In Preferences → AI, sign in with GitHub and run Bruno AI on your existing Copilot seat. No API key needed.
* **Turn AI off across your organization (Windows).** Admins set the `BrunoAIDisabled` registry value to `1` to turn AI off in free and paid editions.
* **Custom CA certificates.** AI requests use the CA certificate from General settings, so AI works behind corporate proxies.

[Read Docs →](https://link.usebruno.com/docs/ai?version=4.5.0)

### Script Editor Intellisense

Autocomplete now shows a summary beside each Script API member, and hovering shows its signature, parameter types, return type and a link to the docs. It works in the Script, Tests and gRPC hooks editors.

* **`bru.getGlobalEnvName()`** returns the name of the active global environment, in the app and the CLI.
* **gRPC scripting** is out of beta.

![Script API intellisense](https://d3icksk7srk4uh.cloudfront.net/4.5.0/intellisense.png)

### Import Postman Collection Format v3

Bruno now imports Postman Collection Format v3 (JSON) for HTTP, GraphQL and gRPC requests, from the Import modal or `bru import postman`. v3 is the only format Postman exports for gRPC collections.

### A Cleaner Workspace

* **Closable tabs and a start page.** Every workspace tab can now be closed. When nothing is open, a start page offers quick ways to create a request, open a collection or get help.
* **Workspace header.** The workspace has its own header with a Git control, the global environment selector and a menu for common actions.
* **Save all.** Save every unsaved request in the workspace from the sidebar Collections menu or with `Alt+Shift+S`.
* **Git clone on macOS.** If an HTTPS clone fails on credentials, Bruno offers to retry with the SSH URL.

### OpenAPI Sync

When a spec changes a request's name or description, the sync review now shows it and you choose whether to apply it. A sync source that comes with a shared collection is no longer fetched until you approve it.

### Settings and Layout

* **Collection settings in one place.** Presets, Client Certificates and Proxy now live in a single Settings tab.
* **Clearer request timeout.** Request settings show the inherited timeout and where it comes from.
* **Configurable response size limit.** Set the maximum response size the response pane will show.
* **Drag to collapse the sidebar.** Drag the sidebar edge in to collapse it, and drag or click it to bring it back.

### Performance

* **Lower memory use.** Responses are now stored outside of memory, so memory stays lower when you send large or many requests.
* **WSL collections.** Collections stored in WSL use far less CPU.

---

For the complete list of changes, see the [Release changelog](https://www.usebruno.com/changelog).
