import type { IgnoreAnnotations } from '@/types/config';
import type { Change, JsonPath } from '@/types/report';

// Array entries may have a trailing numeric index (for example, tags/0).
const getAnnotationName = (path: JsonPath): string | undefined => {
  for (let index = path.length - 1; index >= 0; index--) {
    const segment = path[index];
    if (typeof segment === 'string') return segment;
  }
  return undefined;
};

export const filterChanges = (
  diffs: Change[],
  ignoreAnnotations: IgnoreAnnotations = false,
): { changes: Change[]; ignoredChanges: number } => {
  if (ignoreAnnotations === false || (Array.isArray(ignoreAnnotations) && ignoreAnnotations.length === 0)) {
    return { changes: diffs, ignoredChanges: 0 };
  }

  const names = new Set(typeof ignoreAnnotations === 'boolean' ? [] : ignoreAnnotations);
  const changes = diffs.filter((change) => {
    if (change.type !== 'annotation') return true;
    if (ignoreAnnotations === true) return false;

    const name = getAnnotationName(change.path);
    return name === undefined || !names.has(name);
  });

  return { changes, ignoredChanges: diffs.length - changes.length };
};
