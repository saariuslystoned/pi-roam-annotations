# Changelog

## [0.1.1]

- Fixed Side Chat scroll jump on send (added `contain: size` on `.sidePane`, batched tray clear + submit in the same
  frame, and cleanly re-pinned scroll to the bottom on send).
- Prohibited nested **Ask in side chat** inside a Side Chat pane (matching Claude, Codex, and Antigravity; **Add to
  chat** remains available).
- Added a crisp floating circular Jump-to-bottom (`↓`) button centered above the composer/tray whenever scrolled away
  from the bottom, replacing the duplicate square button.

## [0.1.0]

- Added highlight-to-annotate (**Add to chat**) with inline note popover, CSS Custom Highlight + numbered badges,
  removable composer chips tray, inline editing, Enter → Enter quick-send flow, and automatic pre-submit bundling.
- Added **Ask in side chat** backed by a session-worker Durable conversation fork (`SideChats`) and native
  `SideChatPane` side view inheriting the main session's model and context.
