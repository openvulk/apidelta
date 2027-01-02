import { english, type t } from '@/i18n';
import { diffLines, expandRefs, formatSchema, stableJson } from '@/reporter/formatSchema';
import { getAt, HTTP_METHODS, isRecord, type Change, type HttpMethod, type JsonObject, type JsonPath, type OperationReport, type Report, type ReportSection } from '@/types/report';

const isMethod = (value: unknown): value is HttpMethod => HTTP_METHODS.some((method) => method === value);

const sectionPath = (path: JsonPath): JsonPath => {
  if (path[3] === 'requestBody') {
    if (path[4] === 'content' && typeof path[5] === 'string' && path[6] === 'schema') return path.slice(0, 7);
    return path.slice(0, 4);
  }
  if (path[3] === 'responses') {
    if (path[5] === 'content' && typeof path[6] === 'string' && path[7] === 'schema') return path.slice(0, 8);
    return path.slice(0, Math.min(5, path.length));
  }
  return path.slice(0, Math.min(4, path.length));
};

export const sectionTitle = (path: JsonPath, translate: typeof t = english): string => {
  if (path[3] === 'requestBody') return `${translate('requestBody')}${path[5] ? ` · ${path[5]}` : ''}`;
  if (path[3] === 'responses') return `${path[4] ? translate('response', { key: path[4] }) : translate('responses')}${path[6] ? ` · ${path[6]}` : ''}`;
  if (path[3] === 'parameters') return translate('parameters');
  return path[3] === undefined ? translate('operation') : String(path[3]);
};

const schemaName = (value: unknown): string | undefined => {
  if (!isRecord(value) || typeof value.$ref !== 'string') return undefined;
  return value.$ref.split('/').pop();
};

const makeSection = (path: JsonPath, changes: Change[], before: JsonObject, after: JsonObject): ReportSection => {
  const oldRaw = getAt(before, path);
  const newRaw = getAt(after, path);
  const oldValue = expandRefs(oldRaw, before);
  const newValue = expandRefs(newRaw, after);
  const isSchema = path[path.length - 1] === 'schema';
  const oldJson = oldValue === undefined ? '' : stableJson(oldValue);
  const newJson = newValue === undefined ? '' : stableJson(newValue);
  return {
    title: sectionTitle(path), path, changes,
    schemaName: schemaName(newRaw) ?? schemaName(oldRaw),
    schemaLines: isSchema ? diffLines(formatSchema(oldValue), formatSchema(newValue)) : [],
    copySchema: isSchema && newValue !== undefined ? formatSchema(newValue, false) : undefined,
    jsonLines: diffLines(oldJson, newJson),
  };
};

export const groupChanges = (before: JsonObject, after: JsonObject, diffs: Change[], durationMs: number, diagnostics = ''): Omit<Report, 'beforeSnapshotAt' | 'afterSnapshotAt'> => {
  const grouped = new Map<string, { method: HttpMethod; path: string; changes: Change[] }>();
  const componentChanges: Change[] = [];
  const otherChanges: Change[] = [];
  const add = (path: string, method: HttpMethod, change: Change): void => {
    const key = JSON.stringify([path, method]);
    const group = grouped.get(key) ?? { path, method, changes: [] };
    group.changes.push(change);
    grouped.set(key, group);
  };
  for (const change of diffs) {
    const [root, path, method] = change.path;
    if (root === 'components') componentChanges.push(change);
    else if (root === 'paths' && typeof path === 'string' && isMethod(method)) add(path, method, change);
    else if (root === 'paths' && typeof path === 'string' && (method === undefined || method === 'parameters')) {
      // A whole path or its shared parameters may affect several operations.
      let found = false;
      for (const candidate of HTTP_METHODS) {
        if (getAt(before, ['paths', path, candidate]) !== undefined || getAt(after, ['paths', path, candidate]) !== undefined) {
          add(path, candidate, change); found = true;
        }
      }
      if (!found) otherChanges.push(change);
    } else otherChanges.push(change);
  }
  const operations: OperationReport[] = [...grouped.values()].map((group) => {
    const { path, method, changes } = group;
    const operationPath = ['paths', path, method];
    const oldOperation = getAt(before, operationPath);
    const newOperation = getAt(after, operationPath);
    const sections = new Map<string, { path: JsonPath; changes: Change[] }>();
    for (const change of changes) {
      const prefix = change.path[2] === 'parameters' ? change.path.slice(0, 3) : change.path.length < 3 ? operationPath : sectionPath(change.path);
      const key = JSON.stringify(prefix);
      const section = sections.get(key) ?? { path: prefix, changes: [] };
      section.changes.push(change); sections.set(key, section);
    }
    const summary = getAt(newOperation ?? oldOperation, ['summary']);
    return {
      path, method, changes,
      summary: typeof summary === 'string' ? summary : '',
      action: oldOperation === undefined ? 'add' : newOperation === undefined ? 'remove' : 'replace',
      sections: [...sections.values()].map((section) => makeSection(section.path, section.changes, before, after)),
    };
  });
  operations.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  return {
    apiName: String(getAt(after, ['info', 'title']) ?? 'API'), openapi: String(after.openapi),
    generatedAt: new Date().toISOString(), durationMs, totalChanges: diffs.length,
    operations, componentChanges, otherChanges, diagnostics,
  };
};
