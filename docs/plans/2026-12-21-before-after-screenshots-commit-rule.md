# Implementation Plan: Before/After Screenshots & Exemption Citations in Commit Descriptions

## 1. Objective & Isolation Scope

* **Goal**: Update LocalJam's documentation standards so every UI/visual-affecting commit (and PR, where applicable) includes dual-coded `[BEFORE]`/`[AFTER]` screenshot references using repository-relative paths (plus Markdown image links in PR/Markdown contexts), while non-visual commits explicitly state a non-visual exemption line so omission is never silent.
* **Baseline Context**:
  * **Branch**: `main` (`HEAD` `2566e86`).
  * **Workspace Isolation**: The concurrent radio-connecting and diagnostics work (previously uncommitted across `./src/`, `./sw.js`, `./test/`, `./docs/artifacts/visual/radio-connecting-control/`, and `./docs/plans/2026-12-20-radio-connecting-hang-and-diagnostics.md`) has landed in `f8a2253..2566e86`, leaving only the 4 scoped documentation and plan files modified or untracked in the working tree. This task MUST leave all other files untouched and stage ONLY the 4 scoped documentation and plan files listed below.
  * **Public Repository Hygiene**: All tracked documentation and plan files MUST contain strictly repository-relative paths, zero absolute filesystem paths, zero GitHub alert syntax, and zero corporate or internal identifiers (enforced in part by `./test/hygiene.test.js`).

---

## 2. Task Dependency DAG

```text
  [Task 1: ./GEMINI.md] ───────────────────────┐
  [Task 2: ./docs/artifacts/visual/README.md] ─┼──► [Section 4: Verification & Hygiene] ──► [Section 5: Review & Commit]
  [Task 3: ./PROMPT.md] ───────────────────────┘
```

* **Parallelizable Tasks**: Tasks 1, 2, and 3 modify disjoint documentation files and can be applied in parallel.
* **Sequential Gates**: Full test and hygiene verification runs after all three files are updated, followed by independent subagent review and explicit user commit approval.

---

## 3. Scoped File Changes

### Task 1: Update `./GEMINI.md` (`L86-L97`, Visual Change Verification & Artifact Capture)

* **Files**: `./GEMINI.md` (`L87` and `L97`, `[MODIFIED]`).
* **Dependencies**: None (parallelizable with Tasks 2 and 3).
* **Design**:
  * Update `Trigger Criteria` (`L87`): Keep UI/visual changes mandatory for capture; clarify that purely non-visual changes (metadata parsers, storage engine algorithms, documentation, CI workflows, and non-UI utilities) are exempt from image capture **and must state an explicit non-visual exemption line in the commit description** (for example, `Visual verification: exempt (non-visual <scope> change)`), so omission is never silent.
  * Update `Mandatory Commit Description Citation` (`L97`): Require every UI/visual-affecting commit description (and PR description, if applicable) to include dual-coded `[BEFORE]` and `[AFTER]` screenshot references using repository-relative artifact paths (for example, `[BEFORE] ./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-before.png` and `[AFTER] ./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-after.png`) plus dual-coded Markdown image links (`![BEFORE: ...](...)` / `![AFTER: ...](...)`) in PR/Markdown contexts; require non-visual commits to include the explicit non-visual exemption note (`Visual verification: exempt (non-visual <scope> change)`); preserve the `[VISUAL CAPTURE: DEFERRED (HEADLESS ENVIRONMENT)]` clause with specific technical rationale when child process spawning is forbidden.
* **Exact Edit**:

```text
[BEFORE] ./GEMINI.md:L87
  - **Trigger Criteria:** Mandatory for any modification affecting UI layout, styling, typography, theme, modal sheets, controls, visualizer rendering, or animations. Purely non-visual changes (such as metadata parsers, storage engine algorithms, and non-UI utilities) are exempt.

[AFTER] ./GEMINI.md:L87
  - **Trigger Criteria:** Mandatory for any modification affecting UI layout, styling, typography, theme, modal sheets, controls, visualizer rendering, or animations. Purely non-visual changes (such as metadata parsers, storage engine algorithms, documentation, CI workflows, and non-UI utilities) are exempt from image capture and must state an explicit non-visual exemption line in the commit description (for example, `Visual verification: exempt (non-visual <scope> change)`), so omission is never silent.
```

