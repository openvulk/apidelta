export interface ApiConfig {
  id: string;
  name: string;
  url: string;
}

export interface DownloadConfig {
  timeout: number;
  concurrency: number;
}

export type IgnoreAnnotations = boolean | readonly string[];

export interface CompareConfig {
  ignoreAnnotations: IgnoreAnnotations;
}

export interface Config {
  compare: CompareConfig;
  download: DownloadConfig;
  apis: ApiConfig[];
}

export type CheckResult =
  | { api: ApiConfig; status: 'initialized' }
  | { api: ApiConfig; status: 'unchanged'; ignoredChanges: number }
  | { api: ApiConfig; status: 'changed'; operations: number; changes: number; ignoredChanges: number; reportUrl: string }
  | { api: ApiConfig; status: 'error'; message: string };
