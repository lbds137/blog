---
id: TASK-2
title: Work out each post's description once
status: Deferred
assignee: []
created_date: '2026-12-23T02:37:34Z'
labels:
  - build
  - deferred
dependencies: []
priority: low
ordinal: 2000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Two small build-time leftovers from the review of #35; the output does not change. (1) src/pages/index.astro calls frontMatterDescription(post) twice per post: call it once in the map callback. (2) postDescription in src/lib.ts always computes excerpt(), even when the front matter has a description: return the front-matter one first. Trigger: the next code edit to either file. (Was the-night-house TASK-10.)
<!-- SECTION:DESCRIPTION:END -->
