import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const bin = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const execFileAsync = promisify(execFile);
const ref = ($ref) => ({ $ref });
const schemaRef = (name) => ref(`#/components/schemas/${name}`);
const response = (description, schema) => ({
  description,
  ...(schema !== undefined && { content: { 'application/json': { schema } } }),
});
const spec = (paths, components = {}) => ({
  openapi: '3.1.0', info: { title: 'Fixture API', version: '1' }, paths, components,
});
const fixture = {
  ...spec({
    '/driver/{id}': ref('#/components/pathItems/Driver'),
    '/broken': ref('other.json#/paths/~1broken'),
    '/quiet': { get: { operationId: 'quiet', responses: { 204: response('No Content') } } },
    '/duplicate-a': { post: { operationId: 'same' } },
    '/duplicate-b': { get: { operationId: 'same' } },
  }, {
    pathItems: {
      Driver: {
        summary: 'Path Item summary',
        parameters: [ref('#/components/parameters/Limit'), { in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
        post: {
          operationId: 'lookup',
          summary: 'Поиск ВОДИТЕЛЯ',
          description: 'по номеру',
          tags: ['ДОКУМЕНТЫ'],
          deprecated: false,
          security: [],
          parameters: [ref('#/components/parameters/NewLimit')],
          requestBody: ref('#/components/requestBodies/Body'),
          responses: {
            200: ref('#/components/responses/Found'),
            204: response('No Content'),
            '2XX': response('Range', true),
            default: response('Fallback', false),
            'x-note': { $ref: 'extension.json' },
          },
        },
      },
    },
    parameters: {
      Limit: { in: 'query', name: 'limit', schema: schemaRef('Overridden') },
      NewLimit: ref('#/components/parameters/RealLimit'),
      RealLimit: {
        in: 'query', name: 'limit', style: 'form', explode: false, allowReserved: true,
        description: 'Page size', schema: { type: 'integer', minimum: 1 },
      },
    },
    requestBodies: {
      Body: {
        required: true,
        content: {
          'application/json': {
            schema: schemaRef('Request'),
            example: ref('payload.json'),
            examples: { payload: ref('#/components/examples/Payload') },
          },
          'text/plain': { schema: { type: 'string' } },
        },
      },
    },
    examples: { Payload: { value: ref('example-value.json') } },
    responses: {
      Found: {
        ...response('Found driver', schemaRef('Answer')),
        headers: { 'X-Driver': ref('#/components/headers/DriverHeader') },
      },
    },
    headers: { DriverHeader: { description: 'Driver ID', schema: { type: 'string' } } },
    schemas: {
      Request: { properties: { id: { type: 'string' } } },
      Answer: {
        description: 'Allow only matching answers',
        allOf: [schemaRef('Request')],
      },
      Overridden: false,
      'A/B~%': { const: 1 },
      Cycle: {
        type: 'object',
        required: ['items'],
        properties: {
          items: { type: 'array', items: { enum: [1, ref('enum.json')] }, minItems: 1 },
          example: { $ref: '#/components/schemas/A~1B~0%25', description: 'A real property' },
          alias: ref('#/components/%73chemas/A~1B~0%25'),
          self: schemaRef('Cycle'),
          other: schemaRef('Other'),
        },
        default: ref('default.json'),
        const: ref('const.json'),
        examples: [ref('examples.json')],
        'x-doc': ref('extension.json'),
      },
      Other: { oneOf: [schemaRef('Cycle'), schemaRef('Overridden'), ref('#/components/schemas/Cycle/required/0')] },
      Alias: ref('#/components/schemas/Resource/$defs/local'),
      Resource: {
        $id: 'schemas/resource.json',
        $defs: { local: { $ref: '#/components/schemas/Overridden', $dynamicRef: '#node' } },
      },
      SameResource: { $id: 'driver.json', ...schemaRef('Overridden') },
      Invalid: {
        prefixItems: [
          ref('external.json'), ref('#Named'), schemaRef('Missing'), ref('#%'),
          ref('#/components/schemas/Cycle/properties/items/items/enum/length'),
          ref('#/components/schemas/Cycle/properties/items/items/enum/00'),
          ref('#/components/schemas/Pair/prefixItems/0'),
        ],
      },
      Pair: { prefixItems: [false, true] },
    },
  }),
  security: [{ JWT: [], oauth: ['read', 'write'] }, {}],
};

const runCli = (cwd, args, overrides = {}) => {
  const env = { ...process.env, FORCE_COLOR: '1', ...overrides };
  delete env.NO_COLOR;
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [bin, ...args], {
    cwd, encoding: 'utf8', env,
  });
  assert.ifError(error);
  return { status, stdout, stderr };
};

const cli = (cwd, ...args) => runCli(cwd, args);

const json = (cwd, ...args) => {
  const result = cli(cwd, ...args, '--json');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
};

const failure = (cwd, args, message) => {
  const result = cli(cwd, ...args);
  assert.equal(result.status, 1, JSON.stringify(result));
  assert.equal(result.stdout, '');
  assert.match(result.stderr, message);
};

const project = async (t, snapshots) => {
  const cwd = await mkdtemp(join(tmpdir(), 'apidelta-cli-'));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  const storage = join(cwd, '.api-diff');
  const latest = join(storage, 'latest');
  await mkdir(latest, { recursive: true });
  await writeFile(join(storage, 'config.json'), JSON.stringify({
    apis: Object.keys(snapshots).map((id) => ({ id, name: id, url: 'https://unused.invalid/openapi' })),
  }));
  for (const [id, snapshot] of Object.entries(snapshots)) {
    if (snapshot === undefined) continue;
    await writeFile(join(latest, `${id}.json`), typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot));
  }
  return { cwd, storage, latest };
};

