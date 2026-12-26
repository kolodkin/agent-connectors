# Connecting and sign-in

A chat app (Claude or ChatGPT) connects to `<BASE_URL>/mcp`. You allow it on this
server's own page, then sign in with your Google account. The setup steps are in
[setup/google.md](../setup/google.md).

## Environment variables

| Name | Meaning |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | the Google OAuth client this server signs in with |
| `ALLOWED_EMAIL` | the one Google account that may sign in |
| `BASE_URL` | the server's public URL |
| `TZ` | your IANA timezone, such as `Asia/Jerusalem` |
| `DEVTO_API_KEY` | optional, turns on the [dev.to tools](devto.md) |

- If one of the first four is missing, the server refuses to start and names each missing one. <!-- req: connect, setup, required -->
- `ALLOWED_EMAIL` matches in any letter case. <!-- req: connect, setup, email case -->
- A slash at the end of `BASE_URL` makes no difference. <!-- req: connect, setup, base url -->
- Without `TZ`, the timezone is `UTC`. <!-- req: connect, setup, default timezone -->
- With a `TZ` that is no known timezone, the server refuses to start. <!-- req: connect, setup, invalid timezone -->

## Adding the connector

- A chat app registers itself, with nothing for you to create or copy. <!-- req: connect, register, self -->
- It can receive access only at an `https` address, or at `http` on your own computer (`localhost` or `127.0.0.1`). <!-- req: connect, register, address -->
- The server's root page shows the connector URL. <!-- req: connect, register, root page -->

## The *Allow access?* page

Approve only a connector you just added yourself.

- The page names the chat app and the site that will receive access. <!-- req: connect, approval, page -->
- When the dev.to tools are on, the page says that the app can also create, edit and publish your posts. <!-- req: connect, approval, devto -->
- *Deny* ends the sign-in and tells the chat app that access was denied. <!-- req: connect, approval, deny -->
- A sign-in cannot finish before *Approve* is clicked on its page. <!-- req: connect, approval, first -->
- A sign-in left waiting for 10 minutes expires. <!-- req: connect, approval, lifetime -->

## The owner check

- Any Google account other than `ALLOWED_EMAIL` is refused, and nothing about it is stored. <!-- req: connect, owner, email -->
- An account whose email Google has not verified is refused. <!-- req: connect, owner, verified -->

While the Google app is in *Testing*, Google itself also refuses every account that is
not on its test-user list.

## Tokens

- `/mcp` refuses every request without a valid token from this server. <!-- req: connect, token, needed -->
- The chat app never receives a Google token, only tokens from this server. <!-- req: connect, token, own -->
- An access token lasts 1 hour. <!-- req: connect, token, access lifetime -->
- A refresh token not used for 30 days expires, and the chat app must sign in again. <!-- req: connect, token, refresh lifetime -->
- A refresh token works once: using it gives a new pair of tokens. <!-- req: connect, token, refresh once -->

## Reconnecting

While the Google app is in *Testing*, Google ends the server's access after 7 days, so
expect to sign in again every week.

- The first tool call after Google access ends fails with a message that says to reconnect. <!-- req: connect, reconnect, message -->
- From the next request on, the server refuses the chat app's tokens, so the app asks you to sign in again. <!-- req: connect, reconnect, sign in -->

## Spec

There are two separate OAuth flows. The server is the OAuth provider for the chat app,
and an OAuth client of Google.

```mermaid
flowchart LR
    Chat["Chat app<br/>(Claude / ChatGPT)"]
    Server["agent-connectors<br/>Deno Deploy + KV"]
    Google["Google<br/>OAuth + Health API"]

    Chat -- "MCP over HTTPS<br/>Bearer: server token" --> Server
    Server -- "Bearer: Google token" --> Google
```

```mermaid
sequenceDiagram
    autonumber
    actor Owner as You (browser)
    participant Chat as Chat app
    participant Server as agent-connectors
    participant Google

    Note over Chat,Server: Flow 1 — chat app ↔ server (server is the OAuth provider)
    Chat->>Server: POST /register (dynamic client registration)
    Chat->>Owner: open /authorize?client_id&code_challenge (PKCE)
    Owner->>Server: GET /authorize
    Server-->>Owner: "Allow access?" page (CSRF cookie)
    Owner->>Server: POST /authorize decision=approve
    Server-->>Owner: 302 → Google sign-in

    Note over Owner,Google: Flow 2 — server ↔ Google (server is the OAuth client)
    Owner->>Google: sign in, grant Health scopes
    Google-->>Server: GET /oauth/google/callback?code
    Server->>Google: exchange code → access + refresh token + id_token
    Server->>Server: owner check
    Server->>Server: save Google tokens in KV

    Server-->>Chat: 302 → redirect_uri?code (server's own code)
    Chat->>Server: POST /token (code + PKCE verifier)
    Server-->>Chat: access token + refresh token

    Note over Chat,Google: Every request afterwards
    Chat->>Server: POST /mcp, Authorization: Bearer <server token>
    Server->>Google: Health API, Authorization: Bearer <Google token>
    Google-->>Server: data
    Server-->>Chat: tool result
```

### Endpoints and registration

- The metadata documents under `/.well-known/` tell a chat app where to register, sign in and get tokens. <!-- req: connect, register, metadata -->
- A refused `/mcp` request answers 401 and points at that metadata. <!-- req: connect, token, needed, challenge -->
- `/mcp` accepts only `POST`, because the server keeps no session. <!-- req: connect, endpoint, post only -->
- The browser is never sent to an address that the chat app did not register. <!-- req: connect, register, exact address -->

### The approve page

- Another site cannot show the page in a frame. <!-- req: connect, approval, frame -->
- *Approve* counts only with the cookie that the page set, which scripts cannot read and other sites' forms do not send. <!-- req: connect, approval, cookie -->
- The chat app's name is shown as text, never as HTML. <!-- req: connect, approval, escaping -->
- The page's content policy sets no `form-action`, because browsers would then block the redirect that follows the buttons. <!-- req: connect, approval, form action -->
- A sign-in finishes once: its state cannot be used again. <!-- req: connect, approval, once -->

### Codes and tokens

- A sign-in without a PKCE `S256` challenge is refused. <!-- req: connect, token, pkce -->
- An authorization code works once, and a failed attempt also uses it up. <!-- req: connect, token, code once -->
- An authorization code expires after 5 minutes. <!-- req: connect, token, code lifetime -->
- An authorization code works only for the chat app, address and PKCE verifier it was issued for. <!-- req: connect, token, code binding -->
- A refresh token works only for the chat app it was issued to. <!-- req: connect, token, refresh binding -->
- The server stores only hashes of its own codes and tokens. <!-- req: connect, token, hashed -->

### Google access

- Every sign-in asks Google for consent and offline access, so it brings a new refresh token. <!-- req: connect, google, consent -->
- When Google sends no refresh token, the stored one is kept. <!-- req: connect, google, kept -->
- With no refresh token at all, the sign-in fails. <!-- req: connect, google, no refresh token -->
- The Google access token is renewed when it has a minute or less left. <!-- req: connect, google, renewal -->
