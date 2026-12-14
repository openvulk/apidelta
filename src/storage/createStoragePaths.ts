import { resolve } from 'node:path';

export interface StoragePaths {
  root: string;
  config: string;
  baseline: string;
  latest: string;
  reports: string;
}

export const createStoragePaths = (
  projectRoot = process.cwd(),
): StoragePaths => {
  const root = resolve(projectRoot, '.api-diff');

  return {
    root,
    config: resolve(root, 'config.json'),
    baseline: resolve(root, 'baseline'),
    latest: resolve(root, 'latest'),
    reports: resolve(root, 'reports'),
  };
};

export const getApiPaths = (paths: StoragePaths, id: string) => ({
  baseline: resolve(paths.baseline, `${id}.json`),
  latest: resolve(paths.latest, `${id}.json`),
  html: resolve(paths.reports, id, 'report.html'),
  json: resolve(paths.reports, id, 'report.json'),
});
