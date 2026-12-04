import { refreshOverviewSheetImpl } from './sheet/overview';
import { setupSheetImpl } from './sheet/setup';
import { installHourlyTriggerImpl, openCatalogSpreadsheet, runSyncImpl } from './sync/runner';
import {
  getCatalogBootstrapImpl,
  getCatalogChunkImpl,
  getCatalogImpl,
  refreshCatalogCacheImpl,
} from './web/catalog-service';

export function onOpen(): void {
  SpreadsheetApp.getUi()
    .createMenu('CTN')
    .addItem('Tạo cấu trúc Sheet', 'setupSheet')
    .addSeparator()
    .addItem('Đồng bộ ngay', 'syncLibrary')
    .addItem('Đồng bộ và chấp nhận xóa hàng loạt', 'syncLibraryConfirmMassDelete')
    .addItem('Làm mới trang web', 'refreshWebCatalog')
    .addItem('Làm mới Tổng quan & Rà soát Tag', 'refreshOverviewAndAuditTags')
    .addSeparator()
    .addItem('Cài lịch đồng bộ hằng giờ', 'installHourlyTrigger')
    .addToUi();
}

export function setupSheet(): void {
  setupSheetImpl();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) {
    try {
      refreshOverviewSheetImpl(ss);
    } catch (err) {
      console.warn('[CTN setupSheet] Không khởi tạo được nội dung tab Tổng quan:', err);
    }
  }
}

export function syncLibrary(e?: unknown): void {
  const isScheduledTrigger = Boolean(e && typeof e === 'object' && 'triggerUid' in e);
  runSyncImpl(false, false, isScheduledTrigger);
}

export function syncLibraryConfirmMassDelete(): void {
  runSyncImpl(true, false, false);
}

export function continueSync(): void {
  runSyncImpl(false, true, false);
}

export function installHourlyTrigger(): void {
  installHourlyTriggerImpl();
}

export function getCatalog(): string {
  return getCatalogImpl();
}

export function getCatalogBootstrap(knownCacheVersion?: string): string {
  return getCatalogBootstrapImpl(knownCacheVersion);
}

export function getCatalogChunk(cacheVersion: string, index: number): string {
  return getCatalogChunkImpl(cacheVersion, index);
}

export function refreshWebCatalog(): void {
  const total = refreshCatalogCacheImpl();
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    try {
      active.toast(`Đã làm mới dữ liệu trang web (${total} file).`, 'Kho tài nguyên CTN', 6);
    } catch {
      // Ignore if UI is unavailable
    }
  }
}

export function refreshOverviewAndAuditTags(): void {
  const ss = openCatalogSpreadsheet();
  const audit = refreshOverviewSheetImpl(ss);
  try {
    const msg =
      audit.inconsistentGroups.length > 0
        ? `Đã cập nhật tab Tổng quan. Phát hiện ${audit.inconsistentGroups.length} nhóm Tag thêm viết chưa đồng nhất!`
        : `Đã cập nhật tab Tổng quan (${audit.uniqueNormalizedTags} Tag thêm đều đồng nhất).`;
    ss.toast(msg, 'Kho tài nguyên CTN', 8);
  } catch {
    // Ignore if UI is unavailable
  }
}

export function doGet(): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Kho tài nguyên CTN')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
