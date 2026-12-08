# Branches, CI and releases

## Branches and pull requests

- `main` is protected: changes go in through pull requests, and the `build` check must pass.
- Work on a branch per change, named by kind: `feat/<name>`, `fix/<name>`, `docs/<name>`,
  `chore/<name>`.
- Pull requests are **squash-merged**: the PR title becomes the commit on `main`, so make it a clear
  sentence ("Teambuilder: skeleton placeholders while texts load"). Head branches are deleted after
  merging.
- Changes that affect what the player sees or how the app performs are confirmed on a console before
  merging ([native.md](native.md#testing-on-a-console)).

See [CONTRIBUTING.md](../CONTRIBUTING.md) for the whole contribution flow.

## CI

`.github/workflows/ci.yml` runs on every pull request, every push to `main` and every `v*` tag:

1. `npm ci`
2. `npm run build:nro`: the Angular production build packaged as the Switch app
   ([native.md](native.md#building-it)).
3. The `.nro` is renamed after the commit (`pokemon-showdown-<short sha>.nro`) or the tag
   (`pokemon-showdown-vX.Y.Z.nro`) and **uploaded as a build artifact** (kept 30 days). Download it
   from the run's summary page and copy it to the console's `sdmc:/switch/` to test that exact commit.
4. On a tag, a **GitHub release** is published with the `.nro` attached and notes generated from the
   merged pull requests.

CI doesn't run unit tests: the suite is almost empty for now (see
[CONTRIBUTING.md](../CONTRIBUTING.md#checks)). A passing build is the required check.

## Versioning and releases

Versions follow [semantic versioning](https://semver.org) (`0.y.z` while the app is young). The
version lives in `package.json`. Every version goes out as a **beta** first, and becomes a release once
it's been tested on a console:

```
PRs merged → beta vX.Y.Z-beta.1 → console test → (fix → beta.2 → test …) → release vX.Y.Z
```

- **A beta** (`vX.Y.Z-beta.N`) is a GitHub pre-release: only the consoles on the **beta channel** install
  it (Settings › More: four taps on the app version turn it on; [updates.md](updates.md#update-channels)).
  Testing a change on a console means cutting a beta.
- **A release** (`vX.Y.Z`) is built again from the same code as the beta that was tested, with the
  plain version, and reaches every player (updates are mandatory). The beta channel takes it too: a
  release is newer than its betas.

`/ship-release` does both ([.claude/skills/ship-release](../.claude/skills/ship-release/SKILL.md)). By
hand:

1. Open a PR that bumps `version` in `package.json` and `package-lock.json`
   (`npm version <x.y.z-beta.n> --no-git-tag-version`, or `<x.y.z>` for the release), titled
   "Beta x.y.z-beta.n" or "Release x.y.z". To make a release a new **baseline** for the online
   updates' asset packs (a new engine, or packs grown big; see
   [updates.md](updates.md#baselines-and-asset-packs)), set `tag` in `native/baseline.json` to
   `vx.y.z` in its PR. A baseline alone doesn't send players a new `.nro`; to force one (a loader
   fix that must reach them), raise `LOADER_GENERATION` too (`/ship-release --new-nro`; see
   [updates.md](updates.md#forcing-a-new-nro)). Merge it.
2. Tag the merge commit on `main` and push the tag:

   ```bash
   git checkout main && git pull
   git tag vX.Y.Z-beta.N   # or vX.Y.Z
   git push origin vX.Y.Z-beta.N
   ```

3. CI builds `pokemon-showdown-vX.Y.Z.nro`, signs the online update and publishes the release with
   both: players' apps download the code (and the asset pack) by themselves. A beta's manifest is also
   copied to the `beta` pre-release, where the beta channel looks for it.

A release goes out once the beta it comes from has passed its console tests (the open ones are in the
local `references/files/pending-tests.md`).

The repository's Releases page lists every version with its notes and `.nro`. Releases up to v0.3.0
also shipped a zip for the Brewser browser; that build lives on in the `brewser-support` branch.
