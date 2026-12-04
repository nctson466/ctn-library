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
      'getCatalogBootstrap',
      'getCatalogChunk',
      'refreshWebCatalog',
      'refreshOverviewAndAuditTags',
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
    expect(html).toContain('savedModal');
    expect(html).toContain('tagModal');
    expect(html).toContain('lightboxModal');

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

  it('executes HtmlService-sanitized dist/index.html in jsdom, renders compact rows, bookmarks, and filters folders/tags', async () => {
    const rawHtml = readFileSync(resolve(distDir, 'index.html'), 'utf8');
    const sanitizedHtml = rawHtml.replace(
      /<script>([\s\S]*?)<\/script>/i,
      (_m, body: string) => `<script>${body.replace(/\/\/.*$/gm, '')}</script>`,
    );

    const mockPayload = JSON.stringify({
      v: 3,
      updatedAt: '2026-12-03 16:00',
      folders: ['02. Nhạc SP - CTN/RUNG CHUÔNG CHÙA', '01. Ảnh giới thiệu CTN'],
      autoTags: ['Nhạc SP - CTN, RUNG CHUÔNG CHÙA', 'Ảnh giới thiệu CTN'],
      rows: [
        ['file123', '01. Rung Chuông Chùa.mp3', 'audio', 0, 0, 'Phật Đản', 4.2, '2026-12-03 15:00'],
        ['img456', '02. Ảnh Lễ Hoa Đăng.jpg', 'image', 1, 1, 'Vu Lan', 3.8, '2026-12-04 08:00'],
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
    await new Promise<void>((resolveTick) => setTimeout(resolveTick, 0));
    expect(getCatalogCalls).toBe(1);
    expect(doc.getElementById('loadingBox')?.classList.contains('hidden')).toBe(true);
    expect(doc.getElementById('errorBox')?.classList.contains('hidden')).toBe(true);

    const rows = doc.querySelectorAll('#resultsList .row-item');
    expect(rows).toHaveLength(2);

    // Image item loads <img> thumbnail; audio item uses crisp SVG without wasted <img> request
    expect(rows[0]?.querySelector('.row-title')?.textContent).toBe('02. Ảnh Lễ Hoa Đăng.jpg');
    expect(rows[0]?.querySelector('.row-thumb img')).not.toBeNull();
    expect(rows[1]?.querySelector('.row-title')?.textContent).toBe('01. Rung Chuông Chùa.mp3');
    expect(rows[1]?.querySelector('.row-thumb img')).toBeNull();

    const openLink = rows[1]?.querySelector('a.btn-primary');
    expect(openLink?.getAttribute('href')).toBe('https://drive.google.com/file/d/file123/view');

    // Toggle bookmark on first row -> Saved badge updates to 1
    const saveBtn = rows[0]?.querySelector('button.btn-save') as HTMLButtonElement | null;
    expect(saveBtn?.getAttribute('aria-pressed')).toBe('false');
    saveBtn?.click();
    expect(doc.getElementById('savedCountBadge')?.textContent).toBe('1');
    expect(doc.getElementById('savedDrawerBtn')?.getAttribute('aria-label')).toContain('1 mục');

    // Click inline folder button on row -> filters down to that folder
    const folderBtn = rows[1]?.querySelector('button.row-folder-btn') as HTMLButtonElement | null;
    folderBtn?.click();
    expect(doc.querySelectorAll('#resultsList .row-item')).toHaveLength(1);
    expect(doc.getElementById('resultCount')?.textContent).toBe('1 kết quả');

    expect(doc.getElementById('footerText')?.textContent).toBe(
      'Danh mục cập nhật lúc 2026-12-03 16:00',
    );
    expect(doc.getElementById('searchInput')?.getAttribute('type')).toBe('text');

    // Reset filter, open Tag modal, filter tag list, press Escape -> modal closes & focus returns
    (doc.getElementById('resetAllBtn') as HTMLButtonElement | null)?.click();
    const openTagBtn = doc.getElementById('openTagModalBtn') as HTMLButtonElement;
    openTagBtn.click();
    expect(doc.getElementById('tagModal')?.classList.contains('hidden')).toBe(false);
    const tagSearch = doc.getElementById('tagSearchInput') as HTMLInputElement;
    tagSearch.value = 'vu lan';
    tagSearch.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    expect(doc.querySelectorAll('#tagModalList .tag-option-btn')).toHaveLength(1);

    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(doc.getElementById('tagModal')?.classList.contains('hidden')).toBe(true);
    expect(doc.activeElement).toBe(openTagBtn);

    // Open Image Lightbox via image row thumbnail button -> shows w1200 preview
    const imgThumbBtn = doc.querySelector(
      '#resultsList .row-thumb-btn',
    ) as HTMLButtonElement | null;
    imgThumbBtn?.click();
    expect(doc.getElementById('lightboxModal')?.classList.contains('hidden')).toBe(false);
    expect(doc.getElementById('lightboxImg')?.getAttribute('src')).toContain('sz=w1200');
    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(doc.getElementById('lightboxModal')?.classList.contains('hidden')).toBe(true);

    // Search input highlights matched Vietnamese prefix with <mark class="hl-mark">
    const searchInputEl = doc.getElementById('searchInput') as HTMLInputElement;
    searchInputEl.value = 'rung chuong';
    searchInputEl.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await new Promise<void>((resolveTick) => setTimeout(resolveTick, 160));
    const marks = doc.querySelectorAll('#resultsList mark.hl-mark');
    expect(marks.length).toBeGreaterThanOrEqual(2);
  });

  it('renders cached IndexedDB snapshot immediately (~0.1s) before server responds, then seamlessly revalidates multi-chunk updates', async () => {
    const rawHtml = readFileSync(resolve(distDir, 'index.html'), 'utf8');

    const cachedRawJson = JSON.stringify({
      v: 3,
      updatedAt: '2026-12-03 08:00',
      folders: ['00. Common'],
      autoTags: ['Common'],
      rows: [['cached_1', '01. Bản lưu trên máy.pdf', 'pdf', 0, 0, '', 1.2, '2026-12-03 08:00']],
    });

    const freshFullJson = JSON.stringify({
      v: 3,
      updatedAt: '2026-12-04 11:30',
      folders: ['00. Common', '02. Nhạc SP'],
      autoTags: ['Common', 'Nhạc SP'],
      rows: [
        ['cached_1', '01. Bản lưu trên máy.pdf', 'pdf', 0, 0, '', 1.2, '2026-12-03 08:00'],
        ['fresh_2', '02. Bài nhạc mới cập nhật.mp3', 'audio', 1, 1, 'Mới', 5.4, '2026-12-04 11:30'],
      ],
    });

    // Split freshFullJson into 3 pieces to exercise getCatalogBootstrap('chunked') + getCatalogChunk(1, 2)
    const p0 = freshFullJson.slice(0, 60);
    const p1 = freshFullJson.slice(60, 140);
    const p2 = freshFullJson.slice(140);

    const idbMemory = new Map<string, unknown>([
      [
        'latest',
        {
          cacheVersion: 'v3_old_cached',
          updatedAt: '2026-12-03 08:00',
          rawJson: cachedRawJson,
          savedAtMs: 1000,
        },
      ],
    ]);

    let resolveBootstrapRpc: ((res: string) => void) | null = null;
    let receivedKnownVersion = '';
    const requestedChunkIndices: number[] = [];

    const dom = new JSDOM(rawHtml, {
      runScripts: 'dangerously',
      url: 'https://example.com/',
      beforeParse(window) {
        (window as unknown as Record<string, unknown>).indexedDB = {
          open() {
            const req: Record<string, unknown> = { result: null, onsuccess: null };
            queueMicrotask(() => {
              req.result = {
                objectStoreNames: { contains: () => true },
                close() {},
                transaction() {
                  const tx: Record<string, unknown> = { oncomplete: null };
                  return Object.assign(tx, {
                    objectStore: () => ({
                      get(k: string) {
                        const gr: Record<string, unknown> = { onsuccess: null };
                        queueMicrotask(() => {
                          gr.result = idbMemory.get(k);
                          if (typeof gr.onsuccess === 'function') (gr.onsuccess as () => void)();
                        });
                        return gr;
                      },
                      put(val: unknown, k: string) {
                        idbMemory.set(k, val);
                        queueMicrotask(() => {
                          if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                        });
                        return {};
                      },
                    }),
                  });
                },
              };
              if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
            });
            return req;
          },
        };

        (window as unknown as Record<string, unknown>).google = {
          script: {
            url: {
              getLocation(cb: (loc: { hash: string }) => void) {
                cb({ hash: '' });
              },
            },
            history: { replace() {} },
            run: {
              withSuccessHandler(onOk: (res: string) => void) {
                return {
                  withFailureHandler() {
                    return {
                      getCatalog() {},
                      getCatalogBootstrap(knownVer: string) {
                        receivedKnownVersion = knownVer;
                        resolveBootstrapRpc = onOk;
                      },
                      getCatalogChunk(_ver: string, idx: number) {
                        requestedChunkIndices.push(idx);
                        onOk(idx === 1 ? p1 : p2);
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
    await new Promise<void>((r) => setTimeout(r, 10));

    // 1. Server has NOT replied yet, yet cached catalog is ALREADY rendered and interactive!
    expect(receivedKnownVersion).toBe('v3_old_cached');
    expect(doc.getElementById('loadingBox')?.classList.contains('hidden')).toBe(true);
    expect(doc.querySelectorAll('#resultsList .row-item')).toHaveLength(1);
    expect(doc.querySelector('#resultsList .row-title')?.textContent).toBe(
      '01. Bản lưu trên máy.pdf',
    );

    // 2. Now server responds in background with a 3-chunk update -> UI hot-swaps to 2 rows & updates IndexedDB
    resolveBootstrapRpc!(
      JSON.stringify({
        status: 'chunked',
        cacheVersion: 'v3_fresh_2',
        updatedAt: '2026-12-04 11:30',
        chunkCount: 3,
        firstChunk: p0,
      }),
    );

    await new Promise<void>((r) => setTimeout(r, 20));
    expect(requestedChunkIndices.sort()).toEqual([1, 2]);
    expect(doc.querySelectorAll('#resultsList .row-item')).toHaveLength(2);
    expect(doc.getElementById('footerText')?.textContent).toBe(
      'Danh mục cập nhật lúc 2026-12-04 11:30',
    );

    const savedSnap = idbMemory.get('latest') as { cacheVersion: string; rawJson: string };
    expect(savedSnap.cacheVersion).toBe('v3_fresh_2');
    expect(savedSnap.rawJson).toBe(freshFullJson);
  });
});
