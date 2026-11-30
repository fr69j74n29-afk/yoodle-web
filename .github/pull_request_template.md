<!-- Review standard: yoodle-docs process/code-review-standard.md (private repo). This repo is public: no member names, IPs or secrets in PRs. -->

## What and why

<!-- One or two sentences. Link the yoodle-docs note if there is one. -->

## Checks

- [ ] **Automated checks are green** (Checks workflow on this PR)
- [ ] **AI review done** (Claude Code `/code-review` and, for sign-in / data / payments / SQL, `/security-review`); findings fixed or answered below
- [ ] **Tested on staging** (yoodle.ca/staging, test account) — phone and desktop if the UI changed
- [ ] **Database changes** (if any) are in `supabase/migrations/` in this PR, with the rollback written down, and applied to Supabase
- [ ] **Privacy / store forms** checked if this collects new data (privacy.html, App Store and Play forms)
- [ ] **`?v=` bumped** for every changed `js/` file (the checks enforce this)

## How to undo

<!-- Revert this PR? Turn a switch off in admin? Migration rollback SQL? -->
