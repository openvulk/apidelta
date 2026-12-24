import { getAt, HTTP_METHODS, isRecord, type HttpMethod, type JsonObject } from '@/types/report';
import { type InspectCommand } from './arguments';
import { documentPointer, References, type ContractNode } from './references';

type ShowCommand = Extract<InspectCommand, { kind: 'show' }>;

export interface Snapshot {
  apiId: string;
  source: string;
  uri: string;
  document: JsonObject;
}

interface Route {
  method: HttpMethod;
  path: string;
  operation: JsonObject;
}

interface LocatedOperation extends Route {
  item: JsonObject;
  references: References;
}

export interface SearchMatch {
  apiId: string;
  method: string;
  path: string;
  operationId?: string;
  summary?: string;
}

export interface SearchResult {
  matches: SearchMatch[];
  warnings: string[];
}

interface ContractResult {
  apiId: string;
  source: string;
  definitions: Record<string, unknown>;
  warnings: string[];
}

export interface ShowResult extends ContractResult, SearchMatch {
  description?: string;
  deprecated?: boolean;
  security?: unknown;
  parameters?: unknown[];
  requestBody?: unknown;
  responses?: JsonObject;
}

export interface SchemaResult extends ContractResult {
  name: string;
  schema: JsonObject | boolean;
}

const createReferences = ({ apiId, document, uri }: Snapshot): References =>
  new References(apiId, document, uri);

function* pathItems(snapshot: Snapshot) {
  const paths = snapshot.document.paths;
  if (!isRecord(paths)) return;
  for (const [path, raw] of Object.entries(paths)) {
    if (!path.startsWith('/') || !isRecord(raw)) continue;
    const references = createReferences(snapshot);
    const { value: item } = references.object(raw, 'pathItem');
    yield { path, item, references };
  }
}

function* operations(path: string, item: JsonObject): Generator<Route> {
  for (const method of HTTP_METHODS) {
    const operation = item[method];
    if (isRecord(operation)) yield { method, path, operation };
  }
}

const findOperation = (snapshot: Snapshot, select: ShowCommand['select']): LocatedOperation => {
  const { apiId, document } = snapshot;
  if (select.kind === 'route') {
    const raw = getAt(document, ['paths', select.path]);
    if (!isRecord(raw) || !select.path.startsWith('/')) {
      throw new Error(`API ${apiId}: путь ${select.path} не найден. Используйте apidelta search с флагом --api ${apiId}.`);
    }
    const references = createReferences(snapshot);
    const { value: item, incomplete } = references.object(raw, 'pathItem');
    const available = [...operations(select.path, item)];
    const route = available.find(({ method }) => method === select.method);
    if (route) return { ...route, item, references };
    const label = `API ${apiId}: операция ${select.method.toUpperCase()} ${select.path} не найдена.`;
    const methods = available.map(({ method }) => method.toUpperCase()).join(', ');
    const hint = methods ? ` Доступные методы: ${methods}.` : ` Используйте apidelta search с флагом --api ${apiId}.`;
    const details = incomplete ? ` Не удалось разрешить Path Item. ${[...references.warnings].join('; ')}.` : '';
    throw new Error(label + details + hint);
  }

  const matches: LocatedOperation[] = [];
  for (const { path, item, references } of pathItems(snapshot)) {
    for (const route of operations(path, item)) {
      if (route.operation.operationId === select.id) matches.push({ ...route, item, references });
    }
  }
  const label = `API ${apiId}: operationId ${JSON.stringify(select.id)}`;
  const [match, ...others] = matches;
  if (!match) throw new Error(`${label} не найден. Используйте apidelta search с флагом --api ${apiId}.`);
  if (others.length) {
    const routes = matches.map(({ method, path }) => `${method.toUpperCase()} ${path}`).sort().join(', ');
    throw new Error(`${label} неоднозначен: ${routes}. Выберите операцию по методу и пути.`);
  }
  return match;
};

const matchInfo = (apiId: string, { operation, method, path }: Route): SearchMatch => ({
  apiId, method: method.toUpperCase(), path,
  ...(typeof operation.operationId === 'string' && { operationId: operation.operationId }),
  ...(typeof operation.summary === 'string' && { summary: operation.summary }),
});

