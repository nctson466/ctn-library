import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const requireCjs = createRequire(import.meta.url);

async function main() {
  const result = await esbuild.build({
    entryPoints: [resolve(__dirname, 'src/cli.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    write: false,
  });

  const code = result.outputFiles[0]?.text ?? '';
  const tempDir = mkdtempSync(join(tmpdir(), 'ctn-prep-cli-'));
  const bundlePath = join(tempDir, 'cli.cjs');

  try {
    writeFileSync(bundlePath, code, 'utf8');
    const mod = requireCjs(bundlePath);
    const exitCode = await mod.runCli(process.argv.slice(2));
    process.exitCode = typeof exitCode === 'number' ? exitCode : 0;
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore temp bundle cleanup error
    }
  }
}

main().catch((err) => {
  console.error('[prepare-library] Lỗi nghiêm trọng:', err instanceof Error ? err.message : err);
  process.exit(1);
});
