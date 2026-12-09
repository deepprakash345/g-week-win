# Collector backend alignment plan

## Scope and evidence

Align `tools/form-connections/` with the collector implementation inspected in:

- `aem-forms-collector/src/index.js`: `run`.
- `aem-forms-collector/src/utils/googleOauthProvider.js`:
  `route_request`, `getGoogleConnections`, `startGoogleConnection`,
  `getCurrentGoogleConnectionAttempt`, and `completeGoogleConnection`.

Implementation scope: steps 1-3 and focused frontend validation. Steps 4 and 5
are excluded at the user's request. The mock receives only the compatibility
change needed to start without a connection name; its lifecycle is not being
overhauled. Destination mode remains mock-only. No collector changes or push
are included. Existing uncommitted polling changes are preserved.

The supplied backend implements site-level Google authorization, not the
frontend's full multi-connection and form-destination model.

## Connector extension point

The app renders connector cards from `tools/form-connections/connectors/index.js`.
Google-specific routes, response validation, metadata, mocks, and the mock-only
destination view live in `connectors/google-sheet/`. The shared transport
(`api.js`), popup flow, card renderer, and app shell are provider-neutral.

To add a connector, create its module and import/register its definition in
`connectors/index.js`. No changes to the shell or card renderer are required.
A definition contains unique `id`, `name`, `description`, `icon` (short text),
and `createApi(options)` / `createMockApi()` factories. Optional `authName`
controls button labels; `attemptLifetimeMinutes` describes the backend's
attempt lifetime in error messages.

Adapters normalize their backend contract to:

- `listConnections({ org, site })`: an empty array or a single site connection
  with `status` and optional ISO `connectedAt`.
- `startConnection({ org, site })`: `{ url }`, validated by the adapter.
- `getAttempt({ org, site })`: pending, success with `connectionId`, or failed
  with `error`, as described below.

Factories receive the collector `baseUrl` and `getToken` callback. They can
reuse `createClient` from `api.js` for authenticated JSON requests and error
handling while owning their routes and response mapping. Each card owns its
API instance, loading/error state, retry, and refresh. Shared polling remains
an immediate first check followed by five-second intervals.

`renderMockDestination` is an optional connector-specific legacy view. Live
destination mode remains unsupported; the Google mock view is selected by
`?mock=1&mode=destination&connector=google-sheet`.

## Verified backend contract

All connection routes use `/connections/google-sheet`. Encode org and site as
individual URL path segments.

| Operation | Method and path | Request | Successful response |
| --- | --- | --- | --- |
| List site connection | `GET /connections/google-sheet/{org}/{site}` | No body | Bare JSON array: `[]` or `[{ "type": "google-sheet", "status": "connected", "connectedAt": "<ISO timestamp>" }]` |
| Start authorization | `POST /connections/google-sheet/start` | JSON `{ "org": "...", "site": "..." }` | `{ "url": "<Google authorization URL>" }` |
| Read current attempt | `GET /connections/google-sheet/currentAttempt/{org}/{site}` | No body | `{ "status": "pending" }`, `{ "status": "success", "connectionId": "conn-..." }`, or `{ "status": "failed", "error": "..." }` |
| Google callback | `GET /connections/google-sheet/callback` | Google supplies `state` and either `code` or `error` in the query | `{ "status": "connected" }` on success; handled by the collector, not fetched by the app |

The backend also accepts GET with org/site query parameters on `/start`;
retain POST in the app. OPTIONS is handled by the connection router.

Important semantics:

- There is one stored connection per org/site, keyed internally by
  `${org}_${site}_google-sheet`. Do not expose this storage key as an API ID.
- The list response does not contain `id`, `name`, `provider`, or `scopes`.
  Although storage contains a connection ID, the list projection omits it.
- Start validates only org/site. Names and connection IDs are not persisted
  from this request. Start does not return an attempt ID.
- An unexpired attempt prevents another start with HTTP 409. Attempts expire
  after ten minutes, including failed attempts.
