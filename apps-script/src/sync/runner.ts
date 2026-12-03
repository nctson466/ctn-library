import {
  CATALOG_TEXT_HEADERS,
  DUPLICATES_TEXT_HEADERS,
  HIDDEN_SCAN_SHEET,
  SCAN_COL_COUNT,
  SHEET_NAMES,
  SHEET_SPECS,
  SPREADSHEET_ID_PROPERTY,
} from '../sheet/schema';
import { applySheetProtection, applyTextFormatting, ensureSheetHeaders } from '../sheet/setup';
import { refreshCatalogCacheImpl } from '../web/catalog-service';
import { listFolderChildren, verifyRootFolder } from './drive-client';
import { buildDuplicateRows, duplicateRowsToSheetValues } from './duplicates';
import { mergeCatalog } from './merge';
import {
  deserializeQueueRows,
  deserializeScanFiles,
  isValidScanBoundary,
  serializeScanBatch,
} from './scan-sheet';
import { runScanStep } from './scanner';
import {
  RUN_BUDGET_MS,
  SYNC_STATE_PROPERTY,
  SyncConfigError,
  classifyRetryOutcome,
  decideStart,
  formatVietnamTime,
  shouldDeferMerge,
} from './state';
import type { QueueEntry, ScannedFile, SyncConfig, SyncLogEntry, SyncState } from './types';

function showToast(ss: GoogleAppsScript.Spreadsheet.Spreadsheet, message: string): void {
  try {
    ss.toast(message, 'Kho tài nguyên CTN', 8);
  } catch {
    // No active UI in time-based trigger context; ignore safely.
  }
}

function openCatalogSpreadsheet(): GoogleAppsScript.Spreadsheet.Spreadsheet {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    PropertiesService.getScriptProperties().setProperty(SPREADSHEET_ID_PROPERTY, active.getId());
    return active;
  }
  const savedId = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_ID_PROPERTY);
  if (savedId) {
    return SpreadsheetApp.openById(savedId);
  }
  throw new SyncConfigError(
    'Chưa lưu ID Google Sheet. Hãy mở Sheet và chạy "CTN → Tạo cấu trúc Sheet" trước.',
  );
}

function readSyncConfig(ss: GoogleAppsScript.Spreadsheet.Spreadsheet): SyncConfig {
  const configSheet = ss.getSheetByName(SHEET_NAMES.CONFIG);
  if (!configSheet) {
    throw new SyncConfigError(
      'Chưa có tab Cấu hình. Hãy chạy "CTN → Tạo cấu trúc Sheet" trước khi đồng bộ.',
    );
  }

  const lastRow = configSheet.getLastRow();
  const map = new Map<string, string>();
  if (lastRow > 1) {
    const rows = configSheet.getRange(2, 1, lastRow - 1, 2).getValues();
    for (const row of rows) {
      const key = String(row[0] ?? '').trim();
      if (key) {
        map.set(key, String(row[1] ?? '').trim());
      }
    }
  }

  const rootFolderId = map.get('ROOT_FOLDER_ID') ?? '';
  const percentNum = Number(map.get('DELETE_THRESHOLD_PERCENT'));
  const countNum = Number(map.get('DELETE_THRESHOLD_COUNT'));
  const alertEmailRaw = map.get('ALERT_EMAIL') ?? '';
  const ownerEmail = Session.getEffectiveUser().getEmail() || '';

  return {
    rootFolderId,
    deleteThresholdPercent: Number.isFinite(percentNum) && percentNum > 0 ? percentNum : 20,
    deleteThresholdCount: Number.isFinite(countNum) && countNum > 0 ? countNum : 200,
    alertEmail: alertEmailRaw || ownerEmail,
  };
}

function getOrCreateScanSheet(
  ss: GoogleAppsScript.Spreadsheet.Spreadsheet,
): GoogleAppsScript.Spreadsheet.Sheet {
  let sheet = ss.getSheetByName(HIDDEN_SCAN_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(HIDDEN_SCAN_SHEET);
    sheet.hideSheet();
  } else if (!sheet.isSheetHidden()) {
    sheet.hideSheet();
  }
  return sheet;
}

function clearScanSheet(ss: GoogleAppsScript.Spreadsheet.Spreadsheet): void {
  const sheet = ss.getSheetByName(HIDDEN_SCAN_SHEET);
  if (sheet) {
    sheet.clearContents();
  }
}

