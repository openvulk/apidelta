import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { t } from '@/i18n';
import { compareSpecs } from '@/comparator/compareSpecs';
import { filterChanges } from '@/comparator/filterChanges';
import { groupChanges } from '@/comparator/groupChanges';
import { downloadSpec, parseSpec } from '@/downloader/downloadSpec';
import { generateHtml } from '@/reporter/generateHtml';
import { generateJson } from '@/reporter/generateJson';
import { isRecord } from '@/types/report';
import { type ApiConfig, type CheckResult, type CompareConfig } from '@/types/config';

import { createStoragePaths, getApiPaths, type StoragePaths } from '@/storage/createStoragePaths';

export const getErrorMessage = (error: unknown): string => {
  const messages: string[] = [];
  const seen = new Set<unknown>();
  let current = error;
  while (current !== undefined && !seen.has(current)) {
    seen.add(current);
    if (current instanceof Error) {
      messages.push(current.message);
      current = current.cause;
    } else {
      messages.push(String(current));
      break;
    }
  }
  return messages.join(': ');
};

const readOptional = async (path: string): Promise<string | undefined> => {
  try {
    return await readFile(path, 'utf8');
  } catch (error: unknown) {
    if (isRecord(error) && error.code === 'ENOENT') return undefined;
    throw error;
  }
};

const writeAtomic = async (path: string, content: string): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
};

const clearOutput = async (paths: ReturnType<typeof getApiPaths>): Promise<void> => {
  // Invalidate old candidates before checking; a failed check must not be accepted.
  await rm(paths.latest, { force: true });
  await Promise.all([rm(paths.html, { force: true }), rm(paths.json, { force: true })]);
};

export const checkApi = async (api: ApiConfig, timeout: number, storage: StoragePaths = createStoragePaths(), compare: CompareConfig = { ignoreAnnotations: false }): Promise<CheckResult> => {
  const paths = getApiPaths(storage, api.id);
  try {
    await clearOutput(paths);
    const previous = await readOptional(paths.baseline);
    const before = previous === undefined ? undefined : parseSpec(previous);
    const after = await downloadSpec(api.url, timeout);
    const snapshot = `${JSON.stringify(after, null, 2)}\n`;
    if (before === undefined) {
      await writeAtomic(paths.latest, snapshot);
      await writeAtomic(paths.baseline, snapshot);
      return { api, status: 'initialized' };
    }
    const { diffs, errors, diagnostics, durationMs } = compareSpecs(before, after);
    if (errors !== undefined && errors !== null && !(Array.isArray(errors) && errors.length === 0)) {
      throw new Error(t('compareFailed', { details: diagnostics }));
    }
    const { changes, ignoredChanges } = filterChanges(diffs, compare.ignoreAnnotations);
    if (changes.length === 0) {
      await writeAtomic(paths.latest, snapshot);
      return { api, status: 'unchanged', ignoredChanges };
    }
    const report = {
      ...groupChanges(before, after, changes, durationMs),
      ignoredChanges,
      apiName: api.name,
    };
    await writeAtomic(paths.json, generateJson(report));
    await writeAtomic(paths.html, generateHtml(report, api.id));
    // Publish the accept candidate only after both reports have been saved.
    await writeAtomic(paths.latest, snapshot);
    return { api, status: 'changed', operations: report.operations.length, changes: report.totalChanges, ignoredChanges, reportUrl: pathToFileURL(paths.html).href };
  } catch (error: unknown) {
    try { await clearOutput(paths); } catch { /* Preserve original error. */ }
    return { api, status: 'error', message: getErrorMessage(error) };
  }
};

export const acceptApi = async (api: ApiConfig, storage: StoragePaths = createStoragePaths()): Promise<void> => {
  const paths = getApiPaths(storage, api.id);
  const latest = await readOptional(paths.latest);
  if (latest === undefined) throw new Error(t('missingLatest', { id: api.id }));
  parseSpec(latest);
  const baseline = await readOptional(paths.baseline);
  if (baseline === undefined) throw new Error(t('missingBaseline', { id: api.id }));
  parseSpec(baseline);
  await writeAtomic(paths.baseline, latest);
};
