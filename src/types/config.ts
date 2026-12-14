export interface ApiConfig {
  id: string;
  name: string;
  url: string;
}

export interface DownloadConfig {
  timeout: number;
  concurrency: number;
}

export interface Config {
  download: DownloadConfig;
  apis: ApiConfig[];
}

export type CheckResult =
  | { api: ApiConfig; status: 'initialized' | 'unchanged' }
  | { api: ApiConfig; status: 'changed'; operations: number; changes: number; reportUrl: string }
  | { api: ApiConfig; status: 'error'; message: string };
