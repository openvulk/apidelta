#!/usr/bin/env node
import { access } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createStoragePaths, getApiPaths, type StoragePaths } from '@/storage/createStoragePaths';
import { init } from '@/commands/init';
import { inspect } from '@/commands/inspect';
import { inspectionUsage, isInspectCommand } from '@/inspection/arguments';
import { getErrorMessage } from '@/services/checkApi';

// Replaced by esbuild at build time.
declare const __VERSION__: string;
import open, { apps } from 'open';
import { parseConfig, readConfig } from '@/config/loadConfig';
import { resolveLocale, setLocale, t } from '@/i18n';
import { isRecord } from '@/types/report';
import { acceptApi, checkApi } from '@/services/checkApi';
import { type ApiConfig, type CheckResult, type CompareConfig } from '@/types/config';

const singleLine = (text: string): string => text.replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
const colors = {
  orange: '38;2;255;165;0',
  green: '32',
  red: '31',
  blue: '94',
  link: '4;94',
} as const;

const colorize = (text: string, color: keyof typeof colors): string => {
  const enabled =
    process.env.FORCE_COLOR === '0'
      ? false
      : process.env.FORCE_COLOR !== undefined
        ? true
        : Boolean(process.stdout.isTTY) && process.env.NO_COLOR === undefined;

  return enabled ? `\x1b[${colors[color]}m${text}\x1b[0m` : text;
};

const printResult = (result: CheckResult): void => {
  const name = singleLine(result.api.name);

  const ignored = 'ignoredChanges' in result && result.ignoredChanges > 0
    ? ` (${t('ignoredCount', { count: result.ignoredChanges })})`
    : '';

  switch (result.status) {
    case 'initialized':
      console.log(colorize(`[NEW] ${name} — ${t('baselineCreated')}`, 'blue'));
      break;
    case 'unchanged':
      console.log(colorize(`[OK] ${name} — ${t('noChanges')}${ignored}`, 'green'));
      break;
    case 'changed':
      console.log(
        colorize(
          `[DIFF] ${name} — ${t('changesFound', { operations: result.operations, changes: result.changes })}${ignored}`,
          'orange',
        ),
      );
      console.log(`       ${colorize(result.reportUrl, 'link')}`);
      break;
    case 'error':
      console.log(
        colorize(`[ERROR] ${name} — ${singleLine(result.message).slice(0, 250)}`, 'red'),
      );
      break;
  }
};

const openReports = async (results: CheckResult[]): Promise<void> => {
  for (const result of results) {
    if (result.status !== 'changed') continue;

    try {
      await open(result.reportUrl, {
        app: { name: apps.chrome },
        wait: false,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? singleLine(error.message) : String(error);
      console.warn(colorize(`[ERROR] ${t('openFailed', { name: singleLine(result.api.name) })} — ${message}`, 'red'));
      process.exitCode = 1;
    }
  }
};

const checkAll = async (apis: ApiConfig[], timeout: number, concurrency: number, storage: StoragePaths, compare: CompareConfig): Promise<CheckResult[]> => {
  const results: CheckResult[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < apis.length) {
      const index = next++;
      const api = apis[index];
      if (!api) continue;
      results[index] = await checkApi(api, timeout, storage, compare);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, apis.length) }, worker));
  return results;
};

const main = async (): Promise<void> => {
  const args = process.argv.slice(2);
  if (args.length === 1 && ['--version', '-v'].includes(args[0] ?? '')) {
    console.log(typeof __VERSION__ === 'string' ? __VERSION__ : 'development');
    return;
  }
  const storage = createStoragePaths();
  // Read once for locale selection, and require valid settings only for commands that use them.
  const loadConfig = await readConfig(storage.config).then(
    (raw) => {
      setLocale(resolveLocale(isRecord(raw) ? raw.locale : undefined));
      return () => parseConfig(raw);
    },
    (error: unknown) => () => { throw error; },
  );
  if (args.length === 1 && ['--help', '-h', 'help'].includes(args[0] ?? '')) {
    console.log(`ApiDelta — ${t('appTitle')}

${t('usage')}:
  apidelta init
  apidelta check [api-id] [--open]
  apidelta accept <api-id>
  apidelta report <api-id>
${Object.values(inspectionUsage).flat().map((line) => `  ${line}`).join('\n')}
  apidelta <show|search|schema> --help
  apidelta --version
  apidelta --help

${t('storage')}
${t('contractSource')}`);
    return;
  }
  const [name, ...parameters] = args;
  if (isInspectCommand(name)) {
    try {
      await inspect(name, parameters, storage, loadConfig);
    } catch (error: unknown) {
      console.error(singleLine(getErrorMessage(error)));
      process.exitCode = 1;
    }
    return;
  }
  const shouldOpen = args.includes('--open');
  const [command = 'check', id, ...extra] = args.filter((arg) => arg !== '--open');
  if (extra.length || !['init', 'check', 'accept', 'report'].includes(command) ||
      (id?.startsWith('-')) ||
      (command === 'init' && id !== undefined) ||
      (['accept', 'report'].includes(command) && !id) ||
      (command !== 'check' && shouldOpen)) {
    throw new Error(`${t('usage')}: apidelta --help`);
  }
  if (command === 'init') {
    await init(storage);
    return;
  }
  const config = loadConfig();
  const apis = id ? config.apis.filter((api) => api.id === id) : config.apis;
  if (!apis.length) throw new Error(t('unknownApi', { id: id ?? '' }));
  if (command === 'report') {
    const api = apis[0];
    if (!api) throw new Error(t('apiNotFound'));
    const html = getApiPaths(storage, api.id).html;
    await access(html);
    await open(pathToFileURL(html).href, { app: { name: apps.chrome }, wait: false });
    return;
  }
  if (command === 'accept') {
    const api = apis[0];
    if (!api) throw new Error(t('apiNotFound'));
    await acceptApi(api, storage);
    console.log(colorize(`[OK] ${singleLine(api.name)} — ${t('baselineUpdated')}`, 'green'));
    return;
  }
  console.log(`ApiDelta — ${t('checking', { count: apis.length })}`);
  const results = await checkAll(apis, config.download.timeout, config.download.concurrency, storage, config.compare);
  results.forEach(printResult);
  const count = (status: CheckResult['status']): number => results.filter((result) => result.status === status).length;
  console.log([
    `${t('total')}: ${results.length}`,
    colorize(`${t('changed')}: ${count('changed')}`, 'orange'),
    colorize(`${t('unchanged')}: ${count('unchanged')}`, 'green'),
    colorize(`${t('errors')}: ${count('error')}`, 'red'),
    colorize(`${t('newApis')}: ${count('initialized')}`, 'blue'),
  ].join(' | '));
  if (count('error')) process.exitCode = 1;
  if (shouldOpen) await openReports(results);
};

main().catch((error: unknown) => {
  console.error(colorize(singleLine(getErrorMessage(error)), 'red'));
  process.exitCode = 1;
});
