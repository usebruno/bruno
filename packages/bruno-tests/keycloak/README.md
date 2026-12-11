# Keycloak for the OAuth2 test collections

A local OIDC server backing the three OAuth2 fixture collections in this package:

- `keycloak-authorization_code`
- `keycloak-client-credentials`
- `keycloak-password-credentials`
- `keycloak-implicit`

They all expect realm `bruno` and client `bruno` at `{{key-host}}` = `http://localhost:8080`.

## Start

```bash
cd packages/bruno-tests/keycloak
docker compose up -d
```

Docker pulls Keycloak `26.8.2` on first run, so nothing else to install. The realm is imported
automatically from `realm-bruno.json`. It's ready when this returns `200`:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/realms/bruno/.well-known/openid-configuration
```

Port 8080 is also used by other fixture collections in this package. If it's taken, set `KC_PORT`
and update `key-host` in the collection's `oauth2` environment to match:

```bash
KC_PORT=8088 docker compose up -d
```

The realm accepts redirects on any localhost port, so nothing else needs changing.

## Credentials

| | |
|---|---|
| Realm | `bruno` |
| Client | `bruno` |
| Client secret | `bruno-secret` |
| Users | `bruno` / `bruno`, `admin` / `admin` |
| Admin console | http://localhost:8080/admin — `admin` / `admin` |

Enabled grants: authorization_code (with PKCE), client_credentials, password, implicit.

## Run the collections

1. Open the collection in Bruno.
2. Select the **`oauth2`** environment — without it `{{key-host}}` is empty.
3. Set `client_secret` = `bruno-secret` in that environment. It's a secret var, so it is never
   written to disk and starts blank. (`keycloak-implicit` needs no secret — implicit returns the
   token straight from the authorization endpoint.)
4. Run the requests. Each returns the Keycloak `/userinfo` payload:
   - `user_info_coll-auth` — collection-level auth
   - `user_info_request-auth` — request-level auth
   - `user_info_custom` — reads `{{$oauth2.credentials.access_token}}`, so run one of the other two
     first to populate it

`keycloak-authorization_code` and `keycloak-implicit` open a window — log in as `bruno` / `bruno`.

## Customizing

The admin console at http://localhost:8080/admin (`admin` / `admin`) is the fastest way to change
the server for a test — add users or clients, toggle grant types, edit scopes. Useful knobs:

| To test | Where |
|---|---|
| Token refresh without waiting 5 minutes | Realm settings → Tokens → **Access Token Lifespan** (default 300s; drop it to 1 minute) |
| A user with different claims | Users → Add user, then Credentials → Set password |
| A public client, or one without PKCE | Clients → `bruno` → Settings |
| What a request actually sent | Realm settings → Sessions, or the container logs via `docker compose logs -f` |

Changes made this way live only in the running container. `docker compose down` discards them and
the next `up` re-imports `realm-bruno.json`, so experiments can't leave the fixture in a bad state.

### Making a change stick

Edit `realm-bruno.json` — it's re-imported on every fresh start. To keep tweaks without committing
them, boot your own realm file instead (`realm-*.json` is gitignored):

```bash
cp realm-bruno.json realm-mine.json
KC_REALM_FILE=./realm-mine.json docker compose up -d
```

On Windows PowerShell:

```powershell
Copy-Item realm-bruno.json realm-mine.json
$env:KC_REALM_FILE = './realm-mine.json'
docker compose up -d
```

## Stop / reset

```bash
docker compose down
```

Dev mode uses an in-memory database, so this discards all state and the next `up` re-imports the
realm clean. Use it to clear sessions if Keycloak stops prompting for login.
