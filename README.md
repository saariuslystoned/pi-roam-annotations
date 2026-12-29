# Annotations & Side Chat

Highlight any text in a Pi Roam conversation to queue inline annotations (**Add to chat**) or fork an instant,
context-preserving **Ask in side chat** pane beside your main conversation.

## Features

- **Highlight → Floating Action Pill**: Select any text in a conversation transcript to reveal **Add to chat** and
  **Ask in side chat** right above the highlight.
- **Add to chat (Inline Annotations)**:
  - Opens an inline composer anchored to the highlighted passage with a preview of the excerpt.
  - Press **Enter** to queue the annotation (with or without an inline note) and keep reading.
  - Highlights stay marked with numbered badges (`1`, `2`, …) and appear as removable chips right above the main
    composer (with a **With reply** tag when a note is attached).
  - Click any chip or badge to jump back to the highlight and edit the note.
  - Pressing **Enter** or clicking **Send** automatically bundles all queued annotations cleanly with your next message
    (preserving mentions, files, and queue/steer behavior), or click **Send** on the tray to send annotations on their
    own.
  - Unsent annotations are kept privately in `sessionStorage` for the current tab across soft reloads.
- **Ask in side chat (Forked Side Conversation)**:
  - Opens a quick inline prompt anchored to the highlight — press **Enter** to ask immediately or leave blank to open
    the side chat with the excerpt pre-quoted.
  - Forks a real Durable conversation on the session's worker from the current conversation's latest entry so the side
    chat inherits the full prior conversation context and model without polluting the main thread or subagents bar.
  - Opens natively in Pi Roam's side pane (`SideChatPane`) with a highlight context banner and Pi Roam's full
    `Transcript` and `SessionComposer`.

## Install

From a local folder, git repository, or npm (`keywords: ["pi-roam-plugin"]`):

```sh
pi-roam plugin install /path/to/pi-roam-annotations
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