function loadSyncState(): SyncState | null {
  const raw = PropertiesService.getScriptProperties().getProperty(SYNC_STATE_PROPERTY);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as SyncState;
  } catch {
    return null;
  }
}

function saveSyncState(state: SyncState): void {
  PropertiesService.getScriptProperties().setProperty(SYNC_STATE_PROPERTY, JSON.stringify(state));
}

function clearSyncState(): void {
  PropertiesService.getScriptProperties().deleteProperty(SYNC_STATE_PROPERTY);
}

function deleteContinueTriggers(): void {
  const triggers = ScriptApp.getProjectTriggers();
  for (const trigger of triggers) {
    if (trigger.getHandlerFunction() === 'continueSync') {
      ScriptApp.deleteTrigger(trigger);
    }
  }
}

function scheduleContinueTrigger(): void {
  deleteContinueTriggers();
  ScriptApp.newTrigger('continueSync').timeBased().after(60_000).create();
}

function appendLogEntry(ss: GoogleAppsScript.Spreadsheet.Spreadsheet, entry: SyncLogEntry): void {
  const logSpec = SHEET_SPECS.find((s) => s.name === SHEET_NAMES.LOG)!;
  let sheet = ss.getSheetByName(SHEET_NAMES.LOG);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAMES.LOG);
  }
  ensureSheetHeaders(sheet, logSpec);

  const nextRow = Math.max(2, sheet.getLastRow() + 1);
  sheet
    .getRange(nextRow, 1, 1, 8)
    .setValues([
      [
        entry.startedAt,
        entry.finishedAt,
        entry.foldersScanned,
        entry.added,
        entry.updated,
        entry.markedDeleted,
        entry.warning,
        entry.note,
      ],
    ]);
}

function sendAlertEmail(recipient: string, subject: string, body: string): void {
  if (!recipient) {
    console.warn('[CTN sync] Không có email người nhận để gửi cảnh báo:', subject);
    return;
  }
  try {
    MailApp.sendEmail(recipient, subject, body);
  } catch (err) {
    console.error('[CTN sync] Không gửi được email cảnh báo:', err);
  }
}

function writeScanProgress(
  scanSheet: GoogleAppsScript.Spreadsheet.Sheet,
  fileRowCountBefore: number,
  collectedFiles: readonly ScannedFile[],
  remainingQueue: readonly QueueEntry[],
): void {
  const batch = serializeScanBatch(collectedFiles, remainingQueue);
  const startRow = fileRowCountBefore + 1;
  const previousLastRow = scanSheet.getLastRow();

  if (batch.length > 0) {
    const targetRange = scanSheet.getRange(startRow, 1, batch.length, SCAN_COL_COUNT);
    targetRange.setNumberFormat('@');
    targetRange.setValues(batch);
  }

  const newLastRow = fileRowCountBefore + batch.length;
  if (previousLastRow > newLastRow) {
    scanSheet
      .getRange(newLastRow + 1, 1, previousLastRow - newLastRow, SCAN_COL_COUNT)
      .clearContent();
  }

  // Flush _scan before updating SYNC_STATE.fileRowCount so state never runs ahead of sheet data.
  SpreadsheetApp.flush();
}

function readAllScannedFiles(
  scanSheet: GoogleAppsScript.Spreadsheet.Sheet,
  fileRowCount: number,
): ScannedFile[] {
  if (fileRowCount <= 0) {
    return [];
  }
  const rows = scanSheet.getRange(1, 1, fileRowCount, SCAN_COL_COUNT).getValues();
  return deserializeScanFiles(rows);
}

