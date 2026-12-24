import { getAt, HTTP_METHODS, isRecord, type JsonObject } from '@/types/report';

type Kind =
  | 'document' | 'components' | 'pathItem' | 'operation' | 'callback'
  | 'parameter' | 'requestBody' | 'response' | 'header' | 'mediaType' | 'encoding'
  | 'example' | 'link' | 'securityScheme' | 'schema';

export interface ContractNode {
  kind: Kind;
  value: unknown;
}

interface Child extends ContractNode {
  keys: string[];
}

type Fields = Readonly<Record<string, Kind>>;

const fields: Partial<Record<Kind, Fields>> = {
  document: { components: 'components' },
  operation: { requestBody: 'requestBody' },
  parameter: { schema: 'schema' },
  header: { schema: 'schema' },
  mediaType: { schema: 'schema' },
  schema: {
    items: 'schema', additionalProperties: 'schema', additionalItems: 'schema',
    unevaluatedItems: 'schema', unevaluatedProperties: 'schema', propertyNames: 'schema',
    contains: 'schema', not: 'schema', if: 'schema', then: 'schema', else: 'schema',
    contentSchema: 'schema',
  },
};

const maps: Partial<Record<Kind, Fields>> = {
  document: { paths: 'pathItem', webhooks: 'pathItem' },
  components: {
    schemas: 'schema', parameters: 'parameter', requestBodies: 'requestBody', responses: 'response',
    headers: 'header', examples: 'example', links: 'link', callbacks: 'callback',
    securitySchemes: 'securityScheme', pathItems: 'pathItem',
  },
  operation: { responses: 'response', callbacks: 'callback' },
  parameter: { content: 'mediaType', examples: 'example' },
  requestBody: { content: 'mediaType' },
  response: { content: 'mediaType', headers: 'header', links: 'link' },
  header: { content: 'mediaType', examples: 'example' },
  mediaType: { encoding: 'encoding', examples: 'example' },
  encoding: { headers: 'header' },
  schema: {
    properties: 'schema', patternProperties: 'schema', dependentSchemas: 'schema',
    $defs: 'schema', definitions: 'schema', dependencies: 'schema',
  },
};

const arrays: Partial<Record<Kind, Fields>> = {
  operation: { parameters: 'parameter' },
  pathItem: { parameters: 'parameter' },
  schema: { allOf: 'schema', oneOf: 'schema', anyOf: 'schema', prefixItems: 'schema', items: 'schema' },
};

function* children(node: ContractNode): Generator<Child> {
  const { kind, value } = node;
  if (!isRecord(value)) return;
  for (const [key, childKind] of Object.entries(fields[kind] ?? {})) {
    if (Object.hasOwn(value, key) && !(kind === 'schema' && key === 'items' && Array.isArray(value[key]))) {
      yield { kind: childKind, value: value[key], keys: [key] };
    }
  }
  for (const [key, childKind] of Object.entries(maps[kind] ?? {})) {
    const map = value[key];
    if (!isRecord(map)) continue;
    for (const [name, entry] of Object.entries(map)) {
      if (key === 'paths' && !name.startsWith('/')) continue;
      if (key === 'responses' && kind === 'operation' && name.startsWith('x-')) continue;
      yield { kind: childKind, value: entry, keys: [key, name] };
    }
  }
  for (const [key, childKind] of Object.entries(arrays[kind] ?? {})) {
    const array = value[key];
    if (!Array.isArray(array)) continue;
    for (const [index, entry] of array.entries()) {
      yield { kind: childKind, value: entry, keys: [key, String(index)] };
    }
  }
  if (kind === 'pathItem') {
    for (const method of HTTP_METHODS) {
      if (Object.hasOwn(value, method)) yield { kind: 'operation', value: value[method], keys: [method] };
    }
  }
  if (kind === 'callback') {
    for (const [key, entry] of Object.entries(value)) {
      if (key !== '$ref' && !key.startsWith('x-')) yield { kind: 'pathItem', value: entry, keys: [key] };
    }
  }
}

export const documentPointer = (keys: readonly string[]): string =>
  '#' + keys.map((key) => '/' + encodeURI(key.replaceAll('~', '~0').replaceAll('/', '~1')).replaceAll('#', '%23')).join('');

const schemaBase = (value: JsonObject, base: string | undefined): string | undefined => {
  if (typeof value.$id !== 'string') return base;
  try {
    const url = new URL(value.$id, base);
    url.hash = '';
    return url.href;
  } catch {
    return undefined;
  }
};

export type ReferenceKind =
  | 'parameter' | 'requestBody' | 'response' | 'header' | 'pathItem' | 'callback'
  | 'example' | 'link' | 'securityScheme';

const referenceKinds = new Set<Kind>([
  'parameter', 'requestBody', 'response', 'header', 'pathItem', 'callback', 'example', 'link', 'securityScheme',
]);

const isReferenceKind = (kind: Kind): kind is ReferenceKind => referenceKinds.has(kind);

export class References {
  readonly warnings = new Set<string>();

  constructor(
    private readonly apiId: string,
    private readonly document: JsonObject,
    private readonly documentUri: string,
  ) {}

  private warn(ref: string, reason: string): undefined {
    this.warnings.add(`API ${this.apiId}: ${JSON.stringify(ref)} — ${reason}`);
    return undefined;
  }

