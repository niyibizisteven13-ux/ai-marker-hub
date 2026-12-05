# Changelog

Entries describe source changes. They do not imply a change is merged or deployed.

## Unreleased (branch `claude/friendly-bardeen-2zmib4`)

### Security
- File previews: escape file names, MIME types, deck titles and spreadsheet/CSV text, and sanitise Word output, before it is rendered as HTML (`src/utils/fileProcessor.ts`). Regression tests added.

### Billing and AI
- Local IFA chat is no longer stopped by the profit guard; the admin pause still stops it (`usage.ts`).
- New `IFA_LOCAL_HOURLY_REQUESTS` (default 15) replaces the hard-coded cap.
- Usage summary exposes `ifaLocal`; the Usage page now says IFA chat uses no credits instead of advertising a credit bonus.
- Failures to record usage, and failed MoMo callback re-checks, are logged instead of swallowed. The callback `PUT` now validates the payment id like `POST`.

### Configuration and docs
- `.env.example`: `IFA_LOCAL_MODEL_ID` corrected to `ifa-afrique-4b`; cap documented; legacy promotion variable marked as such.
- Added `PLATFORM_AUDIT.md`, `IMPLEMENTATION_STATUS.md`, `ENGINEERING_ROADMAP.md`, `ARCHITECTURE.md`; status note on `docs/IFA_LOCAL_CHAT_DEPLOY.md`.

### Tests
- Added `file_processor_xss`, `env_example_ifa`, and three `usage_memory` tests.
- Fixed a race in the MoMo callback test and a stale expectation in `written_marks_route`.
