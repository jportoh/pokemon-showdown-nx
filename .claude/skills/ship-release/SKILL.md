---
name: ship-release
description: Cut a beta of what's merged on main, or promote the tested beta to a release, end to end (version PR, merge, tag, CI, verification). Only when the user types /ship-release.
argument-hint: "[beta|promote] [x.y.z] [--baseline] [--new-nro]"
disable-model-invocation: true
---

# Ship a beta or a release

Every version goes out as a **beta** first and becomes a **release** once it's been tested on a console ([docs/releases.md](../../../docs/releases.md#versioning-and-releases), channels in [docs/updates.md](../../../docs/updates.md#update-channels)):

```
PRs merged → /ship-release (beta x.y.z-beta.1) → console test, /test-report → (fixes → beta.2 → …) → /ship-release promote (x.y.z)
```

- **`/ship-release`** or **`/ship-release beta`**: a beta of everything merged on `main` since the last tag. Only consoles on the beta channel install it (Settings › More: four taps on the app version), the user's own included.
- **`/ship-release promote`**: the newest beta, built again as the release `x.y.z` from the same code, for every player (updates are mandatory: each app installs it at its next start).

Arguments: `$ARGUMENTS`. A version (`0.8.0`) is used as given; `--baseline` makes the release a new baseline without asking (releases only); `--new-nro` makes every console on the channel download the new `.nro` (betas only, see 4B).

Typing the command is the user's go-ahead to open the version PR, **squash-merge it**, push the tag and let CI publish.

Rules for the whole run:

- `gh` is pinned to the `jportoh` account through `GH_CONFIG_DIR`. Never run `gh auth` commands. If `gh auth status` doesn't show `jportoh`, stop.
- Commits and PRs carry **no attribution lines** (no Co-Authored-By, no "Generated with Claude Code").
- Never merge anything but the version PR this run opened. Never delete, move or re-push a tag that was already pushed, and never force-push: if something breaks after the tag is pushed, stop and report.
- Never touch the `beta` release or its `beta` tag by hand: CI keeps it (the beta channel's copy of the newest beta's manifest).

## 1. Pre-flight

1. `gh auth status` shows `jportoh`. The working tree is clean (`git status --porcelain` is empty); if not, stop and say what's uncommitted.
2. `git fetch origin --tags`. Last release: `git tag --list 'v*' --sort=-v:refname | grep -v -- - | head -1`. Last beta: `git tag --list 'v*-beta.*' --sort=-v:refname | head -1` (none is fine).
3. `origin/main`'s CI is green: `gh run list --branch main --limit 1 --json conclusion,status,headSha`. If it failed, stop.
4. Open PRs (`gh pr list --state open`): list them as **not included**, so the user can stop and merge first if one should go in. Don't merge them.

Then **beta** (2B–4B) or **promote** (2P–4P), and both end with 5–8.

## 2B. What goes in the beta

Changes: `git log --oneline <last tag of either kind>..origin/main`. If empty, stop: nothing new since the last beta or release.

**Version.** The release it's heading for, `x.y.z`: with a version argument, that one (greater than the last release). If the last beta is newer than the last release, the same `x.y.z` as that beta (its fixes continue it), unless a PR since is a new feature and the beta was only a patch bump. Otherwise propose from the squash-merged PR titles since the last release: a minor bump (`0.7.1` → `0.8.0`) if any is a new feature, else a patch bump. The beta number `n` is one more than the last `x.y.z-beta.*` tag, or 1.

**Ask only for a minor or major bump.** When `x.y.z` is the same as the last beta's (`0.9.0-beta.7` → `0.9.0-beta.8`) or a patch bump of the last release (`0.8.0` → `0.8.1-beta.1`), don't ask: list the PRs and the version in one line and go straight on to 3B. When it raises the first or second number (`0.8.1` → `0.9.0`, `0.9.0` → `1.0.0`), show the PRs and the proposed `x.y.z-beta.n`, and wait for the user's OK or another number. A version argument is never asked about.

