import { isRecord, type JsonObject } from '@/types/report';

export const parseSpec = (text: string): JsonObject => {
  const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!isRecord(value) || typeof value.openapi !== 'string' || !/^3\.1\.\d+$/.test(value.openapi) || !isRecord(value.paths) || !isRecord(value.info)) {
    throw new Error('Ожидается JSON-документ OpenAPI 3.1 с info и paths');
  }
  return value;
};

export const downloadSpec = async (url: string, timeout: number): Promise<JsonObject> => {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
       'Cache-Control': 'no-cache, no-store',
       Pragma: 'no-cache',
    },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status}`);
  }
  return parseSpec(await response.text());
};
