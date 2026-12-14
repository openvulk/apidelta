import { performance } from 'node:perf_hooks';
import { inspect } from 'node:util';
import { apiCompare } from 'api-smart-diff';
import { isRecord, type Change, type JsonObject } from '@/types/report';

export const compareSpecs = (before: JsonObject, after: JsonObject) => {
  for (const spec of [before, after]) {
    if (typeof spec.openapi !== 'string' || !spec.openapi.startsWith('3.1.') || !isRecord(spec.paths)) {
      throw new Error('Expected an OpenAPI 3.1 document with paths');
    }
  }

  const startedAt = performance.now();
  // Keep the original documents untouched for rendering and accepting versions.
  const result = apiCompare(structuredClone(before), structuredClone(after), {
    metaKey: '$diff',
  });
  const durationMs = performance.now() - startedAt;
  const diffs: Change[] = result.diffs;
  const errors = 'errors' in result ? result.errors : undefined;

  return {
    diffs,
    merged: result.merged,
    errors,
    diagnostics: errors === undefined ? '' : inspect(errors, { depth: null }),
    durationMs,
  };
};
