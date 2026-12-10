# AEP implementation issues and verification

## Status

Implementation is present in both repositories. The app includes the AEP card,
credential connection/replacement, resource discovery, destination mapping,
and explicitly confirmed synthetic writes. The collector includes
`src/utils/aepOauthProvider.js`, management routes, credential/token storage,
destination persistence, and runtime ingestion after CAPTCHA validation.

Automated verification passed 43 app tests and 77 collector tests. Repository
lint still has unrelated existing findings, detailed below. No deployment or
live AEP tenant verification was performed.

## Verification scope

One acceptance cycle covers focused connector tests in both repositories,
repository lint, and the app stylesheet omitted by the default CSS lint globs.
Formatting corrections receive only an affected-file check; test suites are
not repeatedly run. Coverage, deployments, post-deploy tests, and live AEP
ingestion are not part of this cycle.

### App: `g-week-win`

| Command | Result |
| --- | --- |
| `npx mocha --no-config --no-package --require test/unit/setup-env.js 'test/unit/form-connections/*.test.js'` | PASS: 43 tests, including 12 new AEP tests and 31 existing connector regressions. |
| `npm run lint` | Initial FAIL: one introduced `max-len` error in the destination renderer, plus 15 warnings in untouched files. CSS was skipped by the script's `&&`. |
| `npx stylelint tools/form-connections/form-connections.css` | PASS. |
| `npm run lint:css` | PASS; completes the repository CSS stage skipped by the aggregate command. |
| `npx eslint tools/form-connections/connectors/aep/destination.js` | PASS after wrapping the introduced long conditional; no functional code change. |

The new tests exercise API validation/encoding, management-token handling,
inline credential submission and secret clearing, independent card errors,
mock tenant isolation/replacement, destination load/save/mapping, stale
revisions, explicit synthetic-write confirmation, and pagination failure.

### Backend: `aem-forms-collector`

Commands run from the collector repository:

```sh
npx mocha --no-config --no-package --require test/setup-env.js --loader=esmock test/utils/aepOauthProvider.test.js test/utils/aep-forms-pipe.test.js test/utils/aep-index.test.js test/utils/forms-pipe.test.js test/utils/googleOauthProvider.test.js
```

**PASS: 77 tests**, including 28 new AEP provider/routing/pipeline tests and
49 existing submission/Google OAuth regressions. Two existing submission
tests remain pending: custom headers and rejection of unauthorized requests.
The new AEP authorization and CAPTCHA-ordering tests passed.

The tests cover management authorization/site isolation, safe connection
responses, replacement failures, token renewal/revision races, schema/identity
resolution, bounded discovery, dataset/flow/inlet relationships, atomic
destination saves, runtime isolation, scalar conversion, explicit DCS
validation success, and no retry or legacy fallback on ingestion errors.

| Command | Result |
| --- | --- |
| `npm run lint` | FAIL: 46 errors and 2 warnings initially. Two introduced `max-len` errors were subsequently corrected; the other 44 errors and 2 warnings are in unchanged `src/utils/SMCachePlugin.js`. |
| `npx eslint src/index.js src/utils/forms-pipe.js src/utils/aepOauthProvider.js test/utils/aepOauthProvider.test.js test/utils/aep-forms-pipe.test.js test/utils/aep-index.test.js` | PASS after the two lint-only corrections. |
| `git diff --check` in each repository | PASS. |

The existing backend lint findings include a missing license header,
formatting, an extraneous dependency declaration, console usage, and an unused
instance context. They are outside the AEP changes and were not modified.
The npm `min-release-age` configuration warning and Node's experimental loader
warning do not fail the test commands.

## Issues resolved during implementation

- Corrected profile-enabled dataset detection to the Catalog tag
  `unifiedProfile: ["enabled:true"]`.
- Corrected nested required-field discovery: a required child of an optional
  object is not globally mandatory. Identity mappings remain mandatory;
  conditional object constraints are validated by AEP.
- Fixed introduced overlong JavaScript lines without changing behavior.

## Implementation choices relative to the plan

- Management uses a dedicated shared demo administrator bearer and explicit
  server-side site allowlist, not an assumed DA-token authorization contract.
  The browser keeps this bearer only in memory.
- Discovery collects bounded pages on the backend (at most ten pages per
  discovery operation) and returns `nextCursor: null`; oversized lists fail
  explicitly rather than returning a silently incomplete selector.
- No migration or infrastructure automation was added. The setup and API
  contracts are documented in the collector's `README.md` and `docs/API.md`.

## Deployment and live-verification blockers

1. **Collector infrastructure/configuration is not provisioned by this task.**
   Configure the dedicated DynamoDB table, IAM access, allowed demo sites,
   management token, and exact app CORS origin before using the live card.
   Never commit the management token or AEP credentials.
2. **Gateway routing must permit the dedicated management bearer.** The
   existing collector declares a Forms gateway authorizer. Its compatibility
   with DA SDK tokens is not established. The new demo routes use their own
   fail-closed management-token and site-allowlist checks; configure those
   gateway routes so a different authorizer does not reject the request before
   the provider can validate it. Do not remove protection from unrelated routes.
3. **Live AEP resources and permissions need verification.** Prepare an OAuth
   Server-to-Server credential, sandbox access, profile schema/identity,
   dataset, and authenticated XDM HTTP API dataflow. No real credentials were
   obtained and no resources or records were created in an AEP tenant.
4. **Payload acceptance and processing remain unverified against a live inlet.**
   Tests use mocked HTTP/DynamoDB and in-memory UI fixtures. Explicitly send a
   synthetic record, retain its AEP transaction ID, and check the intended
   sandbox/dataset/profile after normal processing. A green Connect card is
   not proof of ingestion.
5. **The real form must use the modified collector and matching action path.**
   Bind the path the form actually submits, not its containing page URL.
   Default runtime hosts are the approved site's main-branch EDS preview and
   live hosts; custom domains require server-side allowlisting.

## Intentional hackathon limitations

- One AEP connection per site and one destination per form. Replacing a
  connection requires revalidating and saving its destinations.
- Production Adobe endpoints only; existing authenticated XDM/profile
  resources only. No raw-data flow adaptation, resource provisioning,
  prefill, Event/Web SDK/datastream integration, or OAuth consent popup.
- Scalar field mapping only. Arrays, repeat panels, and file ingestion are
  unsupported and must not be silently converted.
- Synchronous ingestion and development validation; no automatic ingestion
  retries or exactly-once delivery. A timeout can leave acceptance unknown.
- The dedicated collector management token is a hackathon administration
  mechanism, not per-user DA authorization. It is held only in memory and
  must be re-entered after reload.

## Existing state preserved

The app's pre-existing deletion of `backend-alignment.md` is preserved.
The backend already contained staged/unstaged changes and untracked Google
OAuth files; those are not treated as this task's changes or overwritten.
Neither repository is committed, pushed, or deployed by this task.

Verification logs are in this Copilot session's
`files/aep-verification/` directory. Backend delegation used the inherited
host model; an exact worker model ID was not exposed.

## Pre-commit checks

The subsequent commit request required these additional app checks:

| Command | Result |
| --- | --- |
| `npm run lint` | PASS: JavaScript and CSS; 15 existing warnings, no errors. |
| `npm run test:unit` | PASS: 306 tests; 1 pending. |
| `wc -l CLAUDE.md` | PASS: 172 lines, below the 200-line limit. |

Coverage was not run. The research plan `aep-plan.md` is excluded from this
commit at the user's request because it contains internal source references.
