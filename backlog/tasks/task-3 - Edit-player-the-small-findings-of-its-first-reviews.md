---
id: TASK-3
title: 'Edit player: the small findings of its first reviews'
status: To Do
assignee: []
created_date: '2026-12-26T05:56:15Z'
labels:
  - player
dependencies: []
priority: low
ordinal: 3000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found by the reviews of #55 and #56; none shows on a post today.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The style allowlist checks the whole declaration, not only up to a second colon (src/player/data.ts, allowed)
- [ ] #2 A script element in a post is left out of the player, so one with a src cannot run again (stage.ts toNode/toTree)
- [ ] #3 The last-step check does not depend on Playback coming before Lightbox in [id].astro
- [ ] #4 A note without text stops the build with a clear message
- [ ] #5 .post-body > :last-child has no bottom margin
- [ ] #6 Word-diff tables use small integers, or a lower cap (model.ts align)
- [ ] #7 Stage.space measures a gap once per play, not on every frame
- [ ] #8 Screen-reader users are told that this is a visual replay
- [ ] #9 Tests cover open, close and browser history in playback.ts, and the lightbox caption move
- [ ] #10 parse5 is in dependencies
- [ ] #11 CLAUDE.md says where the edit-playback tool lives, without a private path
<!-- AC:END -->
