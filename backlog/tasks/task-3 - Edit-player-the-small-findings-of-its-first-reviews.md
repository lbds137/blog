---
id: TASK-3
title: 'Edit player: the small findings of its first reviews'
status: Done
assignee: []
created_date: '2026-12-26T05:56:15Z'
updated_date: '2026-12-28T04:53:21Z'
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
- [x] #1 The style allowlist checks the whole declaration, not only up to a second colon (src/player/data.ts, allowed)
- [x] #2 A script element in a post is left out of the player, so one with a src cannot run again (stage.ts toNode/toTree)
- [x] #3 The last-step check does not depend on Playback coming before Lightbox in [id].astro
- [x] #4 A note without text stops the build with a clear message
- [x] #5 .post-body > :last-child has no bottom margin
- [x] #6 Word-diff tables use small integers, or a lower cap (model.ts align)
- [x] #7 Stage.space measures a gap once per play, not on every frame
- [x] #8 Screen-reader users are told that this is a visual replay
- [x] #9 Tests cover open, close and browser history in playback.ts, and the lightbox caption move
- [x] #10 parse5 is in dependencies
- [x] #11 CLAUDE.md says where the edit-playback tool lives, without a private path
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
All eleven items were checked against the code; each was still open and is fixed.

- Style rules are tested on everything after the first colon; a script element is left out of the trees the player builds from; a note with no text stops the build naming the note.
- The last-step check no longer depends on script order: the page reading undoes the lightbox marks on still links, and attributes are compared in one order.
- The last element of a playback post has no bottom margin (the caret does not count). Word-diff tables use 32-bit integers. Gaps under an edit are measured once per step and again after a resize.
- Screen readers get a hidden sentence, on the start button and the bar, saying this is a visual replay.
- New happy-dom tests cover opening, closing, Escape, browser history, and the lightbox caption move.
- parse5 is a dependency. CLAUDE.md says the edit-playback tool is its own unpublished repository, with no path.

Checked in Chromium at 375, 412 and 1280px on the sample and two posts: the space above the post footer equals the footer margin before, during and after a replay, no sideways overflow, keyboard open and Escape return focus. No screen reader was run.
<!-- SECTION:NOTES:END -->
