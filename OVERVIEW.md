T3 Sidebar is a T3 Code-style inbox for Paseo. It organizes chats into Pinned, Active, Working, Snoozed and Settled shelves instead of a flat workspace list.

Settle a finished chat to park it without closing it. Snooze a chat until later while its agent keeps running in the background; it returns at the chosen time or early when a new approval, question, error or prompt needs you. Pin chats to keep them on top, and undo settle, snooze, pin or archive decisions from the brief Undo bar. A new message brings a settled chat back to Active automatically.

The look follows T3 Code directly. Pinned, Active and Working chats use three-line cards with a project icon, title, branch or model, diff stat, labels, pull request badge and provider mark. Snoozed and Settled chats use slim rows. Hovering a card swaps its status slot for Snooze and Settle controls; right-click opens the full menu for restore, pin, snooze, rename workspace, labels, copy path, archive chat and archive workspace. Section headers use T3 Code's hairline rule, count and chevron. Working and Waiting rows show live timers with T3 Code's status pulse.

Palettes come from T3 Code's own source. All six themes are bundled, each in light and dark, with sidebar surfaces, row states and status colors. When the companion T3 Themes plugin is active, T3 Sidebar detects which T3 palette Paseo is using and applies that theme's full role set. Under any other Paseo theme it falls back to T3 Code Light or Dark for the sidebar.

Search filters chats by title, project, workspace, model, branch and label, and a project picker narrows the list further. Display settings per device include showing subagents, showing the branch line and auto-settling idle chats after 7, 14 or 30 days. Destructive actions ask for confirmation. Undo restores the previous state.

T3 Sidebar requires Paseo 0.22.0 or later. It runs on desktop, web, iOS and Android. The desktop layout uses a compact header and a popup for Paseo's docked navigation; the compact layout keeps large touch targets and moves row actions into a sheet.

Triage state is stored in each chat's Paseo metadata under `t3-sidebar.state`, so decisions follow the chat across devices and hosts. Legacy settled flags are migrated automatically. The plugin reads chat, workspace and project summaries from connected online hosts. It never reads chat transcripts, sends messages, answers prompts or stops agents. Rename, labels and archive call Paseo only when you confirm them. No external network requests, accounts, telemetry or tokens are used.