test('show resolves the effective operation and preserves raw contract fragments', async (t) => {
  const { cwd, storage, latest } = await project(t, { driver: fixture });
  const before = await readFile(join(latest, 'driver.json'));
  const result = json(cwd, 'show', 'driver', 'pOsT', '/driver/{id}');
  assert.deepEqual(result, json(cwd, 'show', '--operation-id', 'lookup', 'driver'));
  assert.equal(result.source, '.api-diff/latest/driver.json');
  assert.equal(result.method, 'POST');
  assert.equal(result.summary, 'Поиск ВОДИТЕЛЯ');
  assert.equal(result.description, 'по номеру');
  assert.equal(result.deprecated, false);
  assert.deepEqual(result.security, []);
  assert.deepEqual(result.parameters, [
    ref('#/components/parameters/NewLimit'),
    fixture.components.pathItems.Driver.parameters[1],
  ]);
  assert.deepEqual(result.requestBody, ref('#/components/requestBodies/Body'));
  assert.deepEqual(result.responses[200], ref('#/components/responses/Found'));
  assert.deepEqual(result.responses['x-note'], ref('extension.json'));
  assert.equal(result.definitions['#/components/schemas/Overridden'], undefined);
  assert.deepEqual(result.definitions['#/components/requestBodies/Body'], fixture.components.requestBodies.Body);
  assert.deepEqual(result.definitions['#/components/examples/Payload'], fixture.components.examples.Payload);
  assert.deepEqual(result.definitions['#/components/headers/DriverHeader'], fixture.components.headers.DriverHeader);
  assert.deepEqual(result.warnings, []);

  const text = cli(cwd, 'show', 'driver', 'post', '/driver/{id}');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Request body \(required\)/);
  assert.match(text.stdout, /X-Driver[\s\S]+Driver ID/);
  assert.match(text.stdout, /style="form", explode=false, allowReserved=true/);
  assert.match(text.stdout, /204 No Content/);
  assert.match(text.stdout, /text\/plain/);
  assert.deepEqual(await readFile(join(latest, 'driver.json')), before);
  assert.deepEqual((await readdir(storage)).sort(), ['config.json', 'latest']);
});

