/** Where the online updates are published (docs/updates.md): the repository's GitHub releases. */
const REPO = 'jportoh/pokemon-showdown-nx';
const RELEASES = `https://github.com/${REPO}/releases`;

/**
 * The latest release's manifest (GitHub redirects to the release's file); its signature and code
 * bundle sit next to it (`<manifest>.sig`, the manifest's `file`). Pre-releases are never "latest".
 */
const LATEST_MANIFEST_URL = `${RELEASES}/latest/download/update.json`;

/**
 * The beta channel's manifest: CI copies each beta's update.json and its signature to the `beta`
 * pre-release, a fixed place for the newest beta. Its files stay in the beta's own release, which the
 * manifest names (`base`).
 */
const BETA_MANIFEST_URL = `${RELEASES}/download/beta/update.json`;

/**
 * Which updates this console takes, as this SD file says: `beta` (Settings: four taps on the app
 * version), or a URL in place of the latest release's manifest, for testing (a pre-release's, or a PC
 * on the local network serving a test build over plain http, as during test u9 while GitHub's uploads
 * failed). Its updates still need a valid signature, and the signed manifest holds the hashes of
 * everything else, so the transport adds nothing to their safety. No file: stable releases.
 */
export const CHANNEL_PATH = 'sdmc:/switch/pokemon-showdown-nx/update-channel.txt';

export type UpdateChannel = { kind: 'stable' } | { kind: 'beta' } | { kind: 'test'; url: string };

/** The channel the file's text names. */
export function channelOf(text: string | null): UpdateChannel {
  const value = (text ?? '').trim();
  if (value.toLowerCase() === 'beta') return { kind: 'beta' };
  if (/^https?:\/\/[^\s]+$/.test(value)) return { kind: 'test', url: value };
  return { kind: 'stable' };
}

/**
 * The manifests a channel checks: the latest release's; on the beta channel the newest beta's too (the
 * newer of the two installs, so a release promoted from a beta reaches the beta channel as well).
 */
export function manifestUrls(channel: UpdateChannel): string[] {
  if (channel.kind === 'test') return [channel.url];
  return channel.kind === 'beta' ? [LATEST_MANIFEST_URL, BETA_MANIFEST_URL] : [LATEST_MANIFEST_URL];
}

/**
 * A file of the manifest's release (its signature, the code bundle, the pack): in the folder its signed
 * `base` names (the beta channel's manifest is a copy, away from its files), else next to the manifest.
 */
export function siblingUrl(manifest: string, file: string, base?: string): string {
  return new URL(encodeURIComponent(file), base ?? manifest).toString();
}

/** The releases page, for the player when a new .nro is needed. */
export const RELEASES_PAGE = `github.com/${REPO}/releases`;

/**
 * The ECDSA P-256 public key (raw, uncompressed, base64) the manifests are signed with: CI signs
 * them with the UPDATE_SIGNING_KEY secret (scripts/sign-update.mjs). Changing it needs a new .nro.
 */
export const UPDATE_PUBLIC_KEY = 'BP7pIRU+L4NCaWGgyQpVD4uVvwRo8vGQ19wMxBJoy6kssX8camuk2oU0vhjODymQEn7sF15ReyKcWFrOnfUMG5Y=';
