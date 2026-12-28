import { parseArgs } from 'node:util';
import { t } from '@/i18n';
import { HTTP_METHODS, type HttpMethod } from '@/types/report';

type OperationSelector =
  | { kind: 'route'; method: HttpMethod; path: string }
  | { kind: 'operationId'; id: string };

type ShowSection =
  | { kind: 'all' }
  | { kind: 'request' }
  | { kind: 'response'; key: string };

export type InspectCommand =
  | { kind: 'show'; apiId: string; select: OperationSelector; section: ShowSection; json: boolean }
  | { kind: 'search'; apiId?: string; query: string; json: boolean }
  | { kind: 'schema'; apiId: string; name: string; json: boolean };

export type InspectName = InspectCommand['kind'];

export const inspectionUsage = {
  show: [
    'apidelta show <api-id> <method> <path> [--request | --response <key>] [--json]',
    'apidelta show <api-id> --operation-id <id> [--request | --response <key>] [--json]',
  ],
  search: ['apidelta search <query> [--api <api-id>] [--json]'],
  schema: ['apidelta schema <api-id> <schema-name> [--json]'],
} satisfies Record<InspectName, string[]>;

const descriptions = { show: 'showHelp', search: 'searchHelp', schema: 'schemaHelp' } as const;

export const inspectionHelp = (name: InspectName): string =>
  [...inspectionUsage[name], `apidelta ${name} --help`, '', t(descriptions[name]), t('contractSource')].join('\n');

export const isInspectCommand = (name: string | undefined): name is InspectName =>
  name !== undefined && Object.hasOwn(inspectionUsage, name);

export const parseInspection = (kind: InspectName, args: string[]): InspectCommand | undefined => {
  try {
    const { values, positionals, tokens } = parseArgs({
      args,
      allowPositionals: true,
      tokens: true,
      options: {
        help: { type: 'boolean' },
        json: { type: 'boolean' },
        ...(kind === 'show' && {
          'operation-id': { type: 'string' },
          request: { type: 'boolean' },
          response: { type: 'string' },
        }),
        ...(kind === 'search' && { api: { type: 'string' } }),
      },
    });

    const seen = new Set<string>();
    for (const token of tokens) {
      if (token.kind !== 'option') continue;
      if (seen.has(token.name)) throw new Error(t('repeatedFlag', { name: token.name }));
      seen.add(token.name);
    }
    if ([...positionals, ...Object.values(values)].some(
      (value) => typeof value === 'string' && !value.trim(),
    )) {
      throw new Error(t('emptyArgument'));
    }
    if (values.help && args.length === 1) return undefined;

    const [first, second, third] = positionals;
    const json = values.json === true;
    const apiId = typeof values.api === 'string' ? values.api : undefined;
    let command: InspectCommand | undefined;

    if (kind === 'search' && first !== undefined && positionals.length === 1) {
      command = { kind, query: first.trim(), apiId, json };
    } else if (kind === 'schema' && first !== undefined && second !== undefined && positionals.length === 2) {
      command = { kind, apiId: first, name: second, json };
    } else if (kind === 'show' && first !== undefined) {
      const operationId = values['operation-id'];
      const response = values.response;
      if (values.request && response !== undefined) {
        throw new Error(t('conflictingFlags'));
      }
      const section: ShowSection = values.request ? { kind: 'request' }
        : typeof response === 'string' ? { kind: 'response', key: response }
        : { kind: 'all' };

      if (typeof operationId === 'string' && positionals.length === 1) {
        command = { kind, apiId: first, select: { kind: 'operationId', id: operationId }, section, json };
      } else if (operationId === undefined && third !== undefined && positionals.length === 3) {
        const method = HTTP_METHODS.find((candidate) => candidate === second?.toLowerCase());
        if (!method) {
          throw new Error(`${t('unknownMethod', { id: first, method: second ?? '', path: third })} ${t('searchHint', { id: first })}`);
        }
        command = { kind, apiId: first, select: { kind: 'route', method, path: third }, section, json };
      }
    }

    if (!command) throw new Error(t('invalidArguments'));
    return values.help ? undefined : command;
  } catch (error: unknown) {
    throw new Error(`${error instanceof Error ? error.message : String(error)} ${t('help')}: apidelta ${kind} --help`);
  }
};