test('show filters sections and uses exact paths, IDs and response keys', async (t) => {
  const { cwd } = await project(t, { driver: fixture });
  const request = json(cwd, 'show', '--request', 'driver', 'POST', '/driver/{id}');
  assert.equal(Object.hasOwn(request, 'responses'), false);
  assert.equal(request.definitions['#/components/schemas/Answer'], undefined);
  const responseOnly = json(cwd, 'show', 'driver', '--response', '200', 'POST', '/driver/{id}');
  assert.deepEqual(Object.keys(responseOnly.responses), ['200']);
  assert.equal(Object.hasOwn(responseOnly, 'parameters'), false);
  assert.equal(Object.hasOwn(responseOnly, 'requestBody'), false);
  assert.equal(responseOnly.definitions['#/components/requestBodies/Body'], undefined);
  for (const key of ['2XX', 'default']) {
    const result = json(cwd, 'show', 'driver', 'post', '/driver/{id}', '--response', key);
    assert.deepEqual(Object.keys(result.responses), [key]);
  }
  const quiet = json(cwd, 'show', 'driver', 'get', '/quiet', '--request');
  assert.equal(quiet.requestBody, null);
  assert.deepEqual(quiet.security, fixture.security);
  const text = cli(cwd, 'show', 'driver', 'get', '/quiet', '--request').stdout;
  assert.match(text, /No request body/);
  assert.match(text, /\(JWT and oauth \[read, write\]\) or \(no authentication\)/);

  failure(cwd, ['show', 'driver', 'post', '/Driver/{id}'], /driver.*search/);
  failure(cwd, ['show', 'driver', 'post', '/driver/12'], /driver.*search/);
  failure(cwd, ['show', 'driver', 'get', '/driver/{id}'], /driver.*POST/);
  failure(cwd, ['show', 'driver', 'get', '/broken'], /driver.*Path Item.*other\.json/);
  failure(cwd, ['show', 'driver', '--operation-id', 'Lookup'], /driver.*Lookup/);
  failure(cwd, ['show', 'driver', '--operation-id', 'same'], /driver.*GET \/duplicate-b.*POST \/duplicate-a/);
  failure(cwd, ['show', 'driver', 'post', '/driver/{id}', '--response', '201'], /driver.*201.*200, 204, 2XX, default/);
});

test('schema follows structural links, preserves boolean targets and reports unsupported references', async (t) => {
  const { cwd } = await project(t, { driver: fixture });
  const result = json(cwd, 'schema', 'driver', 'Cycle');
  assert.deepEqual(result.schema, fixture.components.schemas.Cycle);
  assert.deepEqual(Object.keys(result.definitions), [
    '#/components/schemas/A~1B~0%25',
    '#/components/schemas/Other',
    '#/components/schemas/Overridden',
  ]);
  assert.equal(result.definitions['#/components/schemas/Overridden'], false);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /driver.*required\/0.*must be a schema/);
  assert.equal(json(cwd, 'schema', 'driver', 'Overridden').schema, false);
  assert.match(cli(cwd, 'schema', 'driver', 'Overridden').stdout, /\nfalse\s*$/);

  const alias = json(cwd, 'schema', 'driver', 'Alias');
  assert.deepEqual(Object.keys(alias.definitions), ['#/components/schemas/Resource/$defs/local']);
  assert.deepEqual(alias.definitions['#/components/schemas/Resource/$defs/local'], fixture.components.schemas.Resource.$defs.local);
  assert.equal(alias.warnings.length, 2);
  assert.match(alias.warnings.join('\n'), /driver.*\$id/);
  assert.match(alias.warnings.join('\n'), /driver.*\$dynamicRef/);

  const sameResource = json(cwd, 'schema', 'driver', 'SameResource');
  assert.equal(sameResource.definitions['#/components/schemas/Overridden'], false);
  assert.deepEqual(sameResource.warnings, []);

  const invalid = json(cwd, 'schema', 'driver', 'Invalid');
  assert.equal(invalid.definitions['#/components/schemas/Pair/prefixItems/0'], false);
  assert.equal(invalid.warnings.length, 6);
  for (const reference of ['external.json', '#Named', '/Missing', '#%', '/length', '/00']) {
    assert.ok(invalid.warnings.some((warning) => warning.includes(reference)));
  }
  const text = cli(cwd, 'schema', 'driver', 'Invalid');
  assert.equal(text.status, 0);
  assert.match(text.stdout, /"prefixItems"/);
  assert.doesNotMatch(text.stdout, /\[WARN\]/);
  assert.match(text.stderr, /\[WARN\].*driver/);
  failure(cwd, ['schema', 'driver', 'cycle'], /driver.*cycle/);
});

