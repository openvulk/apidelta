import { mkdir, open, rename, rm, utimes, writeFile } from 'node:fs/promises';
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
import { isRecord, type JsonObject } from '@/types/report';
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

const readSnapshot = async (path: string): Promise<{ content: string; spec: JsonObject; capturedAt: Date } | undefined> => {
  let file;
  try {
    file = await open(path, 'r');
  } catch (error: unknown) {
    if (isRecord(error) && error.code === 'ENOENT') return undefined;
    throw error;
  }
  try {
    const content = await file.readFile('utf8');
    const spec = parseSpec(content);
    const { mtime: capturedAt } = await file.stat();
    return { content, spec, capturedAt };
  } finally {
    await file.close();
  }
};

const writeAtomic = async (path: string, content: string, capturedAt?: Date): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' });
    if (capturedAt) await utimes(temporary, new Date(), capturedAt);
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
    const previous = await readSnapshot(paths.baseline);
    const after = await downloadSpec(api.url, timeout);
    const capturedAt = new Date();
    capturedAt.setUTCMilliseconds(0);
    const snapshot = `${JSON.stringify(after, null, 2)}\n`;
    if (previous === undefined) {
      await writeAtomic(paths.latest, snapshot, capturedAt);
      await writeAtomic(paths.baseline, snapshot, capturedAt);
      return { api, status: 'initialized' };
    }
    const before = previous.spec;
    const { diffs, errors, diagnostics, durationMs } = compareSpecs(before, after);
    if (errors !== undefined && errors !== null && !(Array.isArray(errors) && errors.length === 0)) {
      throw new Error(t('compareFailed', { details: diagnostics }));
    }
    const { changes, ignoredChanges } = filterChanges(diffs, compare.ignoreAnnotations);
    if (changes.length === 0) {
      await writeAtomic(paths.latest, snapshot, capturedAt);
      return { api, status: 'unchanged', ignoredChanges };
    }
    const report = {
      ...groupChanges(before, after, changes, durationMs),
      beforeSnapshotAt: previous.capturedAt.toISOString(),
      afterSnapshotAt: capturedAt.toISOString(),
      ignoredChanges,
      apiName: api.name,
    };
    await writeAtomic(paths.json, generateJson(report));
    await writeAtomic(paths.html, generateHtml(report, api.id));
    // Publish the accept candidate only after both reports have been saved.
    await writeAtomic(paths.latest, snapshot, capturedAt);
    return { api, status: 'changed', operations: report.operations.length, changes: report.totalChanges, ignoredChanges, reportUrl: pathToFileURL(paths.html).href };
  } catch (error: unknown) {
    try { await clearOutput(paths); } catch { /* Preserve original error. */ }
    return { api, status: 'error', message: getErrorMessage(error) };
  }
};

export const acceptApi = async (api: ApiConfig, storage: StoragePaths = createStoragePaths()): Promise<void> => {
  const paths = getApiPaths(storage, api.id);
  const latest = await readSnapshot(paths.latest);
  if (latest === undefined) throw new Error(t('missingLatest', { id: api.id }));
  const baseline = await readSnapshot(paths.baseline);
  if (baseline === undefined) throw new Error(t('missingBaseline', { id: api.id }));
  await writeAtomic(paths.baseline, latest.content, latest.capturedAt);
};