function executeMergePhase(
  ss: GoogleAppsScript.Spreadsheet.Spreadsheet,
  scanSheet: GoogleAppsScript.Spreadsheet.Sheet,
  state: SyncState,
  config: SyncConfig,
  turnStartMs: number,
): void {
  const catalogSpec = SHEET_SPECS.find((s) => s.name === SHEET_NAMES.CATALOG)!;
  const dupSpec = SHEET_SPECS.find((s) => s.name === SHEET_NAMES.DUPLICATES)!;

  let catalogSheet = ss.getSheetByName(SHEET_NAMES.CATALOG);
  if (!catalogSheet) {
    catalogSheet = ss.insertSheet(SHEET_NAMES.CATALOG);
  }
  const headers = ensureSheetHeaders(catalogSheet, catalogSpec);

  const lastRow = catalogSheet.getLastRow();
  const existingRows =
    lastRow > 1 ? catalogSheet.getRange(2, 1, lastRow - 1, headers.length).getValues() : [];

  const scannedFiles = readAllScannedFiles(scanSheet, state.fileRowCount);
  const finishedAtStr = formatVietnamTime(new Date());

  const mergeResult = mergeCatalog(headers, existingRows, scannedFiles, {
    scanTimeStr: finishedAtStr,
    deleteThresholdPercent: config.deleteThresholdPercent,
    deleteThresholdCount: config.deleteThresholdCount,
    confirmMassDelete: state.confirmMassDelete,
  });

  const finalRowCount = 1 + existingRows.length + mergeResult.appendedRows.length;

  // Format plain text columns BEFORE writing to prevent Sheets from coercing names/MD5/formulas.
  applyTextFormatting(catalogSheet, headers, CATALOG_TEXT_HEADERS, finalRowCount);

  if (existingRows.length > 0) {
    const leftCount = mergeResult.manualTagColIndex;
    if (leftCount > 0) {
      catalogSheet.getRange(2, 1, existingRows.length, leftCount).setValues(mergeResult.leftBlock);
    }
    const rightStartCol = mergeResult.manualTagColIndex + 2; // 1-based column after Tag thêm
    const rightCount = headers.length - mergeResult.manualTagColIndex - 1;
    if (rightCount > 0) {
      catalogSheet
        .getRange(2, rightStartCol, existingRows.length, rightCount)
        .setValues(mergeResult.rightBlock);
    }
  }

  if (mergeResult.appendedRows.length > 0) {
    const appendStartRow = existingRows.length + 2;
    catalogSheet
      .getRange(appendStartRow, 1, mergeResult.appendedRows.length, headers.length)
      .setValues(mergeResult.appendedRows);
  }

  // Re-apply plain text formatting and unprotected "Tag thêm" range up to the latest row count.
  applyTextFormatting(catalogSheet, headers, CATALOG_TEXT_HEADERS, finalRowCount);
  applySheetProtection(catalogSheet, catalogSpec, headers, finalRowCount);

  // Update Duplicates tab
  let dupSheet = ss.getSheetByName(SHEET_NAMES.DUPLICATES);
  if (!dupSheet) {
    dupSheet = ss.insertSheet(SHEET_NAMES.DUPLICATES);
  }
  const dupHeaders = ensureSheetHeaders(dupSheet, dupSpec);
  const duplicateRows = buildDuplicateRows(mergeResult.activeFiles);
  const dupValues = duplicateRowsToSheetValues(duplicateRows);
  const dupLastRow = dupSheet.getLastRow();
  if (dupLastRow > 1) {
    dupSheet.getRange(2, 1, dupLastRow - 1, dupHeaders.length).clearContent();
  }
  const dupTotalRows = Math.max(2, 1 + dupValues.length);
  applyTextFormatting(dupSheet, dupHeaders, DUPLICATES_TEXT_HEADERS, dupTotalRows);
  if (dupValues.length > 0) {
    dupSheet.getRange(2, 1, dupValues.length, dupValues[0]!.length).setValues(dupValues);
  }
  applyTextFormatting(dupSheet, dupHeaders, DUPLICATES_TEXT_HEADERS, dupTotalRows);

  const totalElapsedSec = Math.round((state.elapsedMs + (Date.now() - turnStartMs)) / 1000);
  const note = `Thời gian: ${totalElapsedSec}s | Lượt: ${state.turns} | Đã quét: ${scannedFiles.length} file`;

  appendLogEntry(ss, {
    startedAt: state.startedAtStr,
    finishedAt: finishedAtStr,
    foldersScanned: state.foldersScanned,
    added: mergeResult.stats.added,
    updated: mergeResult.stats.updated,
    markedDeleted: mergeResult.stats.markedDeleted,
    warning: mergeResult.warning,
    note,
  });

  if (mergeResult.massDeleteBlocked) {
    sendAlertEmail(
      config.alertEmail,
      '[CTN – Danh mục] Cảnh báo chặn xóa hàng loạt khi đồng bộ Drive',
      `${mergeResult.warning}\n\nChi tiết lượt đồng bộ:\n- Bắt đầu: ${state.startedAtStr}\n- Kết thúc: ${finishedAtStr}\n- ${note}`,
    );
  }

  clearScanSheet(ss);
  clearSyncState();
  deleteContinueTriggers();

  // Warm web catalog cache immediately after merge (including when no rows changed,
  // so manual "Tag thêm" edits propagate within the hourly sync cycle).
  try {
    refreshCatalogCacheImpl(ss);
  } catch (err) {
    console.warn('[CTN sync] Không làm nóng được cache trang web (không ảnh hưởng đồng bộ):', err);
  }

  showToast(
    ss,
    `Đã đồng bộ: +${mergeResult.stats.added} thêm, ${mergeResult.stats.updated} sửa, ${mergeResult.stats.markedDeleted} đánh dấu xóa`,
  );
}

