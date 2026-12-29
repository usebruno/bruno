## What's New in Bruno v4.5.0

With Bruno v4.5.0, every collection you need is a search away, whether it's on your computer or somewhere on GitHub. Once it's open, track down every variable a request uses in the new Variables panel, mock APIs with Mock Servers (now generally available), try HTTP/2 in Beta, and power Bruno AI with your existing Copilot seat.

### One Place to Open, Import or Clone Collections

The new **Open collection** modal brings every way of adding a collection together: choose a folder, import from a file or URL, reopen a recent collection, or clone from Git.

![Open collection modal](https://d3icksk7srk4uh.cloudfront.net/v4.5.0/unified-open-import-modal.png)

[Read Docs →](https://link.usebruno.com/docs/open-collection?version=4.5.0)

### Local Collection Search

Bruno now finds the collections already on your computer. Search for one by its name and open it, with no need to remember where it's saved. Pick several to open them at once.

![Local collection search](https://d3icksk7srk4uh.cloudfront.net/v4.5.0/local-collection-search.png)

[Read Docs →](https://link.usebruno.com/docs/local-collection-search?version=4.5.0)

### GitHub Collection Search

You can now search GitHub for a collection directly by its name and clone the repository it's in. No need to know the repository name or the folder it sits under. Connecting a GitHub provider is now free.

![GitHub collection search](https://d3icksk7srk4uh.cloudfront.net/v4.5.0/github-collection-search.png)

[Read Docs →](https://link.usebruno.com/docs/github-collection-search?version=4.5.0)

### Variables Panel

The new **Variables** panel in the right sidebar shows each variable a request uses, its value and where it comes from. Spot undefined variables and edit values without leaving the request.

![Variables panel](https://d3icksk7srk4uh.cloudfront.net/v4.5.0/variables-panel-2.png)

[Read Docs →](https://link.usebruno.com/docs/variables-panel?version=4.5.0)

### Mock Servers Are Generally Available

Mock Servers are out of beta and ready for everyday use. Your beta mocks keep working as they are. Rules can now also check whether a header, query param or body field is present or null.

![Mock server rules](https://d3icksk7srk4uh.cloudfront.net/v4.5.0/mock-rules.png)

[Read Docs →](https://link.usebruno.com/docs/mock-server?version=4.5.0)

### HTTP/2 (Beta)

Bruno can now send requests over HTTP/2. Set the HTTP version for the whole app in Preferences, and override it for any collection in its settings. Choose HTTP/2, or Auto to let Bruno agree on the version with the server.

![HTTP/2 version selector](https://d3icksk7srk4uh.cloudfront.net/v4.5.0/http2.png)

[Read Docs →](https://link.usebruno.com/docs/http2?version=4.5.0)

### GitHub Copilot and AI Controls

Power Bruno AI with your existing GitHub Copilot seat. Sign in from Preferences → AI, no API key needed. Admins can also turn AI off across the organization on Windows, and AI now works behind corporate proxies.

![GitHub Copilot in AI preferences](https://d3icksk7srk4uh.cloudfront.net/v4.5.0/github-copilot-2.png)

[Read Docs →](https://link.usebruno.com/docs/github-copilot?version=4.5.0)

### Script Editor Intellisense

Autocomplete now shows a summary beside each Script API member, and hovering shows its signature, parameter types, return type and a link to the docs. It works in the Script, Tests and gRPC hooks editors.

![Script API intellisense](https://d3icksk7srk4uh.cloudfront.net/v4.5.0/inteliisense.png)

### Import Postman Collection Format v3

Bruno now imports Postman Collection Format v3 (JSON) for HTTP, GraphQL and gRPC requests, from the Import modal or `bru import postman`. v3 is the only format Postman exports for gRPC collections.

### More Improvements

* **Save all.** Save every unsaved request in the workspace with `Alt+Shift+S` (`Option+Shift+S` on macOS) or from the sidebar Collections menu.
* **Configurable response size limit.** Set the largest response the response pane will show.
* **OpenAPI Sync.** When a spec renames a request or changes its description, sync review page shows the change and lets you choose whether to apply it.

### Performance

* **Lower memory use.** Responses are now stored outside of memory, so memory stays lower when you send large or many requests.
* **WSL collections.** Improved performance for collections stored in WSL.

---

For the complete list of changes, see the [Release changelog](https://www.usebruno.com/changelog).
