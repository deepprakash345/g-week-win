# Your Project's Title...
Your project's description...

## Environments
- Preview: https://main--aem-boilerplate-forms--adobe-rnd.aem.page/
- Live: https://main--aem-boilerplate-forms--adobe-rnd.aem.live/

## Documentation
Before using the aem-boilerplate, we recommand you to go through the documentation on [www.aem.live](https://www.aem.live/docs/) and [experienceleague.adobe.com](https://experienceleague.adobe.com/en/docs/experience-manager-cloud-service/content/edge-delivery/wysiwyg-authoring/authoring), more specifically:

- [Getting Started Guide](https://experienceleague.adobe.com/en/docs/experience-manager-cloud-service/content/edge-delivery/wysiwyg-authoring/edge-dev-getting-started)
- [Creating Blocks](https://experienceleague.adobe.com/en/docs/experience-manager-cloud-service/content/edge-delivery/wysiwyg-authoring/create-block)
- [Content Modelling](https://experienceleague.adobe.com/en/docs/experience-manager-cloud-service/content/edge-delivery/wysiwyg-authoring/content-modeling)
- [Working with Tabular Data / Spreadsheets](https://experienceleague.adobe.com/en/docs/experience-manager-cloud-service/content/edge-delivery/wysiwyg-authoring/tabular-data)

Furthremore, we encourage you to watch the recordings of any of our previous presentations or sessions:
- [Getting started with AEM Forms Authoring and Edge Delivery Services](https://experienceleague.adobe.com/en/docs/events/experience-manager-gems-recordings/gems2024/edge-delivery-for-aem-forms)

## Prerequisites

- nodejs 18.3.x or newer
- AEM Cloud Service release 2024.8 or newer (>= `17465`)

## Installation

```sh
npm i
```

## Linting

```sh
npm run lint
```

## Local development

1. Create a new repository based on the `aem-boilerplate` template and add a mountpoint in the `fstab.yaml`
1. Add the [AEM Code Sync GitHub App](https://github.com/apps/aem-code-sync) to the repository
1. Install the [AEM CLI](https://github.com/adobe/helix-cli): `npm install -g @adobe/aem-cli`
1. Start AEM Proxy: `aem up` (opens your browser at `http://localhost:3000`)
1. Open the `{repo}` directory in your favorite IDE and start coding :)

## Form connections: AEP hackathon

The DA app at `tools/form-connections.html#/ORG/SITE` displays independent Google
Sheets, Google Drive, and Adobe Experience Platform cards. Use `?mock=1#/ORG/SITE` for an
in-memory demonstration without a backend; mock state lasts only for this page.

For AEP, expand **Collector access**, enter the collector's dedicated management
token and select **Unlock collector**. This token is not the AEP client secret
and is retained only in memory. Configure the collector's site allowlist,
management token, DynamoDB table, and CORS as described in the collector README.
The existing DA SDK token is not assumed to be compatible with that demo token.

Select **Connect AEP** and enter the AEP organization ID, OAuth Server-to-Server
client ID/secret and sandbox API name. The collector supplies OAuth scopes
automatically. Token exchange and
resource-access checks happen on the collector; no OAuth popup is opened.
Then use **Configure a form** to choose an existing profile schema, dataset,
authenticated XDM HTTP API dataflow, and scalar field mapping.

Use the action path submitted to the collector, not the page URL. Save the
destination before explicitly sending a synthetic test. AEP acceptance is not
immediate dataset/profile visibility. Replacing a connection requires saving
its form destinations against the new revision. Arrays, repeat panels, files,
prefill, and AEP resource provisioning are outside this demo.

Direct destination mode:
`?mode=destination&connector=aep&path=/forms/contact#/ORG/SITE`.
Live Google destinations remain unsupported. `?api=` overrides are restricted
to localhost by the existing app configuration.

Focused checks:
`npx mocha --no-config --no-package --require test/unit/setup-env.js 'test/unit/form-connections/*.test.js'`,
`npm run lint`, and `npx stylelint tools/form-connections/form-connections.css`.
See [aep-plan.md](aep-plan.md) for the architecture and
[aep-issues.md](aep-issues.md) for implementation verification and deployment gaps.

## Form connections: Google Drive

Use **Connect Google Drive** to open Google consent, then wait for the card to
refresh. Reconnecting replaces this site's Drive connection only; the Sheets
card remains independent. The collector requests `drive.file` scope and offline
access. Credentials, callback handling, and service-token renewal remain on the
collector; the app never requests its `/token` endpoint.

The app uses `GET /connections/google-drive/{org}/{site}`,
`POST /connections/google-drive/start` with `{org,site}`, and
`GET /connections/google-drive/currentAttempt/{org}/{site}`. Polling success is
consumed once. Attempts can remain active for ten minutes, including after
failure; the app's five-minute timeout does not cancel the collector attempt.
Configure the collector's `GOOGLE_DRIVE_SERVICE_CLIENT_ID`,
`GOOGLE_DRIVE_SERVICE_CLIENT_SECRET`, `GOOGLE_DRIVE_SERVICE_REDIRECT_URI`,
and OAuth tables before live use. The redirect URI must end with
`/connections/google-drive/callback`.

`?mock=1#/ORG/SITE` also includes the Drive card with isolated, in-memory
connection state. Drive destinations, folder selection, and uploads are not
implemented by these connection-management endpoints.

## Custom Form Components

Create custom form components using the interactive scaffolder:

```sh
npm run create:custom-component
```

This will guide you through creating a new custom component with:
- Interactive prompts for component name and base type
- Automatic file generation (JS, CSS, JSON)
- Automatic integration in form block with mappings


## Updating Runtime Core

The AEM Forms runtime core libraries (`@aemforms/af-core` and `@aemforms/af-formatters`) power the form rendering and validation logic. These libraries are bundled into the project using Rollup to optimize performance and ensure compatibility.

### Update Process

1. **Find the Latest Version**
   - Navigate to the [af2-web-runtime repository](https://git.corp.adobe.com/livecycle/af2-web-runtime)
   - Check the commit history or releases for the latest versions of:
     - `@aemforms/af-core`
     - `@aemforms/af-formatters`
   - Note: Both packages should typically be updated to the same version number

2. **Update Package Dependencies**
   - Manually edit `package.json` in the `devDependencies` section
   - Update both packages to the same version:
     ```json
     "@aemforms/af-core": "x.xx.xxx",
     "@aemforms/af-formatters": "x.xx.xxx"
     ```

3. **Install Dependencies**
   ```sh
   npm install
   ```
   This will download the new versions from the npm registry.

4. **Bundle the Runtime**
   ```sh
   npm run update
   ```
   
   This command runs Rollup to bundle the updated libraries into `blocks/form/rules/model/`.

5. **Verify the Update**
   - Check that files in `blocks/form/rules/model/` have been updated