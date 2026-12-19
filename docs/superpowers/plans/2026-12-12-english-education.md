# English education story regression Implementation Plan

> **For agentic workers:** Use test-driven-development to add and verify this regression guard task-by-task.

**Goal:** Prevent English education summaries from regressing to raw keys, incorrect capitalisation, or the truncated “primary” phrase.

**Architecture:** Verify the existing translation + grammar path in Vitest. No production changes, localization rewrites, balance edits, or changes to pending gameplay branches.

**Tech Stack:** TypeScript, Vitest.

**Spec:** The weekly playtest handoff dated 2026-12-12; one test-coverage improvement.

- [x] Add table-driven checks for primary, secondary, vocational, tertiary, and graduate using the actual English translation table and `enEdu`; cover the separate no-schooling line.
- [x] Verify RED with a temporary local mutation that drops the primary-school wording, then restore the original helper.
- [x] Verify GREEN in focused Vitest.
- [ ] Check the complete suite and Playwright in PR CI.
- [x] Scan the candidate changes with gitleaks.
