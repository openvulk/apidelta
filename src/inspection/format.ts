import { isRecord, type JsonObject } from '@/types/report';
import { type SchemaResult, type SearchResult, type ShowResult } from './contract';
import { type ReferenceKind, type References } from './references';

const stringify = (value: unknown): string => JSON.stringify(value);
const pretty = (value: unknown): string => JSON.stringify(value, null, 2);
const singleLine = (text: string): string => text.replace(/[\x00-\x1f\x7f]+/g, ' ').trim();

const schemaText = (schema: unknown): string => {
  if (isRecord(schema) && typeof schema.$ref === 'string' && Object.keys(schema).length === 1) {
    return schema.$ref;
  }
  return stringify(schema);
};

const contentLines = (content: unknown, indent: string): string[] =>
  isRecord(content) ? Object.entries(content).map(([type, media]) => {
    const schema = isRecord(media) ? media.schema : undefined;
    return `${indent}${type}${schema === undefined ? '' : ` → ${schemaText(schema)}`}`;
  }) : [];

const definitionsLines = (definitions: Record<string, unknown>): string[] => {
  const entries = Object.entries(definitions);
  return entries.length ? ['', 'Связанные определения', ...entries.flatMap(
    ([pointer, value]) => [pointer, pretty(value)],
  )] : [];
};

const referenceText = (raw: unknown): string =>
  isRecord(raw) && typeof raw.$ref === 'string' ? ` → ${raw.$ref}` : '';

const resolvedObject = (raw: unknown, kind: ReferenceKind, refs: References): JsonObject | undefined => {
  if (!isRecord(raw)) return undefined;
  const { value, incomplete } = refs.object(raw, kind);
  return incomplete ? undefined : value;
};

const details = (value: JsonObject, indent: string): string[] => {
  const lines: string[] = [];
  if (typeof value.description === 'string') lines.push(`${indent}${value.description.replaceAll('\n', `\n${indent}`)}`);
  const settings = ['style', 'explode', 'allowReserved'].filter((key) => Object.hasOwn(value, key));
  if (settings.length) lines.push(indent + settings.map((key) => `${key}=${stringify(value[key])}`).join(', '));
  if (Object.hasOwn(value, 'schema')) lines.push(`${indent}Схема: ${schemaText(value.schema)}`);
  return [...lines, ...contentLines(value.content, indent)];
};

const securityText = (security: unknown): string => {
  if (!Array.isArray(security)) return stringify(security);
  if (security.length === 0) return 'нет требований';
  return security.map((group: unknown) => {
    if (!isRecord(group)) return stringify(group);
    const schemes = Object.entries(group).map(([name, scopes]) =>
      Array.isArray(scopes) && scopes.length > 0 ? `${name} [${scopes.join(', ')}]` : name,
    );
    return `(${schemes.join(' и ') || 'без авторизации'})`;
  }).join(' или ');
};

export const formatShow = (result: ShowResult, refs: References): string => {
  const lines = [`${result.apiId}  ${result.method} ${result.path}`, `Источник: ${result.source}`];
  if (result.operationId !== undefined) lines.push(`operationId: ${result.operationId}`);
  if (result.summary !== undefined) lines.push(result.summary);
  if (result.description !== undefined) lines.push(result.description);
  if (result.deprecated !== undefined) lines.push(`deprecated: ${result.deprecated}`);
  if (result.security !== undefined) lines.push('', `Безопасность: ${securityText(result.security)}`);

  if (result.parameters !== undefined) {
    lines.push('', 'Параметры');
    if (!result.parameters.length) lines.push('  Нет параметров.');
    for (const raw of result.parameters) {
      const parameter = resolvedObject(raw, 'parameter', refs);
      if (!parameter) {
        lines.push(`  Параметр${referenceText(raw)}`);
        continue;
      }
      lines.push(
        `  ${String(parameter.in)} ${String(parameter.name)} (${parameter.required === true ? 'обязательный' : 'необязательный'})${referenceText(raw)}`,
        ...details(parameter, '    '),
      );
    }
  }
  if (result.requestBody === null) {
    lines.push('', 'Тело запроса отсутствует.');
  } else if (result.requestBody !== undefined) {
    const body = resolvedObject(result.requestBody, 'requestBody', refs);
    lines.push('', `Тело запроса${body ? (body.required === true ? ' (обязательно)' : ' (необязательно)') : ''}${referenceText(result.requestBody)}`);
    if (body) lines.push(...details(body, '  '));
  }
  if (result.responses !== undefined) {
    const responses = Object.entries(result.responses).filter(([key]) => !key.startsWith('x-'));
    lines.push('', 'Ответы');
    if (!responses.length) lines.push('  Нет объявленных ответов.');
    for (const [key, raw] of responses) {
      const response = resolvedObject(raw, 'response', refs);
      const description = typeof response?.description === 'string' ? ` ${response.description}` : '';
      lines.push(`  ${key}${description}${referenceText(raw)}`);
      if (response && isRecord(response.headers)) {
        for (const [name, rawHeader] of Object.entries(response.headers)) {
          const header = resolvedObject(rawHeader, 'header', refs);
          const required = header ? (header.required === true ? ' (обязательный)' : ' (необязательный)') : '';
          lines.push(`    Заголовок ${name}${required}${referenceText(rawHeader)}`);
          if (header) lines.push(...details(header, '      '));
        }
      }
      if (response) lines.push(...contentLines(response.content, '    '));
    }
  }
  return [...lines, ...definitionsLines(result.definitions)].join('\n');
};

export const formatSchema = (result: SchemaResult): string =>
  [`${result.apiId}  Схема ${result.name}`, `Источник: ${result.source}`, '', pretty(result.schema),
    ...definitionsLines(result.definitions)].join('\n');

export const formatSearch = (result: SearchResult): string => {
  const lines = result.matches.map(({ apiId, method, path, operationId, summary }) =>
    [`${apiId}  ${method} ${path}`, operationId, summary]
      .filter((value): value is string => value !== undefined)
      .map(singleLine).join('  '),
  );
  return ['Поиск операций', ...(lines.length ? lines : ['Совпадений нет.'])].join('\n');
};
