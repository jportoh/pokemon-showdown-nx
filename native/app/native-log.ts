// Errors on the native .nro go to a log on the SD card: there are no developer tools on the console,
// and once WebGL owns the screen nothing printed is visible. Angular reports its errors through
// console.error, so that is copied too. Players attach it to bug reports (Settings › Report a
// problem, #123), so it stays small: past LOG_MAX_BYTES it starts over, the previous one kept as
// native.old.log.

const LOG_DIR = 'sdmc:/switch/pokemon-showdown-nx/';
const LOG_PATH = `${LOG_DIR}native.log`;
const OLD_LOG_PATH = `${LOG_DIR}native.old.log`;
const LOG_MAX_BYTES = 256 * 1024;
const startedAt = Date.now();

interface NxFiles {
  appendFileSync(path: string, data: string): void;
  mkdirSync(path: string): void;
  statSync?(path: string): { size: number } | null;
  renameSync?(from: string, to: string): void;
  removeSync?(path: string): void;
}

const files = (globalThis as unknown as { Switch?: NxFiles }).Switch;

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}${value.stack ? `\n${value.stack.split('\n').slice(1, 6).join('\n')}` : ''}`;
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/** About how much is in the log now (a byte a character), to know when to start over. */
let logBytes = 0;

/** The log starts over; the one so far is kept as native.old.log (the one before that goes). */
function rotate(): void {
  try {
    if (files?.statSync?.(OLD_LOG_PATH)) files.removeSync?.(OLD_LOG_PATH);
    files?.renameSync?.(LOG_PATH, OLD_LOG_PATH);
  } catch {
    // Best effort, as every write here.
  }
  logBytes = 0;
}

export function nativeLog(line: string): void {
  try {
    const stamp = ((Date.now() - startedAt) / 1000).toFixed(2).padStart(7);
    const text = `[${stamp}] ${line}\n`;
    if (logBytes + text.length > LOG_MAX_BYTES) rotate();
    files?.appendFileSync(LOG_PATH, text);
    logBytes += text.length;
  } catch {
    // Best effort: a full or missing SD card must not break the app.
  }
}

try {
  files?.mkdirSync(LOG_DIR);
} catch {
  // Already there.
}
try {
  logBytes = files?.statSync?.(LOG_PATH)?.size ?? 0;
} catch {
  logBytes = 0;
}
// Started on a log already half full: a fresh one, so a report carries whole sessions.
if (logBytes > LOG_MAX_BYTES / 2) rotate();
nativeLog(`---- start ${navigator.userAgent} (engine clock ${performance.now().toFixed(0)} ms) ----`);

const originalError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  nativeLog(`[console.error] ${args.map(describe).join(' ')}`);
  originalError(...args);
};
globalThis.addEventListener('error', (event) => {
  const error = event as ErrorEvent;
  nativeLog(`[error] ${describe(error.error ?? error.message)}`);
});
globalThis.addEventListener('unhandledrejection', (event) => {
  nativeLog(`[unhandled rejection] ${describe((event as PromiseRejectionEvent).reason)}`);
});
// An orderly exit (HOME → close, Switch.exit) says so; a log that just stops was the engine dying (bugs L86).
globalThis.addEventListener('unload', () => nativeLog('[exit] unload'));
// The app's own lines (src/app/core/runtime/native-trace.ts): the screens it goes through.
(globalThis as unknown as { psbNativeLog?: (line: string) => void }).psbNativeLog = nativeLog;

