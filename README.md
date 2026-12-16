# OIDC Mock Server

Basic OIDC mock server to use for development and testing purposes.

## Overview

This is a lightweight OpenID Connect (OIDC) provider implementation designed for development and testing environments. It provides OIDC authentication flows and user and client management endpoints.

## Getting Started

### Quick Start with Docker (Recommended)

The easiest way to get started is using Docker Compose:

1. Clone the repository
2. Navigate to the example directory:

   ```bash
   cd example
   ```
3. Start the service:

   ```bash
   docker-compose up -d
   ```

The server will be available at `http://localhost:3000` with pre-configured users from `store/users.json`.

### Local Development

#### Prerequisites

-   Node.js 22 or higher
-   pnpm

#### Environment Setup

Create a `.env` file in the root directory with the following variables:

```env
NODE_ENV=development
PORT=3000
ISSUER=http://localhost:3000
CLIENT_ID=client-id
CLIENT_SECRET=client-secret
REDIRECT_URIS=http://localhost:8080/api/auth/callback/mock-oidc-provider
POST_LOGOUT_REDIRECT_URIS=http://localhost:8080/
INITIAL_USERS_FILE=./store/users.json
```

#### Installation & Development

```bash
# Install dependencies
pnpm install

# Start development server
pnpm dev
```

The server will start on `http://localhost:3000` with hot reload enabled.

#### Build for Production

```bash
pnpm build
```

### Configuration

#### Environment Variables

| Variable                    | Description                                                     | Default                         | Required |
| --------------------------- | --------------------------------------------------------------- | ------------------------------- | -------- |
| `NODE_ENV`                  | Environment mode                                                | `development`                   | No       |
| `PORT`                      | Server port                                                     | `3000`                          | No       |
| `ISSUER`                    | OIDC issuer URL                                                 | -                               | Yes      |
| `CLIENT_ID`                 | OAuth client ID                                                 | -                               | Yes      |
| `CLIENT_SECRET`             | OAuth client secret                                             | -                               | Yes      |
| `REDIRECT_URIS`             | Redirect URIs (see formats below)                               | -                               | Yes      |
| `POST_LOGOUT_REDIRECT_URIS` | Registered logout return URIs (same formats as `REDIRECT_URIS`) | Empty list                      | No       |
| `INITIAL_USERS_FILE`        | Path to initial users JSON file                                 | `./store/users.json`            | No       |
| `JWKS_EXTRA_KEYS`           | Comma-separated publish-only algorithm/curve pairs (see below)  | Empty list                      | No       |
| `ACCESS_TOKEN_TTL`          | Access token lifetime in seconds                                | OIDC provider default (1 hour)  | No       |
| `ID_TOKEN_TTL`              | ID token lifetime in seconds                                    | OIDC provider default (1 hour)  | No       |
| `REFRESH_TOKEN_TTL`         | Refresh token lifetime in seconds                               | OIDC provider default (14 days) | No       |

Token TTL settings must be positive whole numbers of seconds. When omitted, the OIDC provider's
default expiration behavior is used.

Set `JWKS_EXTRA_KEYS` to a comma- or newline-separated list of algorithm/curve pairs, for example:

```env
JWKS_EXTRA_KEYS=ES256K:secp256k1,ES256:P-256,EdDSA:Ed25519
```

Supported pairs are `ES256:P-256`, `ES384:P-384`, `ES512:P-521`, `ES256K:secp256k1`,
`EdDSA:Ed25519`, and `EdDSA:Ed448`. Each entry generates a separate public key, so a pair can be
repeated to simulate multiple keys. Invalid or unsupported pairs prevent startup. Keys remain stable
until the server restarts.

These keys are published only to test clients against a mixed JWKS: the provider does not use them
to sign tokens or advertise additional signing algorithms in OIDC discovery. The default `RS256`
signing behavior is unchanged.

##### REDIRECT_URIS Configuration

