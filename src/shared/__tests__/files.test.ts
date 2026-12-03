import { describe, expect, it } from 'vitest';
import { isIgnoredFile, kindFromName, type FileKind } from '../files';

describe('kindFromName & isIgnoredFile (brief-d-test-cases)', () => {
  const validFiles: Array<[string, FileKind]> = [
    ['1. Phóng sinh (1).JPG', 'image'],
    ['ANURUDDHA - 3.png', 'image'],
    ['a.jfif', 'image'],
    ['b.jpeg', 'image'],
    ['Bat dau Once Upon A Time.wav', 'audio'],
    ['x.mp3', 'audio'],
    ['y.m4a', 'audio'],
    ['3 VIDEO PHAT.mp4', 'video'],
    ['clip.mov', 'video'],
    ['nuong-chieu-sheet.pdf', 'pdf'],
    ['QUY Y.pptx', 'doc'],
    ['Notes.txt', 'doc'],
    ['a.docx', 'doc'],
    ['bai.mscz', 'other'],
  ];

  it.each(validFiles)('classifies %s as %s and does not ignore it', (name, expectedKind) => {
    expect(kindFromName(name)).toBe(expectedKind);
    expect(isIgnoredFile(name)).toBe(false);
  });

  const ignoredFiles = [
    'AlbumArtSmall.jpg',
    'Folder.jpg',
    'desktop.ini',
    'Thumbs.db',
    '.DS_Store',
    'abc.mp3.ctn-partial',
  ];

  it.each(ignoredFiles)('marks %s as ignored', (name) => {
    expect(isIgnoredFile(name)).toBe(true);
  });

  it('handles case-insensitive ignored files and full paths', () => {
    expect(isIgnoredFile('00. Common/DESKTOP.INI')).toBe(true);
    expect(isIgnoredFile('01. Anh\\folder.JPG')).toBe(true);
    expect(isIgnoredFile('02. Nhac/song.MP3.CTN-PARTIAL')).toBe(true);
    expect(kindFromName('00. Common/README')).toBe('other');
  });
});
