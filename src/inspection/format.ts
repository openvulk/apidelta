import { t } from '@/i18n';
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
  return entries.length ? ['', t('relatedDefinitions'), ...entries.flatMap(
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
  if (Object.hasOwn(value, 'schema')) lines.push(`${indent}${t('schema')}: ${schemaText(value.schema)}`);
  return [...lines, ...contentLines(value.content, indent)];
};

const requiredText = (
  value: JsonObject | undefined,
  required: 'required' | 'bodyRequired',
  optional: 'optional' | 'bodyOptional',
): string => value ? ` (${t(value.required === true ? required : optional)})` : '';

const securityText = (security: unknown): string => {
  if (!Array.isArray(security)) return stringify(security);
  if (security.length === 0) return t('noRequirements');
  return security.map((group: unknown) => {
    if (!isRecord(group)) return stringify(group);
    const schemes = Object.entries(group).map(([name, scopes]) =>
      Array.isArray(scopes) && scopes.length > 0 ? `${name} [${scopes.join(', ')}]` : name,
    );
    return `(${schemes.join(` ${t('and')} `) || t('noAuth')})`;
  }).join(` ${t('or')} `);
};

export const formatShow = (result: ShowResult, refs: References): string => {
  const lines = [`${result.apiId}  ${result.method} ${result.path}`, `${t('source')}: ${result.source}`];
  if (result.operationId !== undefined) lines.push(`operationId: ${result.operationId}`);
  if (result.summary !== undefined) lines.push(result.summary);
  if (result.description !== undefined) lines.push(result.description);
  if (result.deprecated !== undefined) lines.push(`${t('deprecated')}: ${result.deprecated}`);
  if (result.security !== undefined) lines.push('', `${t('security')}: ${securityText(result.security)}`);

  if (result.parameters !== undefined) {
    lines.push('', t('parameters'));
    if (!result.parameters.length) lines.push(`  ${t('noParameters')}`);
    for (const raw of result.parameters) {
      const parameter = resolvedObject(raw, 'parameter', refs);
      if (!parameter) {
        lines.push(`  ${t('parameter')}${referenceText(raw)}`);
        continue;
      }
      lines.push(
        `  ${String(parameter.in)} ${String(parameter.name)} (${t(parameter.required === true ? 'required' : 'optional')})${referenceText(raw)}`,
        ...details(parameter, '    '),
      );
    }
  }
  if (result.requestBody === null) {
    lines.push('', t('noBody'));
  } else if (result.requestBody !== undefined) {
    const body = resolvedObject(result.requestBody, 'requestBody', refs);
    lines.push('', `${t('requestBody')}${requiredText(body, 'bodyRequired', 'bodyOptional')}${referenceText(result.requestBody)}`);
    if (body) lines.push(...details(body, '  '));
  }
  if (result.responses !== undefined) {
    const responses = Object.entries(result.responses).filter(([key]) => !key.startsWith('x-'));
    lines.push('', t('responses'));
    if (!responses.length) lines.push(`  ${t('noResponses')}`);
    for (const [key, raw] of responses) {
      const response = resolvedObject(raw, 'response', refs);
      const description = typeof response?.description === 'string' ? ` ${response.description}` : '';
      lines.push(`  ${key}${description}${referenceText(raw)}`);
      if (response && isRecord(response.headers)) {
        for (const [name, rawHeader] of Object.entries(response.headers)) {
          const header = resolvedObject(rawHeader, 'header', refs);
          const required = requiredText(header, 'required', 'optional');
          lines.push(`    ${t('header', { name })}${required}${referenceText(rawHeader)}`);
          if (header) lines.push(...details(header, '      '));
        }
      }
      if (response) lines.push(...contentLines(response.content, '    '));
    }
  }
  return [...lines, ...definitionsLines(result.definitions)].join('\n');
};

export const formatSchema = (result: SchemaResult): string =>
  [`${result.apiId}  ${t('schemaName', { name: result.name })}`, `${t('source')}: ${result.source}`, '', pretty(result.schema),
    ...definitionsLines(result.definitions)].join('\n');

export const formatSearch = (result: SearchResult): string => {
  const lines = result.matches.map(({ apiId, method, path, operationId, summary }) =>
    [`${apiId}  ${method} ${path}`, operationId, summary]
      .filter((value): value is string => value !== undefined)
      .map(singleLine).join('  '),
  );
  return [t('operationSearch'), ...(lines.length ? lines : [t('noMatches')])].join('\n');
};
