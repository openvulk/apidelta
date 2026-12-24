import { parseArgs } from 'node:util';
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

const descriptions = {
  show: 'Показывает операцию по точному шаблону пути или operationId. Ключ ответа выбирается буквально.',
  search: 'Ищет подстроку без учёта регистра в методе с путём, пути, operationId, описаниях и тегах операций.',
  schema: 'Показывает схему из components.schemas по точному имени и её связанные определения.',
};

export const inspectionSource = 'Источник контрактов: .api-diff/latest/<api-id>.json в текущем проекте.';

export const inspectionHelp = (name: InspectName): string =>
  [...inspectionUsage[name], `apidelta ${name} --help`, '', descriptions[name], inspectionSource].join('\n');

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
      if (seen.has(token.name)) throw new Error(`Повторён флаг --${token.name}.`);
      seen.add(token.name);
    }
    if ([...positionals, ...Object.values(values)].some(
      (value) => typeof value === 'string' && !value.trim(),
    )) {
      throw new Error('Пустой аргумент.');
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
        throw new Error('Флаги --request и --response несовместимы.');
      }
      const section: ShowSection = values.request ? { kind: 'request' }
        : typeof response === 'string' ? { kind: 'response', key: response }
        : { kind: 'all' };

      if (typeof operationId === 'string' && positionals.length === 1) {
        command = { kind, apiId: first, select: { kind: 'operationId', id: operationId }, section, json };
      } else if (operationId === undefined && third !== undefined && positionals.length === 3) {
        const method = HTTP_METHODS.find((candidate) => candidate === second?.toLowerCase());
        if (!method) {
          throw new Error(`API ${first}: неизвестный HTTP-метод ${second} для пути ${third}. Используйте apidelta search с флагом --api ${first}.`);
        }
        command = { kind, apiId: first, select: { kind: 'route', method, path: third }, section, json };
      }
    }

    if (!command) throw new Error('Неверные позиционные аргументы или сочетание флагов.');
    return values.help ? undefined : command;
  } catch (error: unknown) {
    throw new Error(`${error instanceof Error ? error.message : String(error)} Справка: apidelta ${kind} --help`);
  }
};
