import { describe, expect, it } from 'vitest';
import { bugReportUrl, qrRows } from './report-link';

describe('report link', () => {
  it('opens the bug form with the version filled in', () => {
    expect(bugReportUrl('0.8.1-beta.1')).toBe('https://github.com/jportoh/pokemon-showdown-nx/issues/new?template=bug.yml&version=0.8.1-beta.1');
  });

  it('opens the plain bug form without a version (a browser)', () => {
    expect(bugReportUrl(null)).toBe('https://github.com/jportoh/pokemon-showdown-nx/issues/new?template=bug.yml');
  });

  it('makes a square QR code small enough to scan off the screen', () => {
    const rows = qrRows(bugReportUrl('10.20.30-beta.40'));
    expect(rows.every((row) => row.length === rows.length && /^[x.]+$/.test(row))).toBe(true);
    // Version 6 (41 modules) or less at level M: at 6 px a module it fits the box beside its text.
    expect(rows.length).toBeLessThanOrEqual(41);
    // The finder pattern in the top left corner.
    expect(rows[0].slice(0, 7)).toBe('xxxxxxx');
  });
});
