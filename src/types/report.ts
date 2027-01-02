export type JsonObject = Record<string, unknown>;
export type JsonPath = readonly (string | number)[];

export const HTTP_METHODS = [
  'get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace',
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];
export type LineAction = 'unchanged' | 'add' | 'remove';

export interface Change {
  path: JsonPath;
  action: string;
  type: string;
  scope?: string;
  description?: string;
  before?: unknown;
  after?: unknown;
  origin?: { before?: JsonPath; after?: JsonPath };
}

export interface DiffLine {
  action: LineAction;
  text: string;
}

export interface ReportSection {
  title: string;
  path: JsonPath;
  changes: Change[];
  schemaName?: string;
  schemaLines: DiffLine[];
  copySchema?: string;
  jsonLines: DiffLine[];
}

export interface OperationReport {
  method: HttpMethod;
  path: string;
  summary: string;
  action: 'add' | 'remove' | 'replace';
  sections: ReportSection[];
  changes: Change[];
}

export interface Report {
  apiName: string;
  openapi: string;
  generatedAt: string;
  beforeSnapshotAt: string;
  afterSnapshotAt: string;
  durationMs: number;
  totalChanges: number;
  ignoredChanges?: number;
  operations: OperationReport[];
  componentChanges: Change[];
  otherChanges: Change[];
  diagnostics: string;
}

export const isRecord = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const getAt = (value: unknown, path: JsonPath): unknown => {
  let current = value;
  for (const key of path) {
    if (Array.isArray(current) || isRecord(current)) {
      if (!Object.hasOwn(current, key)) return undefined;
      current = Reflect.get(current, key);
    } else {
      return undefined;
    }
  }
  return current;
};