export function runSyncImpl(confirmMassDelete: boolean, isContinuation: boolean): void {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) {
      showToast(active, 'Đang có lượt đồng bộ khác chạy, vui lòng chờ.');
    }
    return;
  }

  const turnStartMs = Date.now();
  let ss: GoogleAppsScript.Spreadsheet.Spreadsheet | null = null;
  let config: SyncConfig | null = null;
  let state: SyncState | null = null;
  let startedFresh = false;

  try {
    if (isContinuation) {
      deleteContinueTriggers();
    }

    ss = openCatalogSpreadsheet();
    config = readSyncConfig(ss);
    const scanSheet = getOrCreateScanSheet(ss);

    const existingState = loadSyncState();
    const decision = decideStart(existingState, turnStartMs);

    if (decision === 'restartStale' && existingState) {
      appendLogEntry(ss, {
        startedAt: existingState.startedAtStr,
        finishedAt: formatVietnamTime(new Date()),
        foldersScanned: existingState.foldersScanned,
        added: 0,
        updated: 0,
        markedDeleted: 0,
        warning: 'Lượt đồng bộ trước bị kẹt quá 6 giờ, đã dọn dữ liệu tạm và bắt đầu lại.',
        note: `Thời gian: ${Math.round(existingState.elapsedMs / 1000)}s | Lượt: ${existingState.turns} | Đã quét: ${existingState.fileRowCount} file`,
      });
      clearScanSheet(ss);
      clearSyncState();
    } else if (decision === 'resume' && existingState) {
      const boundaryRowIdx = existingState.fileRowCount + 1;
      const lastScanRow = scanSheet.getLastRow();
      const firstTailRow =
        lastScanRow >= boundaryRowIdx
          ? scanSheet.getRange(boundaryRowIdx, 1, 1, SCAN_COL_COUNT).getValues()[0]
          : undefined;

      if (!isValidScanBoundary(firstTailRow)) {
        appendLogEntry(ss, {
          startedAt: existingState.startedAtStr,
          finishedAt: formatVietnamTime(new Date()),
          foldersScanned: existingState.foldersScanned,
          added: 0,
          updated: 0,
          markedDeleted: 0,
          warning: 'Dữ liệu tạm _scan không khớp trạng thái lưu, đã dọn và bắt đầu lại.',
          note: `Lượt: ${existingState.turns} | fileRowCount: ${existingState.fileRowCount}`,
        });
        clearScanSheet(ss);
        clearSyncState();
      } else {
        state = {
          ...existingState,
          confirmMassDelete: existingState.confirmMassDelete || confirmMassDelete,
          turns: existingState.turns + 1,
          updatedAtMs: turnStartMs,
        };
      }
    }

    if (!state) {
      verifyRootFolder(config.rootFolderId);
      clearScanSheet(ss);
      startedFresh = true;
      state = {
        runId: `run_${turnStartMs}`,
        startedAtMs: turnStartMs,
        startedAtStr: formatVietnamTime(new Date(turnStartMs)),
        updatedAtMs: turnStartMs,
        phase: 'scan',
        confirmMassDelete,
        foldersScanned: 0,
        fileRowCount: 0,
        errorCount: 0,
        elapsedMs: 0,
        turns: 1,
      };
    }

    if (state.phase === 'scan') {
      let queue: QueueEntry[];
      if (startedFresh) {
        queue = [{ folderId: config.rootFolderId, folderPath: '', pageToken: '' }];
      } else {
        const tailStart = state.fileRowCount + 1;
        const lastScanRow = scanSheet.getLastRow();
        const tailRows =
          lastScanRow >= tailStart
            ? scanSheet
                .getRange(tailStart, 1, lastScanRow - tailStart + 1, SCAN_COL_COUNT)
                .getValues()
            : [];
        queue = deserializeQueueRows(tailRows);
      }

      const step = runScanStep(
        queue,
        listFolderChildren,
        () => Date.now() - turnStartMs >= RUN_BUDGET_MS,
      );

      writeScanProgress(scanSheet, state.fileRowCount, step.collectedFiles, step.remainingQueue);

      state.fileRowCount += step.collectedFiles.length;
      state.foldersScanned += step.foldersScannedDelta;
      state.errorCount = 0;
      state.updatedAtMs = Date.now();

      if (!step.done) {
        state.elapsedMs += Date.now() - turnStartMs;
        saveSyncState(state);
        scheduleContinueTrigger();
        showToast(
          ss,
          `Đang quét kho (đã thu ${state.fileRowCount} file), sẽ tự chạy tiếp sau 1 phút...`,
        );
        return;
      }

      state.phase = 'merge';
      if (shouldDeferMerge(Date.now() - turnStartMs)) {
        state.elapsedMs += Date.now() - turnStartMs;
        saveSyncState(state);
        scheduleContinueTrigger();
        showToast(
          ss,
          `Đã quét xong ${state.fileRowCount} file, sẽ tự gộp vào Danh mục sau 1 phút...`,
        );
        return;
      }
    }

    executeMergePhase(ss, scanSheet, state, config, turnStartMs);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[CTN sync] Lỗi đồng bộ:', err);

    if (ss) {
      if (err instanceof SyncConfigError) {
        if (startedFresh) {
          clearSyncState();
        }
        appendLogEntry(ss, {
          startedAt: state?.startedAtStr ?? formatVietnamTime(new Date(turnStartMs)),
          finishedAt: formatVietnamTime(new Date()),
          foldersScanned: state?.foldersScanned ?? 0,
          added: 0,
          updated: 0,
          markedDeleted: 0,
          warning: `Lỗi cấu hình/quyền Drive: ${message}`,
          note: `Lượt: ${state?.turns ?? 1}`,
        });
        showToast(ss, `Lỗi đồng bộ: ${message}`);
        return;
      }

      // Transient API error: keep _scan intact, increment errorCount, retry up to 3 turns.
      if (state) {
        state.errorCount += 1;
        state.elapsedMs += Date.now() - turnStartMs;
        state.updatedAtMs = Date.now();

        const outcome = classifyRetryOutcome(state.errorCount);
        const totalSec = Math.round(state.elapsedMs / 1000);
        const note = `Thời gian: ${totalSec}s | Lượt: ${state.turns} | Đã quét: ${state.fileRowCount} file`;

        if (outcome === 'retry') {
          saveSyncState(state);
          scheduleContinueTrigger();
          appendLogEntry(ss, {
            startedAt: state.startedAtStr,
            finishedAt: formatVietnamTime(new Date()),
            foldersScanned: state.foldersScanned,
            added: 0,
            updated: 0,
            markedDeleted: 0,
            warning: `Lỗi tạm thời (${state.errorCount}/3), sẽ tự thử lại sau 1 phút: ${message}`,
            note,
          });
          showToast(ss, `Lỗi tạm thời (${state.errorCount}/3), sẽ tự chạy tiếp sau 1 phút.`);
        } else {
          clearScanSheet(ss);
          clearSyncState();
          deleteContinueTriggers();
          const abortWarning = `Hủy lượt đồng bộ sau ${state.errorCount} lần lỗi liên tiếp (không thay đổi Danh mục): ${message}`;
          appendLogEntry(ss, {
            startedAt: state.startedAtStr,
            finishedAt: formatVietnamTime(new Date()),
            foldersScanned: state.foldersScanned,
            added: 0,
            updated: 0,
            markedDeleted: 0,
            warning: abortWarning,
            note,
          });
          if (config) {
            sendAlertEmail(
              config.alertEmail,
              '[CTN – Danh mục] Lỗi đồng bộ Google Drive',
              `${abortWarning}\n\n${note}`,
            );
          }
          showToast(ss, 'Đồng bộ thất bại sau 3 lần thử, xem chi tiết trong tab Nhật ký.');
        }
        return;
      }
    }

    throw err;
  } finally {
    lock.releaseLock();
  }
}

export function installHourlyTriggerImpl(): void {
  const existing = ScriptApp.getProjectTriggers().some(
    (t) => t.getHandlerFunction() === 'syncLibrary',
  );
  const active = SpreadsheetApp.getActiveSpreadsheet();

  if (existing) {
    if (active) {
      showToast(active, 'Lịch đồng bộ hằng giờ đã được cài trước đó.');
    }
    return;
  }

  ScriptApp.newTrigger('syncLibrary').timeBased().everyHours(1).create();
  if (active) {
    showToast(active, 'Đã cài lịch đồng bộ tự động mỗi giờ.');
  }
}
