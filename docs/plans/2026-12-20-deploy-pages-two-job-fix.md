# Implementation Plan: GitHub Pages Deploy Workflow Two-Job Fix

## Root Cause

`.github/workflows/deploy.yml` currently runs both `actions/upload-pages-artifact@v3` and `actions/deploy-pages@v4` sequentially inside a single `deploy` job. This triggers two documented failure modes in GitHub Actions:

1. **Same-second ArtifactService eventual-consistency race (`actions/deploy-pages#451` / `#458`):** When `upload-pages-artifact` finishes and `deploy-pages` immediately calls the Twirp `ArtifactService/ListArtifacts` API on the same runner within the same second, the newly finalized `github-pages` artifact may not yet be visible, causing `deploy-pages` to fail.
2. **Single-job re-run duplicate-artifact collision:** Re-running a failed single-job workflow run re-executes `upload-pages-artifact`, creating a duplicate `github-pages` artifact in the same workflow run, which causes `deploy-pages` to reject or misresolve the artifact.
3. **Unsafe mid-deployment cancellation:** `concurrency.cancel-in-progress: true` allows a subsequent push to cancel an active Pages deployment mid-flight.

## Fix Design

1. **Two-job split (`build` -> `deploy`):**
   - Extract checkout, version metadata generation, `actions/configure-pages@v4`, and `actions/upload-pages-artifact@v3` (`path: '.'`) into a dedicated `build` job (`runs-on: ubuntu-latest`).
   - Keep `deploy` (`runs-on: ubuntu-latest`) with `needs: build`, preserving `environment` (`name: github-pages`, `url: ${{ steps.deployment.outputs.page_url }}`), and running only `actions/deploy-pages@v4` (`id: deployment`).
   - Separate `deploy` runner provisioning provides natural settling time for `ArtifactService/ListArtifacts` consistency, and re-running the failed `deploy` job does not re-upload `github-pages`.
2. **Safe concurrency queueing:**
   - Set `concurrency.cancel-in-progress: false` (keeping `group: "pages"`) so queued Pages deployments finish cleanly instead of cancelling mid-deploy.
3. **Preserved invariants:**
   - Keep `name: Deploy to GitHub Pages`, `on:` triggers (`push: branches: [ main ]`, `workflow_dispatch:`), and `permissions:` (`contents: read`, `pages: write`, `id-token: write`).
   - Preserve `scripts/generate-version.js` invocation (`TAG_NAME=`, `RELEASE_DATE`, `SHORT_SHA`) and `fetch-depth: 0` in `build`.
   - Preserve pinned action versions: `actions/checkout@v4`, `actions/configure-pages@v4`, `actions/upload-pages-artifact@v3`, and `actions/deploy-pages@v4`.

## TDD & Verification Plan

1. **RED phase:** Add regression tests to `./test/release-workflow.test.js` asserting:
   - `build` and `deploy` jobs are separated and `deploy` declares `needs: build`.
   - `actions/upload-pages-artifact` runs in `build` and `actions/deploy-pages` runs in `deploy`.
   - `concurrency` sets `cancel-in-progress: false`.
   - Required `permissions` (`contents: read`, `pages: write`, `id-token: write`) and `deploy` `environment` (`name: github-pages`, `url: ${{ steps.deployment.outputs.page_url }}`) are preserved.
   - Run `node --test test/release-workflow.test.js` and verify the new tests fail against the unmodified workflow.
2. **GREEN phase:** Update `./.github/workflows/deploy.yml` with the two-job structure and `cancel-in-progress: false`.
3. **Verification:**
   - Run `node --test test/release-workflow.test.js` and `node --test` across the full repository.
   - Run `node --test test/hygiene.test.js`.
   - Validate `.github/workflows/deploy.yml` YAML structure (indentation, spaces only, valid mapping/sequence structure).
   - Exempt from visual capture (`npm run capture`) as this is a CI-only workflow change with no UI impact.
