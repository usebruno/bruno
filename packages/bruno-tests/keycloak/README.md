# Keycloak for the OAuth2 test collections

A local OIDC server backing the three OAuth2 fixture collections in this package:

- `keycloak-authorization_code`
- `keycloak-client-credentials`
- `keycloak-password-credentials`

They all expect realm `bruno` and client `account` at `{{key-host}}` = `http://localhost:8080`.

## Start

```bash
cd packages/bruno-tests/keycloak
docker compose up -d
```

Docker pulls the Keycloak image on first run, so nothing else to install. The realm is imported
automatically from `realm-bruno.json`. It's ready when this returns `200`:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/realms/bruno/.well-known/openid-configuration
```

## Credentials

| | |
|---|---|
| Realm | `bruno` |
| Client | `account` |
| Client secret | `bruno-secret` |
| Users | `bruno` / `bruno`, `admin` / `admin` |
| Admin console | http://localhost:8080/admin — `admin` / `admin` |

Enabled grants: authorization_code (with PKCE), client_credentials, password.

## Run the collections

1. Open the collection in Bruno.
2. Select the **`oauth2`** environment — without it `{{key-host}}` is empty.
3. Set `client_secret` = `bruno-secret` in that environment. It's a secret var, so it is never
   written to disk and starts blank.
4. Run the requests. Each returns the Keycloak `/userinfo` payload:
   - `user_info_coll-auth` — collection-level auth
   - `user_info_request-auth` — request-level auth
   - `user_info_custom` — reads `{{$oauth2.credentials.access_token}}`, so run one of the other two
     first to populate it

For `keycloak-authorization_code`, Bruno opens a window — log in as `bruno` / `bruno`.

## Stop / reset

```bash
docker compose down
```

Dev mode uses an in-memory database, so this discards all state and the next `up` re-imports the
realm clean. Use it to clear sessions if Keycloak stops prompting for login.

## Notes

- The realm registers `bruno://app/oauth2/callback` alongside the HTTP redirect URIs, so the
  collections also work with **Preferences → General → "Use System Browser for OAuth2
  Authorization"** enabled, after pointing `callback_url` at that deep link.
- `keycloak-client-credentials/user_info_request-auth.bru` has `client_secret: {{client_secret}}a`
  (stray trailing `a`) and fails with `invalid_client`. That's the fixture, not the server.
