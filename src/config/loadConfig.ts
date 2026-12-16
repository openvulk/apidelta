import { readFile } from 'node:fs/promises';
import { isRecord } from '@/types/report';
import { type ApiConfig, type Config, type IgnoreAnnotations } from '@/types/config';

const positiveInteger = (value: unknown, name: string, max: number): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`${name}: ожидается целое число от 1 до ${max}`);
  }
  return value;
};

const parseIgnoreAnnotations = (value: unknown): IgnoreAnnotations => {
  if (value === undefined) return false;
  if (typeof value === 'boolean') return value;
  if (
    Array.isArray(value) &&
    value.every((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0)
  ) {
    return [...new Set(value.map((item) => item.trim()))];
  }
  throw new Error('compare.ignoreAnnotations: ожидается boolean или массив непустых строк');
};

export const loadConfig = async (path: string): Promise<Config> => {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error: unknown) {
    if (isRecord(error) && error.code === 'ENOENT') {
      throw new Error('Конфигурация не найдена. Выполните apidelta init.');
    }
    throw error;
  }
  const raw: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!isRecord(raw) || !Array.isArray(raw.apis) || raw.apis.length === 0) {
    throw new Error('В конфигурации требуется непустой массив apis');
  }
  const download = raw.download ?? {};
  if (!isRecord(download)) throw new Error('Некорректный download');
  const compare = raw.compare === undefined ? {} : raw.compare;
  if (!isRecord(compare)) throw new Error('Некорректный compare');
  const ignoreAnnotations = parseIgnoreAnnotations(compare.ignoreAnnotations);
  const ids = new Set<string>();
  const apis: ApiConfig[] = raw.apis.map((entry: unknown, index: number) => {
    if (!isRecord(entry)) throw new Error(`Некорректный apis[${index}]`);
    const { id, name, url } = entry;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(id)) {
      throw new Error(`Некорректный id в apis[${index}]`);
    }
    if (ids.has(id)) throw new Error(`Повторяющийся id: ${id}`);
    if (typeof name !== 'string' || !name.trim()) throw new Error(`Не указано имя API: ${id}`);
    if (typeof url !== 'string') throw new Error(`Не указан URL: ${id}`);
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
      throw new Error(`Недопустимый URL: ${id}`);
    }
    ids.add(id);
    return { id, name: name.trim(), url };
  });
  return {
    apis,
    compare: { ignoreAnnotations },
    download: {
      timeout: positiveInteger(download.timeout ?? 30000, 'download.timeout', 600000),
      concurrency: positiveInteger(download.concurrency ?? 5, 'download.concurrency', 50),
    },
  };
};