The `REDIRECT_URIS` environment variable supports multiple formats:

**String format (comma-separated):**

```env
REDIRECT_URIS=http://localhost:8080/callback,https://oidcdebugger.com/debug
```

**Multiline format (in docker-compose.yml):**

```yaml
environment:
    REDIRECT_URIS: |
        https://oidcdebugger.com/debug
        http://localhost:8080/callback
```

**Single URL:**

```env
REDIRECT_URIS=https://oidcdebugger.com/debug
```

#### User Store

The application loads initial users from a JSON file (default: `./store/users.json`). See `example/store/users.json` for the expected format:

```json
[
    {
        "sub": "john_doe",
        "email": "john.doe@acme.org",
        "username": "john_doe",
        "firstName": "John",
        "lastName": "Doe",
        "roles": ["administrator", "user"],
        "password": "password123"
    }
]
```

#### OIDC flow debugging

For testing and debugging OIDC flows, you can use the [OIDC Debugger](https://oidcdebugger.com/) website. This tool allows you to:

-   Test authorization code flows
-   Validate token responses
-   Debug OIDC configuration issues
-   Inspect JWT tokens and claims

Simply configure the OIDC Debugger with your mock server's issuer URL (`http://localhost:3000`) and client credentials to test the authentication flow.

## API Endpoints

### User Management

The mock OIDC provider includes several user management endpoints for creating, updating, and retrieving user information.

#### Create a New User

Creates a new user account with basic profile information and credentials.

**Endpoint:** `POST /user`

**Headers:**

-   `Content-Type: application/json`
-   `Accept: application/json`

**Request Body:**

```json
{
    "sub": "test_user",
    "email": "test.user@acme.org",
    "username": "test_user",
    "firstName": "Test",
    "lastName": "User",
    "roles": ["user"],
    "password": "password123"
}
```

**Example:**

```bash
curl -X POST http://localhost:3000/user \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{
    "sub": "test_user",
    "email": "test.user@acme.org",
    "username": "test_user",
    "firstName": "Test",
    "lastName": "User",
    "roles": ["user"],
    "password": "password123"
  }'
```

#### Update User Profile

Updates the profile information for an existing user by username.

**Endpoint:** `PUT /user/{username}`

**Headers:**

-   `Content-Type: application/json`
-   `Accept: application/json`

**Request Body:**

```json
{
    "firstName": "John",
    "lastName": "Doe"
}
```

**Example:**

```bash
curl -X PUT http://localhost:3000/user/john_doe \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{
    "firstName": "John",
    "lastName": "Doe"
  }'
```

#### Get User Information

Retrieves user profile information by username.

**Endpoint:** `GET /user/{username}`

**Headers:**

-   `Content-Type: application/json`
-   `Accept: application/json`

**Example:**

```bash
curl -X GET http://localhost:3000/user/john_doe \
  -H "Content-Type: application/json" \
  -H "Accept: application/json"
```

### Client Management

The client configured by `CLIENT_ID`, `CLIENT_SECRET`, and `REDIRECT_URIS` is loaded at startup.
The following endpoints can manage that client and additional clients immediately, without restarting
the server. All clients use the authorization code flow.

Client changes are stored in memory only. Restarting the server discards API-created clients and
restores the environment-configured client. Renaming or deleting a client makes its old ID unavailable
for subsequent OIDC requests; existing tokens and grants are not explicitly revoked.

These endpoints are unauthenticated and intended only for trusted development and test environments.
Client management endpoints are always enabled.

Send request bodies with `Content-Type: application/json`.

#### Create a Client

**Endpoint:** `POST /client`

All three fields below are required. `client_id` and `client_secret` must be non-empty strings, and
`redirect_uris` must be a non-empty array of valid redirect URIs.
Optional `post_logout_redirect_uris` is an array of registered logout return URLs, with no fragments.
Omitting it registers no logout return URLs; `[]` is also valid.

```bash
curl -X POST http://localhost:3000/client \
  -H "Content-Type: application/json" \
  -d '{
    "client_id": "another-client",
    "client_secret": "another-secret",
    "redirect_uris": ["http://localhost:8080/callback"],
    "post_logout_redirect_uris": ["http://localhost:8080/"]
  }'
```

Returns `201` with `{"success":true,"client_id":"another-client"}`.

#### Update a Client

**Endpoint:** `PUT /client/{clientId}`

Provide one or more of `client_id`, `client_secret`, `redirect_uris`, and `post_logout_redirect_uris`.
Omitted fields are preserved; URI arrays replace the existing arrays. Set `post_logout_redirect_uris`
to `[]` to remove all logout return URLs. Providing a different `client_id` renames the
client, and the old ID stops working. URL-encode the client ID in the path when necessary.

```bash
curl -X PUT http://localhost:3000/client/another-client \
  -H "Content-Type: application/json" \
  -d '{
    "client_secret": "updated-secret",
    "redirect_uris": ["http://localhost:8080/new-callback"]
  }'
```

Returns `200` with `{"success":true,"client_id":"another-client"}`.

#### Delete a Client

**Endpoint:** `DELETE /client/{clientId}`

```bash
curl -X DELETE http://localhost:3000/client/another-client
```

Returns `200` with `{"success":true}`.

Validation, conflict, and not-found errors return `{"success":false,"error":"..."}`. Invalid bodies or client
metadata return `400`; updating or deleting an unknown client returns `404`; creating a duplicate ID
or renaming to an existing ID returns `409`. Invalid updates leave the existing configuration intact.
Successful responses do not include client secrets.

### Health Check

**Endpoint:** `GET /health`

Returns server status.

**Example:**

```bash
curl http://localhost:3000/health
```

## OIDC Endpoints

The server provides standard OIDC endpoints for authentication flows:

-   `/interaction/:uid` - Interactive authentication
-   `/interaction/:uid/login` - Login form submission

### RP-Initiated Single Logout

Discover `end_session_endpoint` at `/.well-known/openid-configuration` (by default,
`${ISSUER}/session/end`). Navigate the browser to this endpoint with the provider session cookies:

```text
/session/end?id_token_hint=<ID_TOKEN>&post_logout_redirect_uri=http%3A%2F%2Flocalhost%3A8080%2F&state=<STATE>
```

Use the ID token issued to the client as `id_token_hint`. Alternatively, pass `client_id` to identify
the client when no ID token is available. The provider's confirmation page asks the user to sign out;
choosing **Yes, sign me out** ends the shared provider session, so subsequent authorization requests
for any client require login. Merely visiting the endpoint does not terminate an authenticated session.

`post_logout_redirect_uri` must match a URL registered for that client using
`POST_LOGOUT_REDIRECT_URIS` (startup client) or `post_logout_redirect_uris` (client API).
Unregistered return URLs are rejected, not redirected to. When a registered return URL is supplied,
the provider returns `state` unchanged as a query parameter. With no return URL, it shows its own
logout success page. Without either an ID token hint or client ID, a requested return URL is ignored.

This uses `oidc-provider`'s standard RP-initiated logout, including its confirmation and CSRF checks.
It does not send front-channel or back-channel notifications or clear application-local sessions.
Applications should also clear their own login state. Provider state remains in memory and is lost
on restart, as with the existing authentication implementation.

## Development

### Scripts

-   `pnpm dev` - Start development server with watch mode
-   `pnpm build` - Build the project
-   `pnpm test` - Run API tests
-   `pnpm check` - Check formatting and lint without modifying files
-   `pnpm format` - Format code using Biome

Pull requests targeting `master` run formatting, lint, build, and test checks. Docker images are built
and published only on pushes to `master` and version tags matching `v*`.

### Docker

A Dockerfile is included for containerized deployment. See the example directory for docker-compose configuration.
