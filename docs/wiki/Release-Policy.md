# Long-Term Release & Versioning Policy

1. **`main` stays frozen between explicit release trains**: routine fixes, refactors, and additive features land on `main` under `CHANGELOG.md` `## [Unreleased]` without bumping versions or churning consumer repositories.
2. **SemVer discipline**:
   - `patch` (`0.5.1`, `0.5.2`, …): batched bugfixes and backwards-compatible additions.
   - `minor` in `0.x` (`0.6.0`): intentional breaking changes or major milestones only — guarded by `--allow-breaking` in `scripts/bump.ts`.
3. **Automated release gate**: `scripts/bump.ts` refuses to bump if `## [Unreleased]` is empty and promotes `[Unreleased]` atomically into `CHANGELOG.md`.
4. **Independent multi-channel publishing**: `.github/workflows/reusable-release.yml` fans out in parallel to `crates.io`, `npmjs.org`, GitHub Packages, PyPI, GitHub Releases, and Cloudflare R2 (`releases.aphrody.com` + `cdn.aphrody.com/npm`) — no missing token on one channel can block another.
5. **Zero-churn consumers**: downstream repos prefer SemVer ranges (`^0.5.0`) over hardcoded tarball URLs so patch trains install cleanly without `package.json` edits.
