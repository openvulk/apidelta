import { getAt, isRecord, type DiffLine, type JsonObject } from '@/types/report';

const MAX_DEPTH = 32;
const MAX_NODES = 20000;
const MAX_DIFF_CELLS = 4_000_000;

export const stableJson = (value: unknown): string => {
  const normalize = (item: unknown, ancestors: Set<object>): unknown => {
    if (typeof item !== 'object' || item === null) return item;
    if (ancestors.has(item)) return '[Circular]';
    const next = new Set(ancestors).add(item);
    if (Array.isArray(item)) return item.map((entry: unknown) => normalize(entry, next));
    if (!isRecord(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map((key) => [key, normalize(item[key], next)]));
  };
  return JSON.stringify(normalize(value, new Set()), null, 2) ?? '—';
};

const compact = (value: unknown): string => stableJson(value).replace(/\n\s*/g, ' ');

export const expandRefs = (value: unknown, root: JsonObject): unknown => {
  let nodes = 0;
  const walk = (item: unknown, refs: ReadonlySet<string>, depth: number): unknown => {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) return { 'x-report-truncated': true };
    if (Array.isArray(item)) return item.map((entry: unknown) => walk(entry, refs, depth + 1));
    if (!isRecord(item)) return item;
    const ref = item.$ref;
    if (typeof ref === 'string') {
      if (!ref.startsWith('#/') || refs.has(ref)) return item;
      let pointer: string[];
      try {
        pointer = decodeURIComponent(ref.slice(2)).split('/').map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
      } catch {
        return item;
      }
      const target = getAt(root, pointer);
      if (target === undefined) return item;
      const next = new Set(refs).add(ref);
      const siblings = Object.fromEntries(Object.entries(item).filter(([key]) => key !== '$ref'));
      // In OpenAPI 3.1 schema siblings may impose additional constraints.
      // Preserve them separately rather than overwrite target constraints.
      const expanded = walk(target, next, depth + 1);
      const expandedSiblings = walk(siblings, refs, depth + 1);
      const annotationKeys = ['description', 'title', 'example', 'examples', '$comment'];
      if (isRecord(expanded) && isRecord(expandedSiblings) && Object.keys(siblings).every((key) => annotationKeys.includes(key))) {
        return { ...expanded, ...expandedSiblings };
      }
      return Object.keys(siblings).length ? { allOf: [expanded, expandedSiblings] } : expanded;
    }
    return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, walk(child, refs, depth + 1)]));
  };
  return walk(value, new Set(), 0);
};

const propertyName = (name: string): string =>
  /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);

const annotations = new Set(['description', 'title', 'example', 'examples', '$comment', 'externalDocs']);
const structural = new Set(['type', 'properties', 'required', 'items', 'enum', 'const', 'allOf', 'oneOf', 'anyOf', 'additionalProperties', '$ref']);

// Readable TypeScript-like representation, not a TypeScript code generator.
export const formatSchema = (schema: unknown, includeConstraints = true): string => {
  const render = (node: unknown, level: number): string => {
    if (node === true) return 'unknown';
    if (node === false) return 'never';
    if (!isRecord(node)) return 'unknown';
    const indent = '  '.repeat(level);
    const childIndent = '  '.repeat(level + 1);
    const parts: string[] = [];
    if (typeof node.$ref === 'string') parts.push(`Ref<${JSON.stringify(node.$ref)}>`);
    if (Object.hasOwn(node, 'const')) parts.push(compact(node.const));
    else if (Array.isArray(node.enum)) parts.push(node.enum.length ? (includeConstraints ? node.enum.map(compact).sort() : node.enum.map(compact)).join(' | ') : 'never');
    else {
      const types = Array.isArray(node.type) ? node.type : [node.type];
      const mapped = types.map((type: unknown): string => {
        if (type === 'object' || (type === undefined && (isRecord(node.properties) || node.additionalProperties !== undefined))) {
          const properties = isRecord(node.properties) ? node.properties : {};
          const required = new Set(Array.isArray(node.required) ? node.required : []);
          const rows = Object.keys(properties).sort().map((key) => `${childIndent}${propertyName(key)}${required.has(key) ? '' : '?'}: ${render(properties[key], level + 1)};`);
          if (includeConstraints && node.additionalProperties !== undefined) rows.push(`${childIndent}// additionalProperties: ${compact(node.additionalProperties)}`);
          return rows.length ? `{\n${rows.join('\n')}\n${indent}}` : 'Record<string, unknown>';
        }
        if (type === 'array' || (type === undefined && node.items !== undefined)) return `Array<${render(node.items, level)}>`;
        if (type === 'integer' || type === 'number') return 'number';
        if (type === 'string' || type === 'boolean' || type === 'null') return type;
        return 'unknown';
      });
      if (node.type !== undefined || node.properties !== undefined || node.items !== undefined || node.additionalProperties !== undefined) parts.push([...new Set(mapped)].sort().join(' | '));
    }
    for (const keyword of ['allOf', 'oneOf', 'anyOf'] as const) {
      const variants = node[keyword];
      if (Array.isArray(variants)) parts.push(`(${variants.map((variant: unknown) => render(variant, level)).join(keyword === 'allOf' ? ' & ' : ' | ')})${includeConstraints ? ` /* ${keyword} */` : ''}`);
    }
    const constraints = Object.keys(node).filter((key) => !structural.has(key) && !annotations.has(key)).sort().map((key) => `${key}: ${compact(node[key])}`);
    if (node.type === 'integer' || (Array.isArray(node.type) && node.type.includes('integer'))) constraints.unshift('integer');
    const expression = parts.length ? parts.join(' & ') : 'unknown';
    return includeConstraints && constraints.length ? `${expression} /* ${constraints.join('; ').replace(/\*\//g, '* /')} */` : expression;
  };
  return schema === undefined ? '' : render(schema, 0);
};

export const diffLines = (before: string, after: string): DiffLine[] => {
  const a = before === '' ? [] : before.split('\n');
  const b = after === '' ? [] : after.split('\n');
  if (before === after) return a.map((text) => ({ action: 'unchanged', text }));
  // Bounded LCS: for extremely large schemas show complete old/new blocks.
  if ((a.length + 1) * (b.length + 1) > MAX_DIFF_CELLS) return [
    ...a.map((text): DiffLine => ({ action: 'remove', text })),
    ...b.map((text): DiffLine => ({ action: 'add', text })),
  ];
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? (table[(i + 1) * width + j + 1] ?? 0) + 1 : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const oldLine = a[i];
    const newLine = b[j];
    if (oldLine !== undefined && newLine !== undefined && oldLine === newLine) {
      lines.push({ action: 'unchanged', text: oldLine }); i++; j++;
    } else if (oldLine !== undefined && (newLine === undefined || (table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0))) {
      lines.push({ action: 'remove', text: oldLine }); i++;
    } else if (newLine !== undefined) {
      lines.push({ action: 'add', text: newLine }); j++;
    }
  }
  return lines;
};