test('show preserves broken reference chains while displaying the available contract', async (t) => {
  const loop = ref('#/components/parameters/Loop');
  const missing = ref('#/components/requestBodies/Missing');
  const { cwd } = await project(t, { driver: spec({
    '/loop': {
      get: { parameters: [loop], requestBody: missing, responses: { 204: response('OK') } },
    },
  }, { parameters: { Loop: loop } }) });
  const result = json(cwd, 'show', 'driver', 'get', '/loop');
  assert.deepEqual(result.parameters, [loop]);
  assert.deepEqual(result.requestBody, missing);
  assert.deepEqual(result.definitions, { [loop.$ref]: loop });
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings.join('\n'), /Loop.*cycle/);
  assert.match(result.warnings.join('\n'), /Missing.*target not found/);
  assert.match(cli(cwd, 'show', 'driver', 'get', '/loop').stdout, /204 OK/);
});

test('search sorts matches and skips unavailable snapshots with one warning per API', async (t) => {
  const { cwd, storage } = await project(t, {
    z: spec({ '/z': { get: { operationId: 'Z', description: 'Поиск' } } }),
    gone: undefined,
    driver: fixture,
    corrupted: 'not JSON',
    a: spec({ '/y': { get: { summary: 'поиск' } }, '/a': { post: { tags: ['ПОИСК'] }, get: { summary: 'поиск' } } }),
  });
  await mkdir(join(storage, 'baseline'));
  await writeFile(join(storage, 'baseline', 'gone.json'), JSON.stringify(fixture));
  const result = json(cwd, 'search', '  пОиСк  ');
  assert.deepEqual(result.matches.map(({ apiId, method, path }) => `${apiId} ${method} ${path}`), [
    'a GET /a', 'a POST /a', 'a GET /y', 'driver POST /driver/{id}', 'z GET /z',
  ]);
  assert.equal(result.warnings.length, 3);
  assert.match(result.warnings.join('\n'), /gone.*\.api-diff\/latest\/gone\.json.*apidelta check gone/);
  assert.match(result.warnings.join('\n'), /corrupted.*corrupted\.json/);
  assert.match(result.warnings.join('\n'), /driver.*other\.json/);
  const byMethod = json(cwd, 'search', '--api=driver', 'POST /DRIVER/{ID}');
  assert.deepEqual(byMethod.matches, [result.matches[3]]);
  for (const query of ['документы', 'по номеру', 'LOOKUP']) {
    assert.deepEqual(json(cwd, 'search', '--api', 'driver', query).matches, byMethod.matches);
  }
  assert.deepEqual(json(cwd, 'search', 'nevermatches').matches, []);
  failure(cwd, ['search', '--api', 'gone', 'lookup', '--json'], /gone.*apidelta check gone/);
  failure(cwd, ['schema', 'corrupted', 'Cycle', '--json'], /corrupted.*could not parse/);
  failure(cwd, ['show', '../driver', 'get', '/quiet'], /Unknown API/);

  const unavailable = await project(t, { gone: undefined, broken: '{}' });
  failure(unavailable.cwd, ['search', 'lookup', '--json'], /Could not read any.*broken.*gone/);
});

test('help and usage errors work without a project, and the original CLI entry points still work', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'apidelta-no-config-'));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  for (const command of ['show', 'search', 'schema']) {
    const help = cli(cwd, command, '--help');
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /\.api-diff\/latest/);
  }
  assert.match(cli(cwd, '--help').stdout, /apidelta show[\s\S]+apidelta search[\s\S]+apidelta schema/);
  for (const args of [
    ['show', 'driver', 'get', '/', '--open'],
    ['show', 'driver', 'get', '/', '--operation-id', 'test'],
    ['show', 'driver', 'get', '/', '--request', '--response=200'],
    ['show', 'driver', 'get', '/', '--response'],
    ['show', 'driver', 'get', '/', '--response='],
    ['search', '  '],
    ['search', 'term', '--api', 'a', '--api=b'],
    ['search', 'term', 'extra'],
    ['schema', 'driver', 'Name', '--json', '--json'],
  ]) {
    failure(cwd, args, new RegExp(`apidelta ${args[0]} --help`));
  }
  assert.match(cli(cwd, '--version').stdout, /^\d+\.\d+\.\d+\s*$/);
  failure(cwd, [], /apidelta init/);
  failure(cwd, ['check'], /apidelta init/);
  failure(cwd, ['report'], /apidelta --help/);
  assert.equal(cli(cwd, 'init').status, 0);
  const ready = await project(t, { driver: fixture });
  await mkdir(join(ready.storage, 'baseline'));
  const baseline = join(ready.storage, 'baseline', 'driver.json');
  await writeFile(baseline, JSON.stringify(spec({})));
  assert.equal(cli(ready.cwd, 'accept', 'driver').status, 0);
  assert.deepEqual(JSON.parse(await readFile(baseline, 'utf8')), fixture);
});

