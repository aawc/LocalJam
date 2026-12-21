import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "../");

test("GitHub Actions Release Workflow Suite (.github/workflows/release.yml)", async (t) => {
  const workflowPath = path.join(ROOT_DIR, ".github/workflows/release.yml");

  await t.test("Release workflow file exists on disk", () => {
    assert.ok(fs.existsSync(workflowPath), ".github/workflows/release.yml must exist");
  });

  const content = fs.readFileSync(workflowPath, "utf8");

  await t.test("Workflow requires write permissions for contents to push tags and releases", () => {
    assert.ok(
      content.includes("contents: write"),
      "Workflow must declare 'contents: write' permission"
    );
  });

  await t.test("Workflow ignores tag pushes to prevent recursive trigger loops", () => {
    assert.ok(
      content.includes("tags-ignore:"),
      "Workflow push trigger must include tags-ignore"
    );
  });

  await t.test("Workflow dynamically generates timestamped semantic tag v$yyyy.$mm.$nnn", () => {
    assert.ok(
      content.includes("date -u +%Y") || content.includes("date +%Y"),
      "Must use bash date command to extract year"
    );
    assert.ok(
      content.includes("date -u +%m") || content.includes("date +%m"),
      "Must use bash date command to extract month"
    );
    assert.ok(
      content.includes('printf "%03d"') && content.includes("github.run_number"),
      "Must zero-pad github.run_number to 3 digits"
    );
    assert.ok(
      content.includes('TAG_NAME="v${YYYY}.${MM}.${NNN}"') ||
        content.includes('TAG_NAME="v${yyyy}.${mm}.${nnn}"'),
      "Tag name must follow v$yyyy.$mm.$nnn pattern"
    );
  });

  await t.test("Workflow tags commit and pushes tag back to repository", () => {
    assert.ok(
      content.includes('git tag "${TAG_NAME}"') ||
        content.includes("git tag $TAG_NAME") ||
        content.includes('git tag "${TAG_NAME}" "${COMMIT_SHA}"'),
      "Workflow must create git tag"
    );
    assert.ok(
      content.includes('git push origin "${TAG_NAME}"') ||
        content.includes("git push origin $TAG_NAME"),
      "Workflow must push tag to origin repository"
    );
  });

  await t.test("Workflow names release title using version/tag and packages zip bundle with tag", () => {
    assert.ok(
      content.includes('RELEASE_TITLE="LocalJam ${TAG_NAME}"') ||
        content.includes('title=${RELEASE_TITLE}') ||
        content.includes('title="LocalJam ${TAG_NAME}"'),
      "Release title must use tag/version instead of commit message subject"
    );
    assert.ok(
      content.includes('LocalJam-${TAG_NAME}.zip') ||
        content.includes('LocalJam-${{ steps.meta.outputs.tag_name }}.zip'),
      "Offline distribution zip must be named with release tag"
    );
    assert.ok(
      content.includes('gh release create "${{ steps.meta.outputs.tag_name }}"'),
      "gh release create must target tag_name output"
    );
  });
});

