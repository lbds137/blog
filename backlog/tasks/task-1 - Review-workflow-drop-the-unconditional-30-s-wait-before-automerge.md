---
id: TASK-1
title: 'Review workflow: drop the unconditional 30 s wait before automerge'
status: Deferred
assignee: []
created_date: '2026-12-23T02:37:30Z'
labels:
  - workflow
  - deferred
dependencies: []
priority: medium
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
claude-code-review.yml sleeps 30 s before it polls the checks; the-night-house has removed the same delay. Fix it the same way (only for Dependabot, or a short first poll). First check that the wait is still there: the file was synced to the shared review template since this was written. A PR that edits this file gets no automatic review and needs a hand merge. Trigger: the next edit to that workflow. (Was the-night-house TASK-7.)
<!-- SECTION:DESCRIPTION:END -->
