# Changelog

All notable changes to **T3 Paseo Sidebar** are recorded here.

## 2.1.1 - 2026-12-28

- A chat whose reply ended while a workflow or Claude's own subagents still run now shows Waiting, stays in Working and cannot be settled by accident. Before, it looked finished.
- The number beside the agent's mark now counts workflows and subagents, without background commands, which have their own line in the details and their own icon when nothing else runs. "2+" means at least two: some may have started before the app was opened, and Paseo does not tell plugins how many.

## 2.1.0 - 2026-12-28

- The plugin is now called T3 Paseo Sidebar and its id is `t3-paseo-sidebar`, so it can be installed beside the original T3-Sidebar. Pins, groups and settled chats carry over; choose the sidebar and its display settings again on each device.
- Working, Snoozed and Settled are docked at the bottom again instead of scrolling out of view, and remember whether they are open.
- Added named chat groups that expand and collapse, with pin, snooze, settle, rename and ungroup for the whole group, and an optional "Group by project" view. Chats opened by another chat join its group by themselves. Groups are a Labs feature in T3 Code; here they are on and can be turned off.
- Drag chats and groups with a mouse or a finger to sort, pin, group, settle or restore them, and sort Working chats among themselves. The order is saved with the chat.
- A bar at the top names your pinned chats when they are scrolled out of view, and brings you back to them.
- The settings screen has a live preview and new settings: palette, row size (three, two or one line), what each row shows, Working section, details card, snooze hours, settling after 3 days or when a pull request is merged.
- On phones: hold a row for a tick and its details, let go for its menu or move to drag it, swipe right to settle, and shelves that scroll with the inbox when the sidebar is short. Projects without a picture have the same two-letter tile as on desktop, and the empty space above Paseo's buttons is gone.
- A settled chat comes back when any new turn starts, also one started by another agent or a schedule, as in T3 Code.
- On phones, an icon beside Search opens plugin pages, so Paseo's Plugins line can be hidden.
- Faster with many chats: only what changed is loaded and drawn again. On phones the sidebar closes at once when you open a chat, and working chats no longer pulse, as in T3 Code.
- Select several chats with Ctrl/⌘ click or Shift click, or the select button beside Search on a phone, and settle, snooze, pin, group or archive them together.
- Rest the mouse on a chat to see its details in full: status, folder, branch, changes, pull request, model, running subagents, and how long it has been working.
- A chat that answered and went on working keeps a green "Replied … ago" mark until you open it, so you can see which chat made the sound.
- Rows blink, pulse or wave when a chat changes state. Choose the motion, or none, in settings.
- Rows show how many subagents and background tasks run, and whether Ultracode is on, next to the agent's mark.
- Pinned chats have a clear pin you can click to unpin, and no longer fade.
- Pull requests show their number and whether they are open, draft, closed or merged.
- With a mouse, holding a row still no longer opens its menu; right-click does.
- Every card and grouped chat shows the machine it runs on, as T3 Code does.
- Matched rows to current T3 Code: tinted two-letter project monograms, dimmed read chats, colored Claude mark, and no "Active" header.
- The undo bar no longer covers the shelves.

## 2.0.0 - 2026-12-28

### Added

- **Full T3 Code inbox** with Pinned, Active, Working, Snoozed and Settled shelves, collapsible section headers, project filtering and search across title, project, workspace, provider, model, branch and labels.
- **T3 Code design ported from source**:
  - all six T3 Code palettes (T3 Code, T3 Chat, T3 Grove, T3 Ocean, T3 Ember, T3 Iris) in light and dark, generated from `pingdotgg/t3code` at commit `3b87bfebe25f9d3f5ae9ea896f9503f25833e4a6` into `shared/t3-palettes.ts`;
  - active T3 palette detection through Paseo's plugin theme tokens, with exact full role sets including sidebar states, warning, error, success, info and indigo colors;
  - three-line card rows for Pinned, Active and Working chats and 36px slim rows for Snoozed and Settled chats;
  - project favicons via Paseo's ProjectIcon, provider marks, branch or model meta, diff stats, PR badges and labels;
  - T3 Code status labels and colors for Working, Waiting, Approval, Input, Failed, Done and Needs you, plus the `status-pulse` working animation;
  - T3 Code's hover-slot swap to Snooze and Settle controls, section header rule, empty-state outline buttons and `step-in` menu motion with reduced-motion support.
- **Snooze** with presets (1 hour, 3 hours, this evening, tomorrow, next Monday), custom duration or exact date and time, and indefinite snoozing. A snoozed chat wakes at its timer or early on a new approval, question, error or prompt.
- **Settle and auto-settle** with an optional 7, 14 or 30 day idle threshold. Settling parks a chat without archiving, closing or stopping it, and a new prompt or error reopens it.
- **Pin, rename workspace, edit labels and archive** from the thread menu. Archiving a chat or workspace asks for confirmation.
- **Undo bar** for triage actions.
- **Per-device preferences** for showing subagents, showing the branch line and auto-settle.
- **Compact mobile layout** with 44px touch controls and an ellipsis action button.
- **T3 Sidebar settings screen** with palette detection status and display options, plus launcher badge and Command Center entries.

### Changed

- Split the single-file 1.x sidebar into `client/data.ts`, `model.ts`, `row.tsx`, `sidebar.tsx`, `menus.tsx`, `ui.tsx`, `settings-screen.tsx` and `sidebar-item.tsx`.
- Raw host directory queries now combine Paseo's agent, workspace and project data with optimistic metadata patches and live observations.
- Replaced the old settled-only metadata with structured versioned `t3-sidebar.state` records; legacy `thread-inbox.settled` flags are read and migrated.
- Plugin id is now `t3-sidebar`, so it can be installed alongside the original `thread-inbox` plugin.

### Fixed

- Settled state no longer clears just because a chat is read; it holds until a new prompt or error.
- Snooze no longer ends early just because the agent finishes working; it wakes only at its timer or on a request, error or new prompt.
- Pending questions and approvals stay visible in Active instead of being hidden in Working.
- Subagents are hidden by default to match T3 Code's top-level chat list.
- Light theme logo now follows the foreground color instead of rendering white on a light surface.

## 1.1.0

- Added a right-click context menu with settle, restore, copy workspace path, rename and pin workspace, edit labels and archive workspace.
- Removed sidebar divider lines.

## 1.0.0

- Initial T3-Sidebar release for Paseo with search, project filtering, a Working section and a Settled shelf.