export const compareText = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

export const searchSnapshot = (snapshot: Snapshot, query: string): SearchResult => {
  const matches: SearchMatch[] = [];
  const warnings = new Set<string>();
  const needle = query.toLowerCase();
  for (const { path, item, references } of pathItems(snapshot)) {
    for (const route of operations(path, item)) {
      const { operation, method } = route;
      const tags: unknown[] = Array.isArray(operation.tags) ? operation.tags : [];
      if ([path, `${method} ${path}`, operation.operationId, operation.summary, operation.description, ...tags].some(
        (value) => typeof value === 'string' && value.toLowerCase().includes(needle),
      )) {
        matches.push(matchInfo(snapshot.apiId, route));
      }
    }
    for (const warning of references.warnings) warnings.add(warning);
  }
  return { matches, warnings: [...warnings] };
};

const effectiveParameters = (item: JsonObject, operation: JsonObject, references: References): unknown[] => {
  const parameters = new Map<string | symbol, unknown>();
  const pathParameters: unknown[] = Array.isArray(item.parameters) ? item.parameters : [];
  const operationParameters: unknown[] = Array.isArray(operation.parameters) ? operation.parameters : [];
  for (const raw of [...pathParameters, ...operationParameters]) {
    if (!isRecord(raw)) continue;
    const { value, incomplete } = references.object(raw, 'parameter');
    const key = !incomplete && typeof value.in === 'string' && typeof value.name === 'string'
      ? JSON.stringify([value.in, value.name])
      : Symbol();
    parameters.set(key, raw);
  }
  return [...parameters.values()];
};

export const showOperation = (snapshot: Snapshot, { select, section }: ShowCommand) => {
  const located = findOperation(snapshot, select);
  const { item, operation, references } = located;
  const security = Object.hasOwn(operation, 'security') ? operation.security : snapshot.document.security;
  const result: ShowResult = {
    ...matchInfo(snapshot.apiId, located),
    source: snapshot.source,
    ...(typeof operation.description === 'string' && { description: operation.description }),
    ...(typeof operation.deprecated === 'boolean' && { deprecated: operation.deprecated }),
    ...(security !== undefined && { security }),
    definitions: {},
    warnings: [],
  };
  const roots: ContractNode[] = [];
  if (section.kind !== 'response') {
    result.parameters = effectiveParameters(item, operation, references);
    result.requestBody = operation.requestBody ?? null;
    for (const value of result.parameters) roots.push({ kind: 'parameter', value });
    roots.push({ kind: 'requestBody', value: result.requestBody });
  }
  if (section.kind !== 'request') {
    const declared = isRecord(operation.responses) ? operation.responses : {};
    const responses = Object.fromEntries(Object.entries(declared).filter(([key]) => !key.startsWith('x-')));
    if (section.kind === 'response') {
      if (!Object.hasOwn(responses, section.key)) {
        const keys = Object.keys(responses).join(', ') || 'нет';
        throw new Error(`API ${snapshot.apiId}: у операции ${result.method} ${result.path} нет ответа ${JSON.stringify(section.key)}. Доступные ключи: ${keys}.`);
      }
      result.responses = { [section.key]: responses[section.key] };
    } else {
      result.responses = declared;
    }
    for (const [key, value] of Object.entries(result.responses)) {
      if (!key.startsWith('x-')) roots.push({ kind: 'response', value });
    }
  }
  result.definitions = references.collect(roots);
  result.warnings = [...references.warnings].sort();
  return { result, references };
};

export const showSchema = (snapshot: Snapshot, name: string): SchemaResult => {
  const keys = ['components', 'schemas', name];
  const schema = getAt(snapshot.document, keys);
  if (!isRecord(schema) && typeof schema !== 'boolean') {
    throw new Error(`API ${snapshot.apiId}: схема ${JSON.stringify(name)} не найдена в components.schemas.`);
  }
  const references = createReferences(snapshot);
  const definitions = references.collect([{ kind: 'schema', value: schema }], documentPointer(keys));
  return {
    apiId: snapshot.apiId, source: snapshot.source, name, schema, definitions,
    warnings: [...references.warnings].sort(),
  };
};
