import qrcode from 'qrcode-generator';

/** Where players report problems: the repo's issues (the bug form is .github/ISSUE_TEMPLATE/bug.yml). */
export const ISSUES_ADDRESS = 'github.com/jportoh/pokemon-showdown-nx/issues';

/** Where the .nro keeps its log on the SD card (native/app/native-log.ts), as a player finds it. */
export const LOG_FILE = 'switch/pokemon-showdown-nx/native.log';

/** The bug form, with the app's version filled in (GitHub fills a form's field from the query). */
export function bugReportUrl(version: string | null): string {
  const url = `https://${ISSUES_ADDRESS}/new?template=bug.yml`;
  return version ? `${url}&version=${encodeURIComponent(version)}` : url;
}

/**
 * A QR code of `text` as rows of 'x' (dark) and '.' (light), without its quiet zone: what maskTexture
 * draws. Level M, the smallest version that holds it.
 */
export function qrRows(text: string): string[] {
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  code.make();
  const count = code.getModuleCount();
  const rows: string[] = [];
  for (let row = 0; row < count; row++) {
    let line = '';
    for (let col = 0; col < count; col++) line += code.isDark(row, col) ? 'x' : '.';
    rows.push(line);
  }
  return rows;
}