```text
[BEFORE] ./GEMINI.md:L97
  - **Mandatory Commit Description Citation:** Any commit introducing or modifying visual UI elements must explicitly cite or link the before and after visual artifacts in the commit description using repository-relative paths (for example, `./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-before.png` and `-after.png`). If visual capture was deferred strictly due to a sandbox forbidding child process spawning, the commit description must explicitly record `[VISUAL CAPTURE: DEFERRED (HEADLESS ENVIRONMENT)]` along with the specific technical rationale.

[AFTER] ./GEMINI.md:L97
  - **Mandatory Commit Description Citation:** Every UI/visual-affecting commit description (and PR description, if applicable) must include dual-coded `[BEFORE]` and `[AFTER]` screenshot references using repository-relative artifact paths (for example, `[BEFORE] ./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-before.png` and `[AFTER] ./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-after.png`), plus dual-coded Markdown image links (`![BEFORE: ...](...)` and `![AFTER: ...](...)`) in PR/Markdown contexts. Purely non-visual commits must include an explicit non-visual exemption line (for example, `Visual verification: exempt (non-visual <scope> change)`). If visual capture was deferred strictly due to a sandbox forbidding child process spawning, the commit description must explicitly record `[VISUAL CAPTURE: DEFERRED (HEADLESS ENVIRONMENT)]` along with the specific technical rationale.
```

* **Steps**:
  - [ ] Edit `./GEMINI.md` lines `L87` and `L97` in-place.

---

### Task 2: Update `./docs/artifacts/visual/README.md` (`L77-L84`, `## Mandatory Commit Description Citation`)

* **Files**: `./docs/artifacts/visual/README.md` (`L77-L84`, `[MODIFIED]`).
* **Dependencies**: None (parallelizable with Tasks 1 and 3).
* **Design**: Synchronize `## Mandatory Commit Description Citation` with `./GEMINI.md` so contributors consulting the visual artifacts directory see identical rules for dual-coded `[BEFORE]`/`[AFTER]` paths, PR/Markdown image links, explicit non-visual exemption lines, and sandbox deferral notes.
* **Exact Edit**:

```text
[BEFORE] ./docs/artifacts/visual/README.md:L77-L84
## Mandatory Commit Description Citation

Any commit introducing or modifying visual UI elements must explicitly cite or link the before and after visual artifacts in the commit description using repository-relative paths:
- Baseline (Before): `./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-before.png`
- Modified (After): `./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-after.png`

If visual capture was deferred strictly due to a sandbox forbidding child process spawning:
- Explicitly record `[VISUAL CAPTURE: DEFERRED (HEADLESS ENVIRONMENT)]` in the commit description along with the specific technical rationale.

[AFTER] ./docs/artifacts/visual/README.md:L77-L87
## Mandatory Commit Description Citation

Every UI/visual-affecting commit description (and PR description, if applicable) must include dual-coded `[BEFORE]` and `[AFTER]` screenshot references using repository-relative paths:
- `[BEFORE] ./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-before.png`
- `[AFTER] ./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-after.png`
- In PR or rendered Markdown descriptions, also include dual-coded Markdown image links (`![BEFORE: ...](...)` and `![AFTER: ...](...)`).

For purely non-visual commits (with zero UI/visual changes), explicitly include a non-visual exemption line in the commit description (for example, `Visual verification: exempt (non-visual <scope> change)`) so omission is never silent.

If visual capture was deferred strictly due to a sandbox forbidding child process spawning:
- Explicitly record `[VISUAL CAPTURE: DEFERRED (HEADLESS ENVIRONMENT)]` in the commit description along with the specific technical rationale.
```

* **Steps**:
  - [ ] Edit `./docs/artifacts/visual/README.md` lines `L77-L84` in-place.

---

### Task 3: Update `./PROMPT.md` (`L291-L299`, Visual Change Verification & Artifact Capture Standards)

* **Files**: `./PROMPT.md` (`L292` and `L299`, `[MODIFIED]`).
* **Dependencies**: None (parallelizable with Tasks 1 and 2).
* **Design**: Synchronize `Trigger Criteria` (`L292`) and `Mandatory Commit Description Citation` (`L299`) in `./PROMPT.md` with `./GEMINI.md` so both authoritative specification documents remain consistent.
* **Exact Edit**:

```text
[BEFORE] ./PROMPT.md:L292
- **Trigger Criteria:** Mandatory for any modification affecting UI layout, styling, typography, theme, modal sheets, controls, visualizer rendering, or animations. Purely non-visual changes (such as metadata parsers, storage engine algorithms, and non-UI utilities) are exempt.

[AFTER] ./PROMPT.md:L292
- **Trigger Criteria:** Mandatory for any modification affecting UI layout, styling, typography, theme, modal sheets, controls, visualizer rendering, or animations. Purely non-visual changes (such as metadata parsers, storage engine algorithms, documentation, CI workflows, and non-UI utilities) are exempt from image capture and must state an explicit non-visual exemption line in the commit description (for example, `Visual verification: exempt (non-visual <scope> change)`), so omission is never silent.
```

