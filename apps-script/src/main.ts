import { setupSheetImpl } from './sheet/setup';

export function onOpen(): void {
  SpreadsheetApp.getUi().createMenu('CTN').addItem('Tạo cấu trúc Sheet', 'setupSheet').addToUi();
}

export function setupSheet(): void {
  setupSheetImpl();
}

export function doGet(): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Kho tài nguyên CTN')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
