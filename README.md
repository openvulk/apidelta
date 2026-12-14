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