```text
[BEFORE] ./PROMPT.md:L299
- **Mandatory Commit Description Citation:** Any commit introducing or modifying visual UI elements must explicitly cite or link the before and after visual artifacts in the commit description using repository-relative paths (for example, `./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-before.png` and `-after.png`). If visual capture was deferred strictly due to a sandbox forbidding child process spawning, the commit description must explicitly record `[VISUAL CAPTURE: DEFERRED (HEADLESS ENVIRONMENT)]` along with the specific technical rationale.

[AFTER] ./PROMPT.md:L299
- **Mandatory Commit Description Citation:** Every UI/visual-affecting commit description (and PR description, if applicable) must include dual-coded `[BEFORE]` and `[AFTER]` screenshot references using repository-relative artifact paths (for example, `[BEFORE] ./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-before.png` and `[AFTER] ./docs/artifacts/visual/<feature>/<scope>-<state>-<viewport>-after.png`), plus dual-coded Markdown image links (`![BEFORE: ...](...)` and `![AFTER: ...](...)`) in PR/Markdown contexts. Purely non-visual commits must include an explicit non-visual exemption line (for example, `Visual verification: exempt (non-visual <scope> change)`). If visual capture was deferred strictly due to a sandbox forbidding child process spawning, the commit description must explicitly record `[VISUAL CAPTURE: DEFERRED (HEADLESS ENVIRONMENT)]` along with the specific technical rationale.
```

* **Steps**:
  - [ ] Edit `./PROMPT.md` lines `L292` and `L299` in-place.

---

## 4. Verification & Hygiene Plan

* **Dependencies**: Tasks 1, 2, and 3 must complete before running verification.
* **Steps**:
  - [ ] Run the full test suite (`npm` is not assumed on `$PATH`, so invoke Node directly):
        `node --test`
        Confirm 100% pass rate, including `./test/hygiene.test.js` (`node --test test/hygiene.test.js`).
  - [ ] Run a targeted hygiene and sanitization scan across all 4 scoped files (`./GEMINI.md`, `./docs/artifacts/visual/README.md`, `./PROMPT.md`, `./docs/plans/2026-12-21-before-after-screenshots-commit-rule.md`) verifying:
        * Zero corporate/internal strings or tracking identifiers (`./test/hygiene.test.js` patterns plus internal host/tool names).
        * Zero GitHub alert syntax (`^\s*>\s*\[\!`).
        * Zero absolute filesystem paths, home-directory prefixes, temporary directory paths, or `file:` URIs (per `./GEMINI.md` sanitization standards).
  - [ ] Inspect `git status --short` and `git diff` to confirm only the 4 scoped documentation and plan files are modified or untracked (with zero unintended changes to `./src/`, `./sw.js`, `./test/`, `./docs/artifacts/visual/radio-connecting-control/`, or `./docs/plans/2026-12-20-radio-connecting-hang-and-diagnostics.md`, which landed in `f8a2253..2566e86`).
  - [ ] Confirm visual capture exemption: this change modifies documentation and standards only with zero UI/visual changes (`Visual verification: exempt (non-visual documentation update)`).

---

## 5. Pre-Commit Review & Commit Hygiene Plan

* **Dependencies**: Section 4 verification passes cleanly.
* **Steps**:
  - [ ] Dispatch an independent review subagent to audit the 4-file diff for consistency across `./GEMINI.md`, `./docs/artifacts/visual/README.md`, and `./PROMPT.md`, public-repo sanitization, and strict isolation from unrelated working-tree changes.
  - [ ] Present the diff summary, raw `node --test` output, hygiene scan results, and proposed commit message (including `Visual verification: exempt (non-visual documentation update)`) to the user and obtain explicit approval before running `git commit`.
  - [ ] When committing after user approval:
        * Use author identity `Varun Khaneja <git.bin@khaneja.org>`.
        * Stage ONLY the 4 scoped files explicitly:
          `git add -- GEMINI.md docs/artifacts/visual/README.md PROMPT.md docs/plans/2026-12-21-before-after-screenshots-commit-rule.md`
          (Never run `git add -A` or `git add .`; always maintain explicit 4-file staging discipline.)
        * Note that `.git/hooks/post-commit` automatically pushes `main` to `github-aawc` upon `git commit` (unless `LOCALJAM_NO_PUSH=1`, `NO_PUSH=1`, or `SKIP_PUSH=1` is set).
