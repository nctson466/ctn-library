import {
  CTN_PROTECTION_PREFIX,
  SHEET_SPECS,
  SPREADSHEET_ID_PROPERTY,
  findMissingConfigRows,
  reconcileHeaders,
  type SheetTabSpec,
} from './schema';

function ensureHeaders(sheet: GoogleAppsScript.Spreadsheet.Sheet, spec: SheetTabSpec): string[] {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();

  if (lastRow === 0 || lastCol === 0) {
    const headerRow = [...spec.headers];
    sheet.getRange(1, 1, 1, headerRow.length).setValues([headerRow]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return headerRow;
  }

  const rawRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0] ?? [];
  const existingHeaders = rawRow.map((value) => String(value ?? '').trim());
  const diff = reconcileHeaders(existingHeaders, spec.headers);

  if (diff.existingLength === 0) {
    const headerRow = [...spec.headers];
    sheet.getRange(1, 1, 1, headerRow.length).setValues([headerRow]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return headerRow;
  }

  if (diff.missingHeaders.length > 0) {
    const startCol = diff.existingLength + 1;
    sheet
      .getRange(1, startCol, 1, diff.missingHeaders.length)
      .setValues([diff.missingHeaders])
      .setFontWeight('bold');
  }

  if (diff.hasDiff) {
    console.warn(
      `[CTN setupSheet] Tab "${spec.name}" có khác biệt tiêu đề dòng 1:`,
      JSON.stringify({
        missingHeaders: diff.missingHeaders,
        extraHeaders: diff.extraHeaders,
        mismatchedPositions: diff.mismatchedPositions,
      }),
    );
  }

  const finalColCount = diff.existingLength + diff.missingHeaders.length;
  sheet.getRange(1, 1, 1, finalColCount).setFontWeight('bold');
  sheet.setFrozenRows(1);

  return [...existingHeaders.slice(0, diff.existingLength), ...diff.missingHeaders];
}

function ensureDefaultRows(sheet: GoogleAppsScript.Spreadsheet.Sheet, spec: SheetTabSpec): void {
  if (!spec.defaultRows || spec.defaultRows.length === 0) {
    return;
  }
  const lastRow = sheet.getLastRow();
  const existingKeys =
    lastRow > 1
      ? sheet
          .getRange(2, 1, lastRow - 1, 1)
          .getValues()
          .map((row) => String(row[0] ?? '').trim())
      : [];

  const missingRows = findMissingConfigRows(existingKeys, spec.defaultRows);
  if (missingRows.length === 0) {
    return;
  }

  const startRow = Math.max(2, lastRow + 1);
  const values = missingRows.map((row) => [...row]);
  sheet.getRange(startRow, 1, values.length, values[0]?.length ?? 3).setValues(values);
}

function applyProtection(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  spec: SheetTabSpec,
  headers: readonly string[],
): void {
  const description = `${CTN_PROTECTION_PREFIX}${spec.name}`;
  const existingProtections = sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET);
  for (const p of existingProtections) {
    if (p.getDescription() === description) {
      p.remove();
    }
  }

  const protection = sheet.protect().setDescription(description);
  const me = Session.getEffectiveUser();
  protection.addEditor(me);
  protection.removeEditors(protection.getEditors());
  if (protection.canDomainEdit()) {
    protection.setDomainEdit(false);
  }

  if (spec.unprotectedHeader) {
    const colIdx = headers.indexOf(spec.unprotectedHeader);
    if (colIdx >= 0) {
      const maxRows = Math.max(2, sheet.getMaxRows());
      protection.setUnprotectedRanges([sheet.getRange(2, colIdx + 1, maxRows - 1, 1)]);
    } else {
      console.warn(
        `[CTN setupSheet] Không tìm thấy cột "${spec.unprotectedHeader}" trên tab "${spec.name}" để mở khóa chỉnh sửa.`,
      );
    }
  }
}

export function setupSheetImpl(): void {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Không tìm thấy Google Sheet hiện tại. Hãy chạy từ menu CTN trên Sheet.');
  }

  PropertiesService.getScriptProperties().setProperty(SPREADSHEET_ID_PROPERTY, ss.getId());

  for (const spec of SHEET_SPECS) {
    let sheet = ss.getSheetByName(spec.name);
    if (!sheet) {
      sheet = ss.insertSheet(spec.name);
    }
    const headers = ensureHeaders(sheet, spec);
    ensureDefaultRows(sheet, spec);
    applyProtection(sheet, spec, headers);
  }
}
