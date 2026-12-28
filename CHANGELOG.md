# Changelog

All notable changes to **T3 Sidebar** are recorded here.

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