- Polling an absent or expired attempt returns HTTP 404. Reading a successful
  attempt conditionally deletes it: success is consumed once. Another poll,
  including one from a second tab, can receive 404.
- A failed attempt remains readable until expiration; the current backend
  does not support immediately retrying it through another start.
- Callback success atomically saves/replaces the site's connection and marks
  the attempt successful. Google tokens remain on the collector.
- Successful JSON responses have `Cache-Control: no-store`. Errors are
  plain-text bodies with an `x-error` header, not `{ "message": ... }`.

## Gaps in the current app

| Area | Current app | Required alignment |
| --- | --- | --- |
| List path | Already uses the backend's org/site path locally | Preserve it and its updated URL-encoding test |
| List body | Reads `data.connections || []` | Accept the bare array; reject malformed bodies instead of silently showing an empty list |
| Connection UI | Renders `c.name`, uses `c.id`, supports several named connections | Render a single site connection with a presentational Google Sheets label and backend status/timestamp |
| Start | Sends org/site plus name/connectionId; requires a name in the UI | Send only org/site and remove the unsupported naming requirement |
| Start response | Real flow only needs `url`; mock still returns an attempt ID | Make `{ url }` the tested contract; do not require or generate a polling attempt ID |
| Polling | Local changes use tenant-based `currentAttempt` | Preserve these changes and test the consume-on-success lifecycle |
| Reauthorization | Assumes an existing connection ID can be passed to start | Use the same tenant-scoped start; explain that successful authorization replaces the site's connection |
| Disconnect and spreadsheet validation | Calls routes not implemented in the supplied backend | Remove or disable these real-backend actions; do not invent replacement routes |
| Destination mode | Calls `/destinations` and expects selectable connection IDs | Show an explicit unsupported-feature message before issuing destination requests |
| Mock | Supports multiple named connections and repeatable success reads | Match the real site-level connection and attempt semantics |

The backend index delegates only this connection prefix to the Google router.
Other paths enter submission handling; changing their prefix alone will not
implement destination or disconnect APIs. Within the Google router, unmatched
routes can reach an undefined response and become HTTP 500, not a clean 404.

## Implementation sequence

### 1. Align the API adapter and fixtures

- Keep the three app-facing operations needed today: list, start, and current
  attempt. Keep callback processing entirely on the backend.
- Change `listConnections` to validate and return the bare array.
- Restrict the start body to org/site and validate that the successful response
  includes a usable authorization URL. Report a malformed response explicitly
  before attempting popup navigation.
- Preserve tenant-based `getAttempt({ org, site })` and path encoding.
- Preserve plain-text backend error messages through `ApiError`; do not turn
  404, 409, or malformed success responses into an empty/successful result.
- Replace old wrapped-list and attempt-ID fixtures with exact backend examples.

### 2. Align the supported connection UI

- Update `manage.js` and `add-connection.js` to display a site connection, not a
  list of named account records. A static Google Sheets label is display text,
  not a fabricated stored connection name.
- Remove the connection-name input and its validation.
- For no connection, show Connect Google. For an existing connection, show its
  status and offer Reconnect Google with a replacement explanation.
- Remove the unsupported Disconnect action in real-backend mode.
- After successful polling, refresh the list; do not rely on the returned
  connection ID appearing in the list response.
- In `form-connections.js`, explicitly gate destination mode as unavailable
  against this backend before `renderDestination` makes unsupported requests.
  Avoid presenting working mock destinations as proof of backend support.

### 3. Preserve popup behavior and explain attempt failures

- Continue opening the popup synchronously in the click handler, then navigate
  it to the start response's URL. Keep one serial poll per flow.
- Stop polling immediately after success; do not perform an extra success
  confirmation request, because success has already been consumed.
- Surface HTTP 409 as an existing authorization attempt, not an instruction to
  retry immediately. Explain that the backend currently retains failed/pending
  attempts until its ten-minute expiry.
- Treat polling 404 as no current attempt, not success. Explain that expiry or
  another tab consuming success can cause it. Do not blindly retry/restart.
