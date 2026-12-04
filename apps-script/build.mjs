import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(__dirname, 'dist');

export const GLOBAL_FUNCTIONS = [
  { name: 'onOpen', params: 'e' },
  { name: 'setupSheet', params: '' },
  { name: 'doGet', params: 'e' },
  { name: 'syncLibrary', params: 'e' },
  { name: 'syncLibraryConfirmMassDelete', params: '' },
  { name: 'continueSync', params: '' },
  { name: 'installHourlyTrigger', params: '' },
  { name: 'getCatalog', params: '' },
  { name: 'getCatalogBootstrap', params: 'knownCacheVersion' },
  { name: 'getCatalogChunk', params: 'cacheVersion, index' },
  { name: 'refreshWebCatalog', params: '' },
  { name: 'refreshOverviewAndAuditTags', params: '' },
];

/**
 * Apps Script HtmlService strips `//` to end-of-line in inline <script>/<style> blocks
 * even inside string literals. Fail the build immediately if any `//` remains.
 */
function assertNoDoubleSlash(content, label) {
  const idx = content.indexOf('//');
  if (idx < 0) {
    return;
  }
  const before = content.slice(0, idx);
  const line = before.split('\n').length;
  const col = idx - before.lastIndexOf('\n');
  const snippet = content.slice(Math.max(0, idx - 30), Math.min(content.length, idx + 40));
  throw new Error(
    `[gas:build] Phát hiện chuỗi "//" trong ${label} tại dòng ${line}, cột ${col} (HtmlService sẽ xóa tới cuối dòng gây SyntaxError): ...${snippet}...`,
  );
}

export async function buildAppsScript() {
  mkdirSync(distDir, { recursive: true });

  // 1. Bundle server code into a single IIFE + global function wrappers
  const serverResult = await esbuild.build({
    entryPoints: [resolve(__dirname, 'src/main.ts')],
    bundle: true,
    format: 'iife',
    globalName: '__CTN',
    target: 'es2019',
    write: false,
  });

  const serverCode = serverResult.outputFiles[0]?.text ?? '';
  const footer = GLOBAL_FUNCTIONS.map(
    ({ name, params }) => `function ${name}(${params}) { return __CTN.${name}(${params}); }`,
  ).join('\n');

  writeFileSync(resolve(distDir, 'Code.js'), `${serverCode}\n${footer}\n`, 'utf8');

  // 2. Bundle client code (minifySyntax + minifyWhitespace + legalComments: 'none' strips all // comments)
  const clientResult = await esbuild.build({
    entryPoints: [resolve(__dirname, 'src/web/client.ts')],
    bundle: true,
    format: 'iife',
    target: 'es2019',
    minifySyntax: true,
    minifyWhitespace: true,
    legalComments: 'none',
    write: false,
  });

  const clientCode = clientResult.outputFiles[0]?.text ?? '';
  assertNoDoubleSlash(clientCode, 'client JS (<script>)');

  const clientCssRaw = readFileSync(resolve(__dirname, 'src/web/styles.css'), 'utf8');
  const clientCss = clientCssRaw.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  assertNoDoubleSlash(clientCss, 'client CSS (<style>)');

  const htmlTemplate = readFileSync(resolve(__dirname, 'src/web/index.html'), 'utf8');
  const htmlOutput = htmlTemplate
    .replace('/* CLIENT_CSS */', () => clientCss)
    .replace('/* CLIENT_JS */', () => clientCode);

  writeFileSync(resolve(distDir, 'index.html'), htmlOutput, 'utf8');

  // 3. Copy Apps Script manifest
  copyFileSync(resolve(__dirname, 'appsscript.json'), resolve(distDir, 'appsscript.json'));
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  buildAppsScript().catch((err) => {
    console.error('[gas:build] Lỗi build Apps Script:', err);
    process.exit(1);
  });
}
