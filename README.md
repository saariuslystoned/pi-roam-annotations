# Annotations & Side Chat

Highlight any text in a Pi Roam conversation to queue inline annotations (**Add to chat**) or fork an instant,
context-preserving **Ask in side chat** pane beside your main conversation.

## Features

- **Highlight → Floating Action Pill**: Select any text in a conversation transcript to reveal **Add to chat** and
  **Ask in side chat** right above the highlight.
- **Add to chat (Inline Annotations)**:
  - Opens an inline composer anchored to the highlighted passage with a preview of the excerpt.
  - Press **Enter** to queue the annotation (with or without an inline note) and immediately return focus to the main
    composer — keep typing, highlight more passages, or press **Enter** again to send right away.
  - Highlights stay marked via CSS Custom Highlight (`::highlight(saarius-annotations)`) with floating numbered badges
    (`1`, `2`, …) and appear as removable chips right above the composer (with a **With reply** tag when a note is
    attached).
  - Click any chip or badge to jump back to the highlight and edit its note.
  - Pressing **Enter** or clicking **Send** prepends all queued annotations cleanly at offset 0 as native Pi Roam quote
    cards with each inline reply underneath (preserving file uploads, `@` mentions, and queue/steer behavior).
  - Unsent annotations stay private in `sessionStorage` for the current tab across soft reloads.
- **Ask in side chat (Forked Side Conversation)**:
  - Opens a quick inline prompt anchored to the highlight — press **Enter** to ask immediately or leave blank to open
    the side chat with the excerpt pre-quoted.
  - Forks a real Durable conversation on the session's worker from the parent conversation's latest entry under a
    background anchor task, inheriting the full prior conversation context and model without polluting the main thread,
    read marks, or subagents bar.
  - Opens natively in Pi Roam's side pane (`SideChatPane`) with a highlight context banner, inherited model indicator,
    and Pi Roam's full `Transcript` and `Composer`.

## Install

From GitHub:

```sh
pi-roam plugin install git:github.com/saariuslystoned/pi-roam-annotations
```

Or from npm (once published):

```sh
pi-roam plugin install npm:@sm0ky/pi-roam-annotations
```

Or via **Add plugin** on the Pi Roam Plugins page.

## Development

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```
