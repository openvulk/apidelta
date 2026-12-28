import { readFile } from 'node:fs/promises';
import { t } from '@/i18n';
import { isRecord } from '@/types/report';
import { type ApiConfig, type Config, type IgnoreAnnotations } from '@/types/config';

const positiveInteger = (value: unknown, name: string, max: number): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(t('integerRange', { name, max }));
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
  throw new Error(t('invalidIgnoreAnnotations'));
};

export const readConfig = async (path: string): Promise<unknown> => {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error: unknown) {
    if (isRecord(error) && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
  return JSON.parse(text.replace(/^\uFEFF/, ''));
};

export const parseConfig = (raw: unknown): Config => {
  if (raw === undefined) throw new Error(t('missingConfig'));
  if (!isRecord(raw) || !Array.isArray(raw.apis) || raw.apis.length === 0) {
    throw new Error(t('missingApis'));
  }
  const download = raw.download ?? {};
  if (!isRecord(download)) throw new Error(t('invalidConfigField', { field: 'download' }));
  const compare = raw.compare === undefined ? {} : raw.compare;
  if (!isRecord(compare)) throw new Error(t('invalidConfigField', { field: 'compare' }));
  const ignoreAnnotations = parseIgnoreAnnotations(compare.ignoreAnnotations);
  const ids = new Set<string>();
  const apis: ApiConfig[] = raw.apis.map((entry: unknown, index: number) => {
    if (!isRecord(entry)) throw new Error(t('invalidConfigField', { field: `apis[${index}]` }));
    const { id, name, url } = entry;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(id)) {
      throw new Error(t('invalidConfigField', { field: `apis[${index}].id` }));
    }
    if (ids.has(id)) throw new Error(t('duplicateId', { id }));
    if (typeof name !== 'string' || !name.trim()) throw new Error(t('missingApiName', { id }));
    if (typeof url !== 'string') throw new Error(t('missingUrl', { id }));
    const parsed = URL.canParse(url) ? new URL(url) : undefined;
    if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
      throw new Error(t('invalidUrl', { id }));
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
