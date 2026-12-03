import { setupSheetImpl } from './sheet/setup';
import { installHourlyTriggerImpl, runSyncImpl } from './sync/runner';

export function onOpen(): void {
  SpreadsheetApp.getUi()
    .createMenu('CTN')
    .addItem('Tạo cấu trúc Sheet', 'setupSheet')
    .addSeparator()
    .addItem('Đồng bộ ngay', 'syncLibrary')
    .addItem('Đồng bộ và chấp nhận xóa hàng loạt', 'syncLibraryConfirmMassDelete')
    .addSeparator()
    .addItem('Cài lịch đồng bộ hằng giờ', 'installHourlyTrigger')
    .addToUi();
}

export function setupSheet(): void {
  setupSheetImpl();
}

export function syncLibrary(): void {
  runSyncImpl(false, false);
}

export function syncLibraryConfirmMassDelete(): void {
  runSyncImpl(true, false);
}

export function continueSync(): void {
  runSyncImpl(false, true);
}

export function installHourlyTrigger(): void {
  installHourlyTriggerImpl();
}

export function doGet(): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Kho tài nguyên CTN')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
