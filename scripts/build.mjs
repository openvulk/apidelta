import { readFile, mkdir, chmod } from 'node:fs/promises';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
await mkdir(new URL('dist/', root), { recursive: true });
await build({
  entryPoints: ['src/cli.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  outfile: 'dist/cli.js',
  define: { __VERSION__: JSON.stringify(version) },
});
await chmod(new URL('dist/cli.js', root), 0o755);
