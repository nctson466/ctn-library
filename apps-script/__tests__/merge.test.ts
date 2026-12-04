import { describe, expect, it } from 'vitest';
import { CATALOG_HEADERS, ITEM_STATUS } from '../src/sheet/schema';
import {
  buildDriveViewLink,
  isCatalogUnchanged,
  mergeCatalog,
  splitCatalogColumns,
} from '../src/sync/merge';
import type { ScannedFile } from '../src/sync/types';

function makeFile(overrides: Partial<ScannedFile> = {}): ScannedFile {
  return {
    id: 'id-1',
    name: '01. Kinh Hòa Bình.mp3',
    kind: 'audio',
    folder: '00. Common',
    autoTags: 'Common',
    sizeBytes: 2 * 1024 * 1024,
    md5: 'abc123',
    modifiedTime: '2026-12-03 09:00',
    ...overrides,
  };
}

function makeExistingRow(file: ScannedFile, manualTag = '', status: string = ITEM_STATUS.ACTIVE) {
  return [
    file.id,
    file.name,
    file.kind,
    file.folder,
    file.autoTags,
    manualTag,
    2,
    file.md5,
    file.modifiedTime,
    status,
    '2026-12-03 08:00',
    buildDriveViewLink(file.id),
  ];
}

describe('mergeCatalog', () => {
  it('adds new files, updates changed metadata, marks missing as deleted, restores reappearing, and NEVER touches Tag thêm', () => {
    const fKeep = makeFile({ id: 'id-1', name: 'A.mp3' });
    const fUpdate = makeFile({ id: 'id-2', name: 'B.mp3', folder: 'Old', autoTags: 'Old' });
    const fDelete = makeFile({ id: 'id-3', name: 'C.mp3' });
    const fRestore = makeFile({ id: 'id-4', name: 'D.mp3' });
    const fStay1 = makeFile({ id: 'id-5', name: 'E.mp3' });
    const fStay2 = makeFile({ id: 'id-6', name: 'F.mp3' });
    const fStay3 = makeFile({ id: 'id-7', name: 'G.mp3' });
    const fNew = makeFile({ id: 'id-8', name: 'H.mp3' });

    const existingRows = [
      makeExistingRow(fKeep, 'tag-tay-1'),
      makeExistingRow(fUpdate, 'tag-tay-2'),
      makeExistingRow(fDelete, 'tag-tay-3'),
      makeExistingRow(fRestore, 'tag-tay-4', ITEM_STATUS.DELETED),
      makeExistingRow(fStay1, 'tag-tay-5'),
      makeExistingRow(fStay2, ''),
      makeExistingRow(fStay3, ''),
    ];

    const scanned: ScannedFile[] = [
      fKeep,
      makeFile({ id: 'id-2', name: 'B.mp3', folder: 'New Folder', autoTags: 'New Folder' }),
      fRestore,
      fStay1,
      fStay2,
      fStay3,
      fNew,
    ];

    const result = mergeCatalog(CATALOG_HEADERS, existingRows, scanned, {
      scanTimeStr: '2026-12-03 10:00',
      deleteThresholdPercent: 20,
      deleteThresholdCount: 200,
      confirmMassDelete: false,
    });

    expect(result.massDeleteBlocked).toBe(false);
    expect(result.warning).toBe('');
    expect(result.stats.added).toBe(1);
    expect(result.stats.updated).toBe(2); // fUpdate metadata + fRestore status change
    expect(result.stats.markedDeleted).toBe(1); // fDelete (1/6 = 16.7% <= 20%)
    expect(result.stats.restored).toBe(1);

    // Verify 2-block split never contains column 5 ("Tag thêm")
    const split = splitCatalogColumns(CATALOG_HEADERS);
    expect(result.manualTagColIndex).toBe(5);
    expect(result.leftBlock[0]).toHaveLength(split.leftCount); // 5 cols
    expect(result.rightBlock[0]).toHaveLength(split.rightCount); // 6 cols

    // Simulate applying leftBlock + rightBlock onto a sheet where user edited Tag thêm
    const simulatedSheet = existingRows.map((row, idx) => [
      ...result.leftBlock[idx]!,
      row[5], // untouched manual tag column
      ...result.rightBlock[idx]!,
    ]);

    expect(simulatedSheet[0]?.[5]).toBe('tag-tay-1');
    expect(simulatedSheet[1]?.[5]).toBe('tag-tay-2');
    expect(simulatedSheet[1]?.[4]).toBe('New Folder');
    expect(simulatedSheet[2]?.[5]).toBe('tag-tay-3');
    expect(simulatedSheet[2]?.[9]).toBe(ITEM_STATUS.DELETED);
    expect(simulatedSheet[3]?.[5]).toBe('tag-tay-4');
    expect(simulatedSheet[3]?.[9]).toBe(ITEM_STATUS.ACTIVE);

    // Appended row has empty Tag thêm
    expect(result.appendedRows).toHaveLength(1);
    expect(result.appendedRows[0]?.[0]).toBe('id-8');
    expect(result.appendedRows[0]?.[5]).toBe('');
  });

  it('blocks mass deletion when missing > 20% while still adding/updating other files', () => {
    const existingRows = [1, 2, 3, 4, 5].map((i) =>
      makeExistingRow(makeFile({ id: `id-${i}`, name: `file-${i}.mp3` })),
    );
    // 2 out of 5 missing = 40% > 20%, plus 1 new file added
    const scanned = [
      makeFile({ id: 'id-1', name: 'file-1-renamed.mp3' }),
      makeFile({ id: 'id-2', name: 'file-2.mp3' }),
      makeFile({ id: 'id-3', name: 'file-3.mp3' }),
      makeFile({ id: 'id-new', name: 'new.mp3' }),
    ];

    const blocked = mergeCatalog(CATALOG_HEADERS, existingRows, scanned, {
      scanTimeStr: '2026-12-03 10:00',
      deleteThresholdPercent: 20,
      deleteThresholdCount: 200,
      confirmMassDelete: false,
    });

    expect(blocked.massDeleteBlocked).toBe(true);
    expect(blocked.warning).toContain('CHẶN XÓA HÀNG LOẠT');
    expect(blocked.stats.markedDeleted).toBe(0);
    expect(blocked.stats.added).toBe(1);
    expect(blocked.stats.updated).toBe(1);
    // Missing rows stay "Đang có" (rightBlock col index 3 = Trạng thái)
    expect(blocked.rightBlock[3]?.[3]).toBe(ITEM_STATUS.ACTIVE);
    expect(blocked.rightBlock[4]?.[3]).toBe(ITEM_STATUS.ACTIVE);

    // Confirming mass delete allows marking them as "Đã xóa"
    const confirmed = mergeCatalog(CATALOG_HEADERS, existingRows, scanned, {
      scanTimeStr: '2026-12-03 10:00',
      deleteThresholdPercent: 20,
      deleteThresholdCount: 200,
      confirmMassDelete: true,
    });
    expect(confirmed.massDeleteBlocked).toBe(false);
    expect(confirmed.stats.markedDeleted).toBe(2);
    expect(confirmed.rightBlock[3]?.[3]).toBe(ITEM_STATUS.DELETED);
  });

  it('blocks mass deletion when missing > 200 files even if below 20%', () => {
    const existingRows = Array.from({ length: 1500 }, (_, i) =>
      makeExistingRow(makeFile({ id: `id-${i}`, name: `f-${i}.mp3` })),
    );
    // 201 missing out of 1500 = 13.4% (< 20%) but > 200 files
    const scanned = Array.from({ length: 1299 }, (_, i) =>
      makeFile({ id: `id-${i}`, name: `f-${i}.mp3` }),
    );

    const result = mergeCatalog(CATALOG_HEADERS, existingRows, scanned, {
      scanTimeStr: '2026-12-03 10:00',
      deleteThresholdPercent: 20,
      deleteThresholdCount: 200,
      confirmMassDelete: false,
    });

    expect(result.massDeleteBlocked).toBe(true);
    expect(result.stats.markedDeleted).toBe(0);
  });

  it('escapes formula-prefixed names (=, +, -, @) and preserves numeric-like names & MD5 verbatim', () => {
    const dangerousNames = ['001', '1-2', '=abc', '=test.txt', '+84912345678', '- bài 1', '@abc'];
    const numericMd5 = '12345678901234567890123456789012';
    const scanned = dangerousNames.map((name, idx) =>
      makeFile({
        id: `danger-${idx}`,
        name,
        md5: numericMd5,
      }),
    );

    const result = mergeCatalog(CATALOG_HEADERS, [], scanned, {
      scanTimeStr: '2026-12-03 10:00',
      deleteThresholdPercent: 20,
      deleteThresholdCount: 200,
      confirmMassDelete: false,
    });

    expect(result.appendedRows.map((r) => r[1])).toEqual([
      '001',
      '1-2',
      "'=abc",
      "'=test.txt",
      "'+84912345678",
      "'- bài 1",
      "'@abc",
    ]);
    for (const row of result.appendedRows) {
      expect(typeof row[1]).toBe('string');
      expect(row[7]).toBe(numericMd5);
      expect(typeof row[7]).toBe('string');
    }
  });

  it('repairs #NAME? formula error row back to escaped =test.txt and converts Date objects in Sửa lần cuối to yyyy-MM-dd HH:mm', () => {
    const formulaFile = makeFile({
      id: 'id-formula',
      name: '=test.txt',
      modifiedTime: '2026-12-03 15:22',
    });
    const deletedFile = makeFile({
      id: 'id-deleted',
      name: '001',
      modifiedTime: '2026-12-03 15:22',
    });
    const jsDate = new Date('2026-12-03T08:22:00.000Z'); // 15:22 UTC+7

    const existingRows = [
      // Previously broken #NAME? row
      [
        'id-formula',
        '#NAME?',
        'audio',
        '00. Common',
        'Common',
        '',
        2,
        'abc123',
        jsDate,
        ITEM_STATUS.ACTIVE,
        jsDate,
        buildDriveViewLink('id-formula'),
      ],
      // Deleted row whose Sửa lần cuối was read as JS Date object
      [
        'id-deleted',
        '001',
        'audio',
        '00. Common',
        'Common',
        '',
        2,
        'abc123',
        jsDate,
        ITEM_STATUS.DELETED,
        'Thu Dec 03 2026 15:22:00 GMT+0700 (Giờ Đông Dương)',
        buildDriveViewLink('id-deleted'),
      ],
    ];

    const result = mergeCatalog(CATALOG_HEADERS, existingRows, [formulaFile], {
      scanTimeStr: '2026-12-03 16:00',
      deleteThresholdPercent: 20,
      deleteThresholdCount: 200,
      confirmMassDelete: false,
    });

    // #NAME? row is counted as updated and overwritten with "'=test.txt"
    expect(result.stats.updated).toBe(1);
    expect(result.leftBlock[0]?.[1]).toBe("'=test.txt");
    // Deleted row's Sửa lần cuối & Lần quét are repaired to yyyy-MM-dd HH:mm (never JS Date.toString)
    // rightBlock indices: 0=Kích thước, 1=MD5, 2=Sửa lần cuối, 3=Trạng thái, 4=Lần quét, 5=Link
    expect(result.rightBlock[1]?.[2]).toBe('2026-12-03 15:22');
    expect(result.rightBlock[1]?.[4]).toBe('2026-12-03 15:22');
    expect(deletedFile.id).toBe('id-deleted');
  });

  it('reports updated = 0 on consecutive identical syncs (even with Date objects, comma decimals, and escaped names)', () => {
    const files = [
      makeFile({
        id: 'id-a',
        name: '=test.txt',
        sizeBytes: Math.round(11.06 * 1024 * 1024),
        modifiedTime: '2026-12-03 15:22',
      }),
      makeFile({
        id: 'id-b',
        name: '001',
        sizeBytes: 2 * 1024 * 1024,
        modifiedTime: '2026-12-03 15:22',
      }),
    ];

    // First sync onto empty sheet
    const first = mergeCatalog(CATALOG_HEADERS, [], files, {
      scanTimeStr: '2026-12-03 15:25',
      deleteThresholdPercent: 20,
      deleteThresholdCount: 200,
      confirmMassDelete: false,
    });
    expect(first.stats.added).toBe(2);
    expect(first.stats.updated).toBe(0);

    // Simulate Sheet returning stripped apostrophe, Vietnamese comma decimal "11,06", and Date object
    const sheetAfterFirst = first.appendedRows.map((row, idx) => {
      const copy = [...row] as unknown[];
      if (idx === 0) {
        copy[1] = '=test.txt';
        copy[6] = '11,06';
        copy[8] = new Date('2026-12-03T08:22:00.000Z');
      }
      return copy;
    });

    // Second sync with identical Drive data and a newer Lần quét timestamp
    const second = mergeCatalog(CATALOG_HEADERS, sheetAfterFirst, files, {
      scanTimeStr: '2026-12-03 16:00',
      deleteThresholdPercent: 20,
      deleteThresholdCount: 200,
      confirmMassDelete: false,
    });
    expect(second.stats.added).toBe(0);
    expect(second.stats.updated).toBe(0);
    expect(second.stats.markedDeleted).toBe(0);
    expect(isCatalogUnchanged(second.stats)).toBe(true);
  });

  it('inherits manual "Tag thêm" onto newly appended files replacing deleted/missing files in the same folder+name', () => {
    const oldPdf = makeFile({
      id: 'old-pdf-id',
      name: 'Kinh Hòa Bình.pdf',
      kind: 'pdf',
      folder: '00. Common/Kinh',
      md5: 'old-md5',
    });
    const prevDeletedSlide = makeFile({
      id: 'old-slide-id',
      name: 'Hướng dẫn thiền.pptx',
      kind: 'doc',
      folder: '05. Bồ Đề',
      md5: 'old-slide-md5',
    });
    const untouched = makeFile({ id: 'keep-1', name: 'Keep.mp3' });

    const existingRows = [
      makeExistingRow(oldPdf, 'Tụng niệm, Chữ lớn', ITEM_STATUS.ACTIVE),
      makeExistingRow(prevDeletedSlide, 'Slide chuẩn', ITEM_STATUS.DELETED),
      makeExistingRow(untouched, 'Giữ nguyên'),
    ];

    const scanned: ScannedFile[] = [
      untouched,
      makeFile({
        id: 'new-pdf-id',
        name: 'Kinh Hòa Bình.pdf'.normalize('NFD'),
        kind: 'pdf',
        folder: '00. Common/Kinh',
        md5: 'updated-v2-md5',
      }),
      makeFile({
        id: 'new-slide-id',
        name: 'hướng dẫn thiền.pptx',
        kind: 'doc',
        folder: '05. Bồ Đề',
        md5: 'updated-slide-md5',
      }),
      makeFile({
        id: 'unrelated-id',
        name: 'Bài mới hoàn toàn.mp3',
        kind: 'audio',
        folder: '00. Common/Kinh',
      }),
    ];

    const result = mergeCatalog(CATALOG_HEADERS, existingRows, scanned, {
      scanTimeStr: '2026-12-04 09:00',
      deleteThresholdPercent: 60,
      deleteThresholdCount: 200,
      confirmMassDelete: false,
    });

    expect(result.stats.added).toBe(3);
    expect(result.stats.inheritedTags).toBe(2);
    expect(result.appendedRows[0]?.[0]).toBe('new-pdf-id');
    expect(result.appendedRows[0]?.[5]).toBe('Tụng niệm, Chữ lớn');
    expect(result.appendedRows[1]?.[0]).toBe('new-slide-id');
    expect(result.appendedRows[1]?.[5]).toBe('Slide chuẩn');
    expect(result.appendedRows[2]?.[0]).toBe('unrelated-id');
    expect(result.appendedRows[2]?.[5]).toBe('');
  });
});
