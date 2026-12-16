import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { StoragePaths } from '@/storage/createStoragePaths';
import { isRecord } from '@/types/report';

const writeNew = async (path: string, content: string): Promise<boolean> => {
  try {
    await writeFile(path, content, { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch (error: unknown) {
    if (isRecord(error) && error.code === 'EEXIST') return false;
    throw error;
  }
};

export const init = async (paths: StoragePaths): Promise<void> => {
  await Promise.all(
    [paths.baseline, paths.latest, paths.reports].map((path) =>
      mkdir(path, { recursive: true }),
    ),
  );
  const config = {
    download: { timeout: 30000, concurrency: 5 },
    compare: { ignoreAnnotations: false },
    apis: [{ id: 'example', name: 'Example API', url: 'https://example.com/v3/api-docs' }],
  };
  const created = await writeNew(paths.config, `${JSON.stringify(config, null, 2)}\n`);
  await writeNew(resolve(paths.root, '.gitignore'), '/latest/\n/reports/\n');
  console.log(created ? `Создана конфигурация: ${paths.config}` : `Конфигурация уже существует: ${paths.config}`);
  console.log('Укажите URL OpenAPI JSON в конфигурации и выполните apidelta check.');
};
