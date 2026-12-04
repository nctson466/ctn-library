import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../..');
const distDir = resolve(repoRoot, 'apps-script/dist');

function extractTagContent(html: string, tag: 'script' | 'style'): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const match = re.exec(html);
  return match?.[1] ?? '';
}

describe('apps-script build', () => {
  it('builds Code.js with all global entrypoints, index.html, and appsscript.json', () => {
    execFileSync(process.execPath, [resolve(repoRoot, 'apps-script/build.mjs')], {
      cwd: repoRoot,
      stdio: 'pipe',
    });

    const codePath = resolve(distDir, 'Code.js');
    const htmlPath = resolve(distDir, 'index.html');
    const manifestPath = resolve(distDir, 'appsscript.json');

    expect(existsSync(codePath)).toBe(true);
    expect(existsSync(htmlPath)).toBe(true);
    expect(existsSync(manifestPath)).toBe(true);

    const code = readFileSync(codePath, 'utf8');
    const expectedGlobals = [
      'onOpen',
      'setupSheet',
      'doGet',
      'syncLibrary',
      'syncLibraryConfirmMassDelete',
      'continueSync',
      'installHourlyTrigger',
      'getCatalog',
      'refreshWebCatalog',
    ];
    for (const fnName of expectedGlobals) {
      expect(code).toContain(`function ${fnName}(`);
    }

    const html = readFileSync(htmlPath, 'utf8');
    expect(html).toContain('Kho tài nguyên CTN');
    expect(html).not.toContain('/* CLIENT_CSS */');
    expect(html).not.toContain('/* CLIENT_JS */');
    expect(html).toContain('.app-header');
    expect(html).toContain('searchInput');

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      timeZone: string;
      runtimeVersion: string;
      webapp: { executeAs: string; access: string };
      oauthScopes: string[];
    };
    expect(manifest.timeZone).toBe('Asia/Ho_Chi_Minh');
    expect(manifest.runtimeVersion).toBe('V8');
    expect(manifest.webapp).toEqual({ executeAs: 'USER_DEPLOYING', access: 'ANYONE' });
    expect(manifest.oauthScopes).toHaveLength(6);
  });

  it('survives Apps Script HtmlService "//" line-stripping with identical script and valid syntax', () => {
    const html = readFileSync(resolve(distDir, 'index.html'), 'utf8');
    const script = extractTagContent(html, 'script');
    const style = extractTagContent(html, 'style');

    expect(script.length).toBeGreaterThan(100);
    expect(style.length).toBeGreaterThan(100);

    // Simulate HtmlService stripping // to end-of-line everywhere
    const strippedScript = script.replace(/\/\/.*$/gm, '');
    const strippedStyle = style.replace(/\/\/.*$/gm, '');

    expect(strippedScript).toBe(script);
    expect(strippedStyle).toBe(style);

    // Must parse cleanly as valid JavaScript
    expect(() => new Function(strippedScript)).not.toThrow();
  });

  it('executes HtmlService-sanitized dist/index.html in jsdom, calls getCatalog, and renders result cards', async () => {
    const rawHtml = readFileSync(resolve(distDir, 'index.html'), 'utf8');
    const sanitizedHtml = rawHtml.replace(
      /<script>([\s\S]*?)<\/script>/i,
      (_m, body: string) => `<script>${body.replace(/\/\/.*$/gm, '')}</script>`,
    );

    const mockPayload = JSON.stringify({
      v: 1,
      updatedAt: '2026-12-03 16:00',
      rows: [
        [
          'file123',
          '01. Rung Chuông Chùa.mp3',
          'audio',
          '02. Nhạc SP - CTN/RUNG CHUÔNG CHÙA',
          'Nhạc SP - CTN, RUNG CHUÔNG CHÙA',
          'Phật Đản',
          4.2,
        ],
      ],
    });

    let getCatalogCalls = 0;

    const dom = new JSDOM(sanitizedHtml, {
      runScripts: 'dangerously',
      url: 'https://example.com/',
      beforeParse(window) {
        (window as unknown as Record<string, unknown>).google = {
          script: {
            url: {
              getLocation(cb: (loc: { hash: string }) => void) {
                cb({ hash: '' });
              },
            },
            history: {
              replace() {},
            },
            run: {
              withSuccessHandler(onOk: (res: string) => void) {
                return {
                  withFailureHandler() {
                    return {
                      getCatalog() {
                        getCatalogCalls++;
                        onOk(mockPayload);
                      },
                    };
                  },
                };
              },
            },
          },
        };
      },
    });

    const doc = dom.window.document;
    // Allow JSDOM's queued DOMContentLoaded handler to execute
    await new Promise<void>((resolveTick) => setTimeout(resolveTick, 0));
    expect(getCatalogCalls).toBe(1);
    expect(doc.getElementById('loadingBox')?.classList.contains('hidden')).toBe(true);
    expect(doc.getElementById('errorBox')?.classList.contains('hidden')).toBe(true);

    const cards = doc.querySelectorAll('#resultsList .card');
    expect(cards).toHaveLength(1);
    expect(cards[0]?.querySelector('.card-title')?.textContent).toBe('01. Rung Chuông Chùa.mp3');
    const openLink = cards[0]?.querySelector('a.btn-primary');
    expect(openLink?.getAttribute('href')).toBe('https://drive.google.com/file/d/file123/view');
    expect(doc.getElementById('footerText')?.textContent).toBe(
      'Danh mục cập nhật lúc 2026-12-03 16:00',
    );
    // Search input uses type="text" so browser does not render a duplicate native clear button
    expect(doc.getElementById('searchInput')?.getAttribute('type')).toBe('text');
  });
});