test("GitHub Actions Pages Deploy Workflow Suite (.github/workflows/deploy.yml)", async (t) => {
  const deployPath = path.join(ROOT_DIR, ".github/workflows/deploy.yml");

  await t.test("Deploy workflow file exists on disk", () => {
    assert.ok(fs.existsSync(deployPath), ".github/workflows/deploy.yml must exist");
  });

  const content = fs.readFileSync(deployPath, "utf8");

  await t.test("Deploy workflow dynamically generates deployment version.json metadata and synchronizes assets", () => {
    assert.ok(
      content.includes("Generate Deployment Version Metadata"),
      "Workflow must include step to generate deployment version metadata"
    );
    assert.ok(
      content.includes("scripts/generate-version.js"),
      "Workflow must invoke scripts/generate-version.js to synchronize release assets"
    );
    assert.ok(
      content.includes("TAG_NAME="),
      "Workflow must construct dynamic semantic TAG_NAME"
    );
    assert.ok(
      content.includes("fetch-depth: 0"),
      "Workflow must fetch full git history to build commit log"
    );

    const scriptPath = path.join(ROOT_DIR, "scripts/generate-version.js");
    assert.ok(fs.existsSync(scriptPath), "scripts/generate-version.js must exist");
    const scriptContent = fs.readFileSync(scriptPath, "utf8");
    assert.ok(scriptContent.includes("version.json"), "Synchronizer must generate version.json");
    assert.ok(scriptContent.includes("git log"), "Synchronizer must extract git log history");
  });

  function extractIndentedBlock(yaml, headerPattern, childIndentSpaces) {
    const lines = yaml.split(/\r?\n/);
    const startIdx = lines.findIndex((line) => headerPattern.test(line));
    if (startIdx === -1) return null;

    const blockLines = [];
    const siblingOrParentRe = new RegExp(`^\\s{0,${childIndentSpaces - 1}}\\S`);
    for (let i = startIdx + 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.trim() !== "" && siblingOrParentRe.test(line)) {
        break;
      }
      blockLines.push(line);
    }
    return blockLines.join("\n");
  }

  await t.test("Deploy workflow separates build and deploy jobs with needs: build", () => {
    const jobsBlock = extractIndentedBlock(content, /^jobs:\s*$/, 2);
    assert.ok(jobsBlock !== null, "Workflow must define a jobs: section");

    const buildBlock = extractIndentedBlock(content, /^  build:\s*$/, 4);
    const deployBlock = extractIndentedBlock(content, /^  deploy:\s*$/, 4);
    assert.ok(buildBlock !== null, "Workflow must define a 'build' job under jobs:");
    assert.ok(deployBlock !== null, "Workflow must define a 'deploy' job under jobs:");

    assert.match(
      deployBlock,
      /^\s+needs:\s*build\b/m,
      "deploy job must declare 'needs: build'"
    );
    assert.ok(
      buildBlock.includes("actions/upload-pages-artifact"),
      "build job must run actions/upload-pages-artifact"
    );
    assert.ok(
      !deployBlock.includes("actions/upload-pages-artifact"),
      "deploy job must not run actions/upload-pages-artifact so re-runs do not upload duplicate artifacts"
    );
    assert.ok(
      deployBlock.includes("actions/deploy-pages"),
      "deploy job must run actions/deploy-pages"
    );
    assert.ok(
      !buildBlock.includes("actions/deploy-pages"),
      "build job must not run actions/deploy-pages"
    );
  });

  await t.test("Deploy workflow disables cancel-in-progress under concurrency", () => {
    const concurrencyBlock = extractIndentedBlock(content, /^concurrency:\s*$/, 2);
    assert.ok(concurrencyBlock !== null, "Workflow must define a concurrency: block");
    assert.match(
      concurrencyBlock,
      /^\s+cancel-in-progress:\s*false\b/m,
      "concurrency must set cancel-in-progress: false"
    );
  });

  await t.test("Deploy workflow retains required permissions and deploy environment", () => {
    const permissionsBlock = extractIndentedBlock(content, /^permissions:\s*$/, 2);
    assert.ok(permissionsBlock !== null, "Workflow must define a permissions: block");
    assert.match(permissionsBlock, /^\s+contents:\s*read\b/m, "permissions must include contents: read");
    assert.match(permissionsBlock, /^\s+pages:\s*write\b/m, "permissions must include pages: write");
    assert.match(permissionsBlock, /^\s+id-token:\s*write\b/m, "permissions must include id-token: write");

    const deployBlock = extractIndentedBlock(content, /^  deploy:\s*$/, 4);
    assert.ok(deployBlock !== null, "Workflow must define a 'deploy' job");
    assert.match(deployBlock, /^\s+environment:\s*$/m, "deploy job must declare environment:");
    assert.match(deployBlock, /^\s+name:\s*github-pages\b/m, "deploy environment must use github-pages");
    assert.ok(
      deployBlock.includes("url: ${{ steps.deployment.outputs.page_url }}"),
      "deploy environment must expose steps.deployment.outputs.page_url"
    );
  });
});
