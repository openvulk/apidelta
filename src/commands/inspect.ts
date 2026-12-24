import { readFile } from 'node:fs/promises';
import { relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '@/config/loadConfig';
import { parseSpec } from '@/downloader/downloadSpec';
import { inspectionHelp, parseInspection, type InspectName } from '@/inspection/arguments';
import { compareText, searchSnapshot, showOperation, showSchema, type SearchResult, type Snapshot } from '@/inspection/contract';
import { formatSearch, formatShow, formatSchema } from '@/inspection/format';
import { getErrorMessage } from '@/services/checkApi';
import { createStoragePaths, getApiPaths, type StoragePaths } from '@/storage/createStoragePaths';
import { isRecord } from '@/types/report';

const readSnapshot = async (storage: StoragePaths, apiId: string): Promise<Snapshot> => {
  const { latest } = getApiPaths(storage, apiId);
  const source = relative(process.cwd(), latest).split(sep).join('/');
  let text: string;
  try {
    text = await readFile(latest, 'utf8');
  } catch (error: unknown) {
    if (isRecord(error) && error.code === 'ENOENT') {
      throw new Error(`API ${apiId}: снимок ${source} отсутствует. Выполните apidelta check ${apiId}.`);
    }
    throw new Error(`API ${apiId}: не удалось прочитать ${source}`, { cause: error });
  }
  try {
    return { apiId, source, uri: pathToFileURL(latest).href, document: parseSpec(text) };
  } catch (error: unknown) {
    throw new Error(`API ${apiId}: не удалось разобрать ${source}`, { cause: error });
  }
};

const print = <T extends { warnings: string[] }>(result: T, json: boolean, format: (result: T) => string): void => {
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.log(format(result).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''));
  for (const warning of result.warnings) console.warn(`[WARN] ${warning.replace(/[\x00-\x1f\x7f]+/g, ' ')}`);
};

export const inspect = async (name: InspectName, args: string[]): Promise<void> => {
  const command = parseInspection(name, args);
  if (!command) {
    console.log(inspectionHelp(name));
    return;
  }
  const storage = createStoragePaths();
  const { apis } = await loadConfig(storage.config);
  if (command.apiId !== undefined && !apis.some(({ id }) => id === command.apiId)) {
    throw new Error(`Неизвестный API: ${command.apiId}.`);
  }

  if (command.kind === 'search') {
    const result: SearchResult = { matches: [], warnings: [] };
    const ids = command.apiId === undefined ? apis.map(({ id }) => id).sort() : [command.apiId];
    let read = 0;
    for (const id of ids) {
      let snapshot: Snapshot;
      try {
        snapshot = await readSnapshot(storage, id);
      } catch (error: unknown) {
        if (command.apiId !== undefined) throw error;
        result.warnings.push(getErrorMessage(error));
        continue;
      }
      read++;
      const { matches, warnings } = searchSnapshot(snapshot, command.query);
      result.matches.push(...matches);
      result.warnings.push(...warnings);
    }
    if (!read) throw new Error(`Не удалось прочитать ни одного актуального снимка. ${result.warnings.join('; ')}`);
    result.matches.sort((a, b) => compareText(a.apiId, b.apiId) || compareText(a.path, b.path) || compareText(a.method, b.method));
    result.warnings.sort();
    print(result, command.json, formatSearch);
    return;
  }

  const snapshot = await readSnapshot(storage, command.apiId);
  if (command.kind === 'schema') {
    print(showSchema(snapshot, command.name), command.json, formatSchema);
  } else {
    const { result, references } = showOperation(snapshot, command);
    print(result, command.json, (value) => formatShow(value, references));
  }
};
