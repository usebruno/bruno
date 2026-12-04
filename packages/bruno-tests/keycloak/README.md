# Keycloak for the OAuth2 test collections

Backs the three collections in this package:

- `keycloak-authorization_code`
- `keycloak-client-credentials`
- `keycloak-password-credentials`

They all point at `{{key-host}}` = `http://localhost:8080`, realm `bruno`, client `account`.

## Start

```bash
cd packages/bruno-tests/keycloak
docker compose up -d

# ready when this returns 200
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/realms/bruno/.well-known/openid-configuration
```

`realm-bruno.json` is auto-imported on first boot (`start-dev --import-realm`).

Stop / reset:

```bash
docker compose down      # keeps nothing — dev mode uses an in-memory H2 DB, so every
                         # restart re-imports the realm fresh
```

## What's provisioned

| | |
|---|---|
| Realm | `bruno` |
| Clients | `account` (confidential), `account-console` (public, built-in) |
| **Client secret** | **`bruno-secret`** |
| Grants enabled | authorization_code (+PKCE), client_credentials (service account), password (direct access) |
| Redirect URIs | `bruno://app/oauth2/callback`, `http://localhost:8080/realms/bruno/bruno-callback`, plus `http://localhost:*` / `http://127.0.0.1:*` |
| Users | `bruno` / `bruno`, `admin` / `admin` |
| Master admin console | http://localhost:8080/admin — `admin` / `admin` |

The realm file deliberately **overrides Keycloak's built-in `account` client** (the collections
hardcode `client_id: account`), turning it into a confidential client with a known secret.

Because the import declares `account`, Keycloak **skips its entire default account-management
setup**. So the import must also hand-declare what that setup would have created, or the realm is
subtly broken:

- the `account-console` client — without it, `GET /realms/bruno/account` (the authorization_code
  `callback_url`) throws `NullPointerException ... client is null` and renders
  *"We are sorry... An internal server error has occurred"* right after login;
- the `account` client's standard roles;
- each user's `clientRoles` grant of `account` → `view-profile` / `manage-account` (a `defaultRole`
  block with client composites is **silently ignored** by the importer — grant on the user instead);
- `clientScopeMappings`: `account-console` runs with `fullScopeAllowed: false`, so without a scope
  mapping for the `account` roles its token carries no `resource_access.account`, the audience
  resolver never adds `aud: account`, and the Account REST API answers `401` — the console then
  renders *"Something went wrong — Sorry, an unexpected error has occurred."*

Verify a realm change against Keycloak's own stock copy in the `master` realm, which always has the
correct defaults:

```bash
TOK=$(curl -s -X POST http://localhost:8080/realms/master/protocol/openid-connect/token \
  -d grant_type=password -d client_id=admin-cli -d username=admin -d password=admin \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['access_token'])")

# compare clients, scope-mappings and default-roles between realms master and bruno
curl -s "http://localhost:8080/admin/realms/master/clients?clientId=account-console" -H "Authorization: Bearer $TOK"
```

## One manual step in Bruno

Each collection's `oauth2` environment declares `client_secret` as a **secret** var, so its value
is never written to `.bru`. In the app, open the collection → Environments → `oauth2` and set:

```
client_secret = bruno-secret
```

Then: `user_info_coll-auth` (inherits), `user_info_request-auth` (request-level), and
`user_info_custom` (reads `{{$oauth2.credentials.access_token}}` — run one of the other two first
so the credentials exist) should all return the userinfo JSON.

For `keycloak-authorization_code`, Bruno opens a browser window — log in as `bruno` / `bruno`.

### The callback URL depends on a preference

Bruno has two completely different authorization-code implementations, chosen by
**Preferences → General → "Use System Browser for OAuth2 Authorization"**. They need *different*
callback URLs, and using the wrong one fails silently — the browser simply sits on the callback page
and the app never receives anything.

| Preference | Code path | Callback URL that works |
|---|---|---|
| **On** | `authorize-user-in-system-browser.js` → `oauth2-protocol-handler` | `bruno://app/oauth2/callback` |
| **Off** | `authorize-user-in-window.js` (`will-redirect` / `did-navigate`) | an `http(s)` URL, e.g. `http://localhost:8080/realms/bruno/bruno-callback` |

With the preference **on**, Bruno opens your real browser and then waits for the OS to hand it a
`bruno://app/oauth2/callback` deep link. An `http://` callback can never route back into the app, so
the flow hangs forever on whatever the server rendered.

The fixtures ship with `bruno://app/oauth2/callback` (system-browser mode). The realm registers both
URIs, so flipping the preference only requires editing `callback_url` in
`keycloak-authorization_code/collection.bru` and `user_info_request-auth.bru`.

Note the original fixture value, `{{key-host}}/realms/bruno/account`, is wrong for *both* modes on
Keycloak 26: that path is the Account Console SPA, which boots and rewrites the address bar, so even
in-window interception only sees the callback for a few hundred milliseconds.

## Verified against this setup

All three grants, plus refresh and `/userinfo`, were exercised directly against the container:

```bash
# client_credentials
curl -s -X POST http://localhost:8080/realms/bruno/protocol/openid-connect/token \
  -d grant_type=client_credentials -d client_id=account -d client_secret=bruno-secret -d scope=openid

# password
curl -s -X POST http://localhost:8080/realms/bruno/protocol/openid-connect/token \
  -d grant_type=password -d client_id=account -d client_secret=bruno-secret \
  -d scope=openid -d username=bruno -d password=bruno
```

## Known quirk in the fixtures

`keycloak-client-credentials/user_info_request-auth.bru` has `client_secret: {{client_secret}}a`
(stray trailing `a`). That request will fail with `invalid_client` against any correctly
configured server. Left as-is — it's existing test data, not a server-config problem.
