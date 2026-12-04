import { describe, expect, it } from 'vitest';
import {
  auditManualTags,
  buildOverviewMatrix,
  extractOverviewInputFromCatalog,
} from '../src/sheet/overview';
import { CATALOG_HEADERS, ITEM_STATUS } from '../src/sheet/schema';
import { detectHygieneIssues } from '../src/sync/hygiene';
import type { ScannedFile } from '../src/sync/types';

function makeFile(overrides: Partial<ScannedFile> = {}): ScannedFile {
  return {
    id: 'f1',
    name: '01. Kinh Hòa Bình.pdf',
    kind: 'pdf',
    folder: '00. Common',
    autoTags: 'Common',
    sizeBytes: 2 * 1024 * 1024,
    md5: 'md5-1',
    modifiedTime: '2026-12-04 08:00',
    parentFolderId: 'dir-1',
    ...overrides,
  };
}

describe('hygiene gatekeeper & overview dashboard', () => {
  it('flags .zip, .rar, .7z, executables, and uploaded 0-byte binary files while ignoring Google Docs', () => {
    const files: ScannedFile[] = [
      makeFile({ id: 'ok1', name: 'Chuong.mp3', kind: 'audio' }),
      makeFile({ id: 'gdoc1', name: 'Biên bản họp', kind: 'doc', sizeBytes: 0, md5: '' }),
      makeFile({ id: 'zip1', name: 'Anh-Khoa-He.ZIP', kind: 'other' }),
      makeFile({ id: 'rar1', name: 'Bo-Suu-Tap-2024.RAR', kind: 'other' }),
      makeFile({ id: '7z1', name: 'Tu-Lieu-Goc.7z', kind: 'other' }),
      makeFile({ id: 'exe1', name: 'setup.exe', kind: 'other' }),
      makeFile({
        id: 'zero1',
        name: 'file-loi.mp3',
        kind: 'audio',
        sizeBytes: 0,
        md5: 'd41d8cd98f00b204e9800998ecf8427e',
      }),
    ];

    const report = detectHygieneIssues(files, new Set(['zip1', 'rar1', 'exe1']));
    expect(report.allIssues).toHaveLength(5);
    expect(report.newIssues).toHaveLength(3);
    expect(report.counts).toEqual({ zip: 1, rar7z: 2, executable: 1, zeroByte: 1 });
    expect(report.warningSummary).toContain('1 file .zip');
    expect(report.warningSummary).toContain('1 file .rar/.7z');
    expect(report.warningSummary).toContain('1 file thực thi');
    expect(report.warningSummary).not.toContain('0 byte'); // zero1 was not newly added
  });

  it('audits manual tags and detects inconsistent accent/case spellings without modifying data', () => {
    const cells = [
      'Phật Đản, Tụng kinh',
      'Phật đản; Hay dùng',
      'phat dan',
      'Tụng kinh',
      'Hay dùng',
      '',
    ];

    const audit = auditManualTags(cells);
    expect(audit.totalTaggedRows).toBe(5);
    expect(audit.uniqueNormalizedTags).toBe(3); // phat dan, tung kinh, hay dung
    expect(audit.inconsistentGroups).toHaveLength(1);

    const group = audit.inconsistentGroups[0]!;
    expect(group.normalizedKey).toBe('phat dan');
    expect(group.totalCount).toBe(3);
    expect(group.variants.map((v) => v.label)).toEqual(['phat dan', 'Phật đản', 'Phật Đản']);
  });

  it('builds Overview dashboard matrix from Catalog rows with storage, duplicates, hygiene, and tag audit', () => {
    const catalogRows = [
      [
        'id1',
        '1. Anh.jpg',
        'image',
        '01. Ảnh',
        'Ảnh',
        'Phật Đản',
        5,
        'dup-md5',
        '2026-12-04 08:00',
        ITEM_STATUS.ACTIVE,
        '2026-12-04 09:00',
        '',
      ],
      [
        'id2',
        '1. Anh (1).jpg',
        'image',
        '01. Ảnh/Cũ',
        'Ảnh',
        'phat dan',
        5,
        'dup-md5',
        '2026-12-04 08:00',
        ITEM_STATUS.ACTIVE,
        '2026-12-04 09:00',
        '',
      ],
      [
        'id3',
        'Bo-anh.zip',
        'other',
        '',
        '',
        '',
        20,
        'zip-md5',
        '2026-12-04 08:00',
        ITEM_STATUS.ACTIVE,
        '2026-12-04 09:00',
        '',
      ],
      [
        'id4',
        'Da-xoa.mp3',
        'audio',
        '02. Nhạc',
        'Nhạc',
        '',
        3,
        'old-md5',
        '2026-12-01 08:00',
        ITEM_STATUS.DELETED,
        '2026-12-04 09:00',
        '',
      ],
    ];

    const input = extractOverviewInputFromCatalog(CATALOG_HEADERS, catalogRows, '2026-12-04 09:30');
    expect(input.activeFiles).toHaveLength(3);
    expect(input.deletedRowCount).toBe(1);
    expect(input.untaggedActiveCount).toBe(1); // id3 at root has neither autoTags nor manualTag

    const built = buildOverviewMatrix(input);
    expect(built.sectionHeaderRowIndices).toHaveLength(4);
    expect(built.audit.inconsistentGroups).toHaveLength(1);
    for (const row of built.rows) {
      expect(row).toHaveLength(5);
    }

    const flatText = built.rows.map((r) => r.join(' | ')).join('\n');
    expect(flatText).toContain('1 nhóm');
    expect(flatText).toContain('Dư 5,0 MB');
    expect(flatText).toContain('Bo-anh.zip');
    expect(flatText).toContain('phat dan');
  });
});