- Keep the existing five-minute UI timeout explicit: it is shorter than the
  backend attempt TTL and does not cancel/delete the backend attempt.
- Retain explicit polling/network errors. The current flow closes the popup
  in `finally` on any such error, which can hide consent before it renders.
  Include this cause in the displayed error rather than reporting a Google
  rejection. Do not add silent retries or suppress failures.
- The callback returns JSON; the opener closes the popup after polling success.
  Do not assume the callback posts a message or closes its own window.

### 4. Make mock behavior representative

- Store at most one connection and one current attempt per tenant.
- Return connection summaries containing type/status/connectedAt, not invented
  backend IDs, names, provider values, or scopes.
- Return only `{ url }` from start and poll by tenant.
- Match start conflicts, attempt expiration, failed-attempt retention, and
  consume-on-success behavior using the existing delay/approval controls where
  useful. Keep tenants isolated.
- Remove or clearly isolate unsupported mock-only operations so real-backend
  UI paths cannot depend on them.

### 5. Verify deployment assumptions with the collector owner

- Set `GOOGLE_FORMS_SERVICE_REDIRECT_URI` to the intended collector callback,
  and register that exact URI in the Google OAuth web client. For ngrok, use
  the current HTTPS tunnel plus `/connections/google-sheet/callback`.
- The frontend base URL does not configure this environment variable.
  A localhost callback only works when the user's browser can reach that
  collector locally.
- Required start configuration: `GOOGLE_FORMS_SERVICE_CLIENT_ID`,
  `GOOGLE_FORMS_SERVICE_CLIENT_SECRET`, `GOOGLE_FORMS_SERVICE_REDIRECT_URI`,
  `GOOGLE_OAUTH_ATTEMPTS_TABLE`, and `GOOGLE_OAUTH_CONNECTIONS_TABLE`.
  DynamoDB client region comes from `AWS_REGION`.
- Verify authentication and tenant authorization at deployment. The two
  inspected backend files do not validate the app's bearer token or authorize
  org/site access. CORS allows `*`; CORS is not an authorization mechanism.
  Do not claim author-only sharing is enforced without verifying the actual
  gateway/middleware controls.
- The app's live mode waits for the DA SDK handshake. Direct standalone local
  live operation is not established by setting a collector URL; mock mode
  bypasses that handshake unless `sdk=1`.

## Focused validation and acceptance criteria

Add/update tests in the existing form-connections test file:

- Bare-array list decoding, empty lists, malformed bodies, and encoded paths.
- Start sends only org/site and accepts `{ url }` with no attempt ID.
- Popup opens before start resolves and navigates to the returned URL.
- Pending-to-success and pending-to-failed transitions; correct tenant passed
  to every poll; no polls after success; callback is never fetched by the app.
- 404, 409, polling network failures, popup closure, and UI timeout report
  explicit errors and restore usable button state.
- Site connection rendering without `id` or `name`; reconnect refreshes the
  site connection; unsupported controls make no live backend calls.
- Mock tenant isolation, duplicate-start conflict, replacement connection,
  retained failed attempts, and consumed success.

Run `npm run lint` and `npm run test:unit`. Do not run coverage unless requested.
Then exercise a live DA-hosted app with the collector: empty list, consent,
callback, polling success, refreshed connection, and denied consent. Confirm
that terminal polling results are not cached and secrets never reach the UI.
Do not invoke live OAuth or mutate collector storage merely to write this plan.

## Separate backend follow-ups

These are not frontend routes to guess or implement as part of alignment:

- Define disconnect/revocation, spreadsheet validation, and form-destination
  storage contracts before re-enabling those app features.
- Consider idempotent terminal polling or stable attempt IDs if multiple tabs,
  lost success responses, and immediate retry must be supported.
- Define cancellation/failed-attempt cleanup to avoid the current ten-minute
  lockout after denial or an abandoned flow.
- Return explicit 404/405 responses for unmatched routes.
- If multiple named connections are actually required, extend storage and
  public list/start contracts first rather than fabricating client identifiers.