## 3B. Beta PR

1. `git switch -c chore/beta-<x.y.z-beta.n> origin/main`
2. `npm version <x.y.z-beta.n> --no-git-tag-version` (changes `package.json` and `package-lock.json`).
3. With `--new-nro`: raise `LOADER_GENERATION` in `scripts/build-nro.mjs` by one, add a line for it to its comment ("<n>: forced for v<x.y.z-beta.n>: <why>"), and make this beta the baseline (4B).
4. Commit `Beta <x.y.z-beta.n>` and `git push -u origin chore/beta-<x.y.z-beta.n>`.
5. `gh pr create --base main --title "Beta <x.y.z-beta.n>"` with a short body: the PRs going out, and with `--new-nro`, that it forces a new `.nro`.

## 4B. Tag name

`v<x.y.z-beta.n>`.

**A new engine.** If the engine fingerprint changed since the baseline (the same check as 2P step 4: `DEFAULT_ENGINE`, the `ENGINES` entries or `LOADER_GENERATION` in `git diff <baseline-tag>..origin/main -- scripts/build-nro.mjs`), this beta must be the baseline: set `"tag": "v<x.y.z-beta.n>"` in `native/baseline.json` in the beta PR (CI refuses the tag build otherwise). Say so (when proposing the version if you ask, and in the report): beta consoles download the whole new `.nro` (about 170 MB) and open it once from the Homebrew Menu. Otherwise a beta changes the baseline only when the user asks.

**A new `.nro` on demand (`--new-nro`).** A console downloads the release's `.nro` only when the update can't run on its own one: another engine fingerprint (engine + `LOADER_GENERATION`), or an asset that differs and isn't in the pack (`incompatibility` in `native/update/update-files.ts`). **A new baseline alone never does it**: it only changes what later packs are made against. To put a new loader on consoles on purpose (loader fixes reach nobody through online updates), `--new-nro` raises `LOADER_GENERATION` (3B step 3), which every `.nro` since v0.6.0 checks. The fingerprint changes, so this beta must be the baseline, as above. Say so (when proposing the version if you ask, and in the report): every beta console downloads the new `.nro` (about 170 MB) and opens it once from the Homebrew Menu, and promoting the beta brings the same to every player.

## 2P. What gets promoted