test('init writes a supported locale and subsequent commands use the saved setting', async (t) => {
  for (const [systemLocale, locale, usage] of [
    ['ru_RU.UTF-8', 'ru', /Использование/],
    ['es-MX', 'es', /Uso/],
    ['zh-CN', 'zh', /用法/],
    ['hi-IN', 'hi', /उपयोग/],
    ['ar-EG', 'ar', /الاستخدام/],
    ['C.UTF-8', 'en', /Usage/],
  ]) {
    const cwd = await mkdtemp(join(tmpdir(), 'apidelta-locale-'));
    t.after(() => rm(cwd, { force: true, recursive: true }));
    const configPath = join(cwd, '.api-diff', 'config.json');
    const initial = runCli(cwd, ['init'], { LC_ALL: systemLocale, LANG: 'fr-FR' });
    assert.equal(initial.status, 0, initial.stderr);
    const saved = await readFile(configPath, 'utf8');
    assert.equal(JSON.parse(saved).locale, locale);

    const changedEnvironment = { LC_ALL: 'de-DE' };
    assert.match(runCli(cwd, ['--help'], changedEnvironment).stdout, usage);
    assert.equal(runCli(cwd, ['init'], changedEnvironment).status, 0);
    assert.equal(await readFile(configPath, 'utf8'), saved);
  }
});

test('a configured locale reaches CLI output and the generated HTML report', async (t) => {
  const { cwd, storage } = await project(t, { driver: fixture });
  let type = 'string';
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(spec({
      '/driver': { get: { responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type } } } } } } },
    })));
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await listening;
  const configPath = join(storage, 'config.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  config.locale = 'ar';
  config.apis[0].url = `http://127.0.0.1:${server.address().port}/spec`;
  await writeFile(configPath, JSON.stringify(config));

  assert.match(json(cwd, 'schema', 'driver', 'Invalid').warnings.join('\n'), /مرجع خارجي/);
  const check = () => execFileAsync(process.execPath, [bin, 'check'], { cwd });
  assert.match((await check()).stdout, /تم إنشاء النسخة المرجعية/);
  const baseline = join(storage, 'baseline', 'driver.json');
  const latest = join(storage, 'latest', 'driver.json');
  assert.equal((await stat(baseline)).mtimeMs, (await stat(latest)).mtimeMs);
  const previousDate = new Date('2024-01-02T03:04:05.000Z');
  await utimes(baseline, previousDate, previousDate);
  type = 'number';
  assert.match((await check()).stdout, /تم العثور على تغييرات/);

  const reportDir = join(storage, 'reports', 'driver');
  const html = await readFile(join(reportDir, 'report.html'), 'utf8');
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /الاستجابة 200/);
  const copyButtons = [...html.matchAll(/<button[^>]+class="accept__copy" data-copy-text="([^"]+)" aria-label="نسخ الأمر"[^>]*>\s*<svg/g)];
  assert.deepEqual(copyButtons.map(([, command]) => command), ['npm run api:accept -- driver', 'npx apidelta accept driver']);
  assert.match(html, /data-template="[^"]*\{count\}[^"]*\{total\}/);
  const report = JSON.parse(await readFile(join(reportDir, 'report.json'), 'utf8'));
  assert.equal(report.operations[0].sections[0].title, 'Response 200 · application/json');
  assert.equal(report.beforeSnapshotAt, previousDate.toISOString());
  assert.equal(report.afterSnapshotAt, (await stat(latest)).mtime.toISOString());
  assert.deepEqual([...html.matchAll(/<time datetime="([^"]+)">/g)].map(([, date]) => date), [report.beforeSnapshotAt, report.afterSnapshotAt]);

  const accept = cli(cwd, 'accept', 'driver');
  assert.equal(accept.status, 0, accept.stderr);
  assert.equal((await stat(baseline)).mtime.toISOString(), report.afterSnapshotAt);
});
