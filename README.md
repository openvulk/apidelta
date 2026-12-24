# ApiDelta

Track OpenAPI 3.1 changes across multiple APIs with interactive visual diff reports. Designed for frontend developers who need to keep API contracts in sync.

## Requirements

Node.js 22 or newer and npm. Google Chrome is required only for automatic browser opening. The CLI currently uses Russian console messages and report labels.

## Installation

After publication:

```sh
npm install -D apidelta
npx apidelta init
```

Edit `.api-diff/config.json` in your project:

```json
{
  "download": { "timeout": 30000, "concurrency": 5 },
  "compare": { "ignoreAnnotations": ["operationId"] },
  "apis": [
    { "id": "driver", "name": "Driver API", "url": "https://example.com/driver-api/v3/api-docs" }
  ]
}
```

Use a direct OpenAPI 3.1 JSON URL, not a Swagger UI URL. Replace the example URL before running a check.

```sh
npx apidelta check
npx apidelta check driver
npx apidelta check --open
npx apidelta report driver
npx apidelta accept driver
npx apidelta --help
npx apidelta --version
```

`check` downloads current specifications, creates initial baselines for new APIs, and generates reports when changes are detected. Existing baselines are never automatically advanced. `accept` promotes the latest successfully checked snapshot without downloading it again. Run it only after reviewing and adapting your application. `report` opens an existing report without another download. Chrome is selected explicitly. Without `--open`, report file URLs are printed to the terminal.

## Inspecting contracts

Run these commands from the project's root directory. They read existing OpenAPI 3.1 snapshots in `.api-diff/latest/<api-id>.json` and work offline. If the latest snapshot is missing, run `apidelta check <api-id>` to obtain it.

```text
apidelta show <api-id> <method> <path> [--request | --response <key>] [--json]
apidelta show <api-id> --operation-id <id> [--request | --response <key>] [--json]
apidelta search <query> [--api <api-id>] [--json]
apidelta schema <api-id> <schema-name> [--json]
apidelta <show|search|schema> --help
```

`show` displays the operation's effective parameters, request, responses and security requirements. Pass the exact path template, such as `'/driver/{id}'`, or its case-sensitive `operationId`. Use `--request` for the request and its parameters, or `--response` with a declared key such as `200`, `2XX` or `default`.

`search` matches a case-insensitive substring in the path, method and path, operation ID, summary, description or tags. It searches available snapshots for all configured APIs by default. Use `--api` to select one API. An empty result is successful when at least one snapshot was read.

`schema` displays a case-sensitive name from `components.schemas`. Both `schema` and `show` include definitions referenced by the selected contract. Unresolved references are preserved and reported as warnings. `--json` writes one object with a `warnings` array to stdout. Fatal errors go to stderr and exit with code 1.

```powershell
npm.cmd exec --offline -- apidelta show driver POST /print-service/search --response 200 --json
npm.cmd exec --offline -- apidelta search 'POST /print-service/search' --api driver
npm.cmd exec --offline -- apidelta schema driver UpdateProtocolNumberRequest
```

## Ignoring annotations

`compare.ignoreAnnotations` is optional and defaults to `false` (all changes are reported).
Use `true` to ignore all changes classified as `annotation` by api-smart-diff, or an array of annotation names (for example, `["operationId", "description", "summary"]`). Names are case-sensitive and matched against the last named segment of the diff path. An empty array keeps all changes. Changes with other classifications are never ignored by this option.

Filtering takes place before operation grouping and report generation. An API with only ignored changes is reported as unchanged; the console shows the ignored count. HTML and JSON reports count only retained diff records and include the ignored count. Full before/after schema views may still show ignored metadata alongside relevant changes. Original baseline and latest snapshots remain complete; accepting a snapshot still requires an explicit command. Ignored changes may become visible again when the filter is disabled.

Do not ignore `operationId` if you rely on generated clients or links that use it. Use the boolean `true` only when all annotation changes are irrelevant to your workflow.

## Project scripts

```json
{
  "scripts": {
    "api:init": "apidelta init",
    "api:check": "apidelta check",
    "api:open": "apidelta check --open",
    "api:accept": "apidelta accept",
    "api:report": "apidelta report"
  }
}
```

Run from the consuming project directory. `npm run api:accept -- driver` accepts one API.

## Storage

All data lives in the current working directory, outside node_modules:

```
.api-diff/
  config.json
  .gitignore
  baseline/<id>.json
  latest/<id>.json
  reports/<id>/report.html
  reports/<id>/report.json
```

`init` does not overwrite existing configuration or its local .gitignore. The generated .gitignore excludes latest and reports. Commit configuration and baseline only if your organization's rules allow it. Do not commit credentials or sensitive specifications. A check removes previous reports and invalidates the previous latest snapshot for each checked API. Failed checks do not advance baselines. Do not run multiple CLI processes concurrently in one project. The tool does not discover the project root from nested directories; run it from the intended root.

## Migrating from the PoC

Run `init`, replace `.api-diff/config.json` with your previous `api-diff.config.json`, then copy `specs/baseline/*.json` to `.api-diff/baseline/`. Keep original files until the new CLI has been verified. Regenerate reports with `check`; do not copy old latest snapshots.

## HTTPS

For corporate CAs, configure `NODE_EXTRA_CA_CERTS` before launching Node.js. Do not disable TLS verification. Authentication for specification downloads is not yet implemented.

## Development and packaging

```sh
npm install
npm run type-check
npm run dev -- --help
npm run build
npm test
npm pack
```

The `prepack` hook builds automatically. Test the resulting `apidelta-0.1.0.tgz` in a separate project:

```sh
npm install -D /absolute/path/to/apidelta-0.1.0.tgz
npx apidelta --version
npx apidelta init
```

Inspect `npm pack --dry-run` before publishing. The package ships only the built CLI and standard npm metadata/README files. Choose a license, add its text and package metadata, and confirm the repository URL and npm ownership before publishing. The repository URL assumes the GitHub repository will be renamed to `openvulk/apidelta`.

```sh
npm login
npm publish --access public
```

Publication has not been performed. The source currently uses api-smart-diff 2.0.2 and retains the PoC's OpenAPI 3.1 restriction and schema-rendering limitations (external references, recursive and very deep schemas). The TypeScript-like structure is for inspection and copying, not a complete code generator.