1. The beta to promote: the last beta tag, `v<x.y.z>-beta.<n>`. If there's none, or the last release is newer, stop: there's no beta to promote (cut one first).
2. Nothing but its own version bump may have landed since: `git log --oneline v<x.y.z>-beta.<n>..origin/main` must be empty. If PRs were merged after the beta, stop: they haven't been tested. Say so, and that the next step is a new beta (`/ship-release`) with them.
3. **Console tests (#122).** Read `references/files/pending-tests.md` (local, not in git). The beta carries the PRs in `git log --oneline <last release>..v<x.y.z>-beta.<n>` (their `(#n)` numbers and branch names). Every unticked entry (`- [ ]`) that names one of those PRs or branches is an **open test**. If there's any, list them and stop: the release waits for them (`/test-report` ticks them). Go on only if the user says in this conversation to release anyway; then name the open tests in the release PR's body.
4. **Baseline.** The current one is `tag` in `native/baseline.json`. Recommend a new one when either is true, and ask:
   - The engine fingerprint changed since the baseline tag: `git diff <baseline-tag>..origin/main -- scripts/build-nro.mjs` touches `DEFAULT_ENGINE`, the `ENGINES` entries or `LOADER_GENERATION`. CI refuses to build a pack over a baseline with another engine, so a missed baseline fails the tag build.
   - The latest release's pack is big: `gh release view <last release> --json assets` and the `assets-*.pack` asset is over 50 MB (50,000,000 bytes).

   - The baseline is a beta (`v<x.y.z>-beta.<n>`): it brought a new engine (or a forced `.nro`), or the user made it one. Stable players' packs are still made against the old one, so the release **must** be the new baseline: set it without asking, and say so.

   With `--baseline`, don't ask. Otherwise, without either signal, keep the baseline and don't mention it. A new baseline makes the release's download bigger only when the fingerprint changed: then every player downloads the whole new `.nro` (about 170 MB) and opens it once from the Homebrew Menu (say so); otherwise they get the update as usual, and only later packs get smaller.

`--new-nro` doesn't apply to a promote: the release must be the tested beta's code. Stop and say to cut a beta with it (`/ship-release --new-nro`); promoting that beta brings the new `.nro` to every player.

Show the beta being promoted, the PRs it carries, the tests' state and the baseline question in one message, and wait for the OK.

## 3P. Release PR

1. `git switch -c chore/release-<x.y.z> origin/main`
2. `npm version <x.y.z> --no-git-tag-version`. For a baseline, set `"tag": "v<x.y.z>"` in `native/baseline.json`.
3. Commit `Release <x.y.z>` and `git push -u origin chore/release-<x.y.z>`.
4. `gh pr create --base main --title "Release <x.y.z>"` with a short body: the beta it promotes, the PRs it carries, whether it's a new baseline, and any open test released anyway.

## 4P. Tag name

`v<x.y.z>`: the same code as the beta, built again with the release's version.

## 5. Merge

1. Wait for the `build` check. It isn't marked required on `main`, so `gh pr checks --required` finds nothing: find the PR's run (`gh run list --branch <branch> --limit 1 --json databaseId`; wait a few seconds if it hasn't appeared) and `gh run watch <id> --exit-status`, then confirm `gh pr checks <n>` shows `build` as `pass`. If it fails, read the log (`gh run view <id> --log-failed`), report and stop: don't merge.
2. `gh pr merge <n> --squash --delete-branch --subject "<PR title> (#<n>)"`.
3. Merge commit: `gh pr view <n> --json mergeCommit --jq .mergeCommit.oid`. `git switch main && git pull --ff-only`, and check `git show <sha>:package.json` has the new version.

## 6. Tag

```bash
git tag <tag> <merge-sha>   # lightweight, like every earlier tag
git push origin <tag>
```

## 7. Watch CI

Find the tag's run (`gh run list --commit <merge-sha> --event push --json databaseId,headBranch` and pick the one whose `headBranch` is the tag; wait a few seconds if it hasn't appeared) and `gh run watch <id> --exit-status`. It runs the tests, builds strictly, signs the update and publishes; it takes several minutes.

If it fails: `gh run view <id> --log-failed`, report the cause and stop. Known one: the strict build fails when Showdown's servers don't answer; the fix is `gh run rerun <id> --failed` once they're back, which the user decides.

## 8. Verify

1. `gh release view <tag> --json tagName,isDraft,isPrerelease,assets`: not a draft; its assets include `pokemon-showdown-<tag>.nro`, `update.json`, `update.json.sig`, `app-<version>.mjs` and `assets-<version>.json` (and an `assets-*.pack` unless it's a baseline).
2. Download its `update.json` (`gh release download <tag> -p update.json -D <scratchpad>`): `version` is the new one and `base` is `https://github.com/jportoh/pokemon-showdown-nx/releases/download/<tag>/`.
3. **A beta:** `isPrerelease` is true; the latest release is unchanged (`gh api repos/{owner}/{repo}/releases/latest --jq .tag_name` is still the last release); and the channel's copy is this beta: `gh release download beta -p update.json -D <scratchpad>/beta` has the same `version`.
4. **A release:** `isPrerelease` is false and `gh api repos/{owner}/{repo}/releases/latest --jq .tag_name` prints the tag (`gh release view` has no `isLatest` field).

## 9. Report

A few lines: the version and release URL, the PRs it carries, the pack size, and who gets it at their next start: **a beta**, the consoles on the beta channel (the user's, once it's on there: four taps on Settings › More › App version) and what to test (the open entries in `pending-tests.md`), then `/test-report` and `/ship-release promote`; **a release**, every player (with the new-`.nro` note when the fingerprint changed: a new engine or `--new-nro`).