  private resolve(ref: string, base: string | undefined) {
    if (!ref.startsWith('#')) return this.warn(ref, 'внешняя ссылка');
    let pointer: string;
    try {
      pointer = decodeURIComponent(ref.slice(1));
    } catch {
      return this.warn(ref, 'некорректное процентное кодирование');
    }
    if (pointer !== '' && !pointer.startsWith('/')) {
      return this.warn(ref, 'именованные якоря и другие фрагменты вне JSON Pointer не поддерживаются');
    }
    if (/~(?:[^01]|$)/u.test(pointer)) return this.warn(ref, 'некорректное экранирование JSON Pointer');
    if (base !== this.documentUri) return this.warn(ref, 'базовый ресурс JSON Schema изменён через $id');

    const keys = pointer === '' ? [] : pointer.slice(1).split('/').map(
      (key) => key.replaceAll('~1', '/').replaceAll('~0', '~'),
    );
    let value: unknown = this.document;
    for (const key of keys) {
      if (Array.isArray(value) && !/^(?:0|[1-9][0-9]*)$/u.test(key)) {
        return this.warn(ref, 'ожидается канонический индекс массива');
      }
      value = getAt(value, [key]);
      if (value === undefined) return this.warn(ref, 'цель не найдена');
    }
    return { keys, value, pointer: documentPointer(keys) };
  }

  private baseAt(keys: string[]): string | undefined {
    let base: string | undefined = this.documentUri;
    let node: ContractNode = { kind: 'document', value: this.document };
    let offset = 0;
    while (offset < keys.length) {
      if (node.kind === 'schema' && isRecord(node.value)) base = schemaBase(node.value, base);
      const child = [...children(node)].find(
        ({ keys: childKeys }) => childKeys.every((key, index) => keys[offset + index] === key),
      );
      if (!child) break;
      node = child;
      offset += child.keys.length;
    }
    return base;
  }

  object(value: JsonObject, kind: ReferenceKind): { value: JsonObject; incomplete: boolean } {
    let current = value;
    const chain: JsonObject[] = [];
    const seen = new Set<string>();
    let incomplete = false;
    while (typeof current.$ref === 'string') {
      const ref = current.$ref;
      const target = this.resolve(ref, this.documentUri);
      if (!target || !isRecord(target.value) || seen.has(target.pointer)) {
        if (target) this.warn(ref, seen.has(target.pointer) ? 'цикл ссылочных объектов' : 'цель ссылки должна быть объектом');
        incomplete = true;
        break;
      }
      seen.add(target.pointer);
      chain.push(current);
      current = target.value;
    }
    if (kind === 'pathItem') {
      // Local fields win over fields inherited through a Path Item reference.
      const merged: JsonObject = Object.create(null);
      Object.assign(merged, current);
      for (const wrapper of chain.reverse()) Object.assign(merged, wrapper);
      return { value: merged, incomplete };
    }
    if (incomplete) return { value, incomplete };
    let resolved = current;
    for (const wrapper of chain.reverse()) {
      if (typeof wrapper.description === 'string' &&
          ['parameter', 'requestBody', 'response', 'header', 'example', 'link', 'securityScheme'].includes(kind)) {
        resolved = { ...resolved, description: wrapper.description };
      }
    }
    return { value: resolved, incomplete };
  }

  collect(roots: ContractNode[], exclude?: string): Record<string, unknown> {
    const definitions = new Map<string, unknown>();
    const visited = new Map<string, Set<Kind>>();
    if (exclude !== undefined) visited.set(exclude, new Set(['schema']));
    const queue: { node: ContractNode; base: string | undefined }[] =
      roots.map((node) => ({ node, base: this.documentUri }));
    for (const { node, base } of queue) {
      const { kind, value } = node;
      if (!isRecord(value)) continue;
      const localBase = kind === 'schema' ? schemaBase(value, base) : base;
      if (kind === 'schema' && typeof value.$dynamicRef === 'string') {
        this.warn(value.$dynamicRef, '$dynamicRef не поддерживается');
      }
      if (typeof value.$ref === 'string' && (kind === 'schema' || isReferenceKind(kind))) {
        if (kind !== 'schema') this.object(value, kind);
        const target = this.resolve(value.$ref, kind === 'schema' ? localBase : this.documentUri);
        if (target) {
          const targetKind = target.keys.length === 0 && kind === 'schema' ? 'document' : kind;
          if (isRecord(target.value) || (kind === 'schema' && typeof target.value === 'boolean')) {
            if (target.pointer !== exclude) definitions.set(target.pointer, target.value);
            const kinds = visited.get(target.pointer) ?? new Set<Kind>();
            if (!kinds.has(targetKind)) {
              kinds.add(targetKind);
              visited.set(target.pointer, kinds);
              const targetBase = targetKind === 'schema' ? this.baseAt(target.keys) : this.documentUri;
              queue.push({ node: { kind: targetKind, value: target.value }, base: targetBase });
            }
          } else {
            this.warn(value.$ref, kind === 'schema' ? 'цель ссылки должна быть схемой' : 'цель ссылки должна быть объектом');
          }
        }
        if (kind !== 'schema' && kind !== 'pathItem') continue;
      }
      for (const child of children(node)) queue.push({ node: child, base: localBase });
    }
    return Object.fromEntries([...definitions.keys()].sort().map((key) => [key, definitions.get(key)]));
  }
}
