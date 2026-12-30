<div align="center">
  <img src="assets/icon.png" width="84" height="84" alt="T3 Paseo Sidebar icon" />
  <h1>T3 Paseo Sidebar</h1>
  <p><strong>T3 Code's inbox, rebuilt for Paseo.</strong> Pinned, Active, Working, Snoozed and Settled chats with T3 Code's rows, status slots, colors and motion.</p>
  <p>
    <img src="https://img.shields.io/badge/Paseo-%E2%89%A5%200.22.0-346bf1?style=flat-square" alt="Paseo 0.22.0 or later" />
    <img src="https://img.shields.io/badge/license-MIT-00bc7d?style=flat-square" alt="MIT license" />
    <img src="https://img.shields.io/badge/platforms-Desktop%20%C2%B7%20Web%20%C2%B7%20iOS%20%C2%B7%20Android-27272a?style=flat-square" alt="Platforms: Desktop, Web, iOS, Android" />
  </p>
  <p>
    <a href="#install">Install</a> ·
    <a href="#features">Features</a> ·
    <a href="#the-t3-code-look">The T3 Code look</a> ·
    <a href="#privacy-and-data">Privacy and data</a> ·
    <a href="CHANGELOG.md">Changelog</a>
  </p>
</div>

![T3 Paseo Sidebar in T3 Code Dark and T3 Code Light](assets/sidebar.png)

T3 Paseo Sidebar turns Paseo's sidebar into a T3 Code-style inbox for agents. Finished work leaves your way with **Settle**. Work that can wait hides behind **Snooze** until its timer fires or a new request needs you. Running agents stay in a **Working** shelf with live timers. The look is not a loose inspiration: the palette, card rows, slim shelves, section headers, status labels and hover slot are ported from T3 Code's source.

![Dragging a chat into a group, the menu for several selected chats, and the details card](assets/actions.png)

![On a phone: the list, a chat dragged by a finger, and the bar that leads back to pinned chats](assets/phone.png)

## Install

Requires Paseo **0.22.0 or later** on the daemon and app, with plugins enabled.

Install from the Paseo Plugin Registry (search **T3 Paseo Sidebar** under **Settings → Plugins**):

```bash
paseo plugin add SunnyPRO/t3-paseo-sidebar
```

Or install from GitHub:

```bash
paseo plugin add github:SunnyPRO/t3-paseo-sidebar
```

For local development, install the checkout directory and reload after edits:

```bash
paseo plugin add /path/to/paseo-t3-sidebar
paseo plugin reload t3-paseo-sidebar
```

Open T3 Paseo Sidebar from the sidebar launcher, **Settings → Sidebar → Sidebar view**, or the Command Center (**Toggle T3 Paseo Sidebar**). Approve the plugin in Paseo when prompted. The original T3-Sidebar plugin can stay installed because this one uses the plugin id `t3-paseo-sidebar`; simply pick **T3 Paseo Sidebar** as the active sidebar view.

## Features

### A T3 Code inbox, not a flat chat list

| Section | What lands there |
| --- | --- |
| **Pinned** | Chats you pinned from the context menu. Pinned chats stay on top even when working or snoozed. |
| **Active** | Chats that need you now, including approvals, questions, failures and unread completions. |
| **Working** | Chats outside a group whose agents are running or waiting on background work, workflows or subagents, with a live elapsed timer. |
| **Snoozed** | Chats parked until a chosen time. They keep running in the background and wake early on a new approval, question, error or prompt. |
| **Settled** | Chats you finished for now. A new turn brings them back, whether you, another agent or a schedule started it, and so does a question, an approval or an error. |

- **Card rows and slim shelves** — Pinned, Active and Working use T3 Code's three-line card: project icon and name on top, title in the middle, machine, branch, diff stat, labels, PR badge and provider icon underneath. Read chats step back. Snoozed and Settled use T3 Code's 36px slim rows.
- **Hover swaps the status slot** — Move the pointer over a row and its right-hand status/time is replaced by T3 Code's Snooze and Settle controls, plus a menu button. On touch devices use the `…` button or long-press.
- **Know which chat made the sound** — A row blinks, pulses or waves for three seconds when its chat changes state; pick the motion or turn it off in settings. A chat that answered and went on working keeps a green **Replied … ago** mark until you open it. Closed groups and shelves show the mark for the chats inside.
- **Drag to organize** — Drag a chat to sort it, pin it, put it in a group, settle it or bring it back. Drag a heading to move the group. Working chats can be sorted too; one keeps its place until you send it a message. With a mouse, just drag, and Escape cancels. With a finger, hold the row until it lifts, then move; letting go without moving opens its menu.
- **Pinned chats stay in reach** — When you scroll past your pinned chats, a small bar at the top names them and shows how they are doing. Press it to go back up. While Working is closed, its heading also says how many pinned chats work.
- **Plugins behind one icon** — On phones, an icon beside Search opens the pages of plugins it knows (Agent Inbox, Agent Observatory, Better Paseo, Generative UI, Agent Tree), so Paseo's own **Plugins** line can be hidden.
- **Select several** — Ctrl/⌘ click adds a chat, Shift click takes everything between, Escape ends the selection. Right-click a selected chat, or use the bar under the list, to act on all of them. On a phone, tap the select button beside Search, tap the chats, then **Group…** or **Actions…**.
- **Details on hover** — Rest the mouse on a row to see its status, folder, branch, changes, pull request, model and running subagents in full. On a phone, hold a finger on the row: the phone ticks and the details appear. Let go and they stay at the top of the chat's menu; move and you drag the chat.
- **Swipe to settle** — On a phone, swipe a chat to the right until the strip turns green and the phone ticks, then let go. **Undo** brings it back. Swiping a settled chat restores it. A pin only shows on a phone; **Tap a pin to unpin** in settings makes it a button. Swiping left still closes the sidebar.
- **Subagents and Ultracode** — Beside the agent's mark, a robot counts running workflows and subagents; when only background tasks run, a terminal icon counts those. Another icon shows that Ultracode is on. **2+** means at least two: some may have started before the app was opened, and Paseo does not tell plugins how many. If the workspace also has a terminal open, a workflow that started before the app was opened may not show. Turn on **Show subagents** to open a chat to the names of its running workflows and subagents; a workflow is one line, without the agents inside it. **Show background tasks** adds the commands and monitors a chat left running to the same line.
- **Right-click for everything else** — Settle or restore, pin or unpin, snooze, copy the workspace path, rename the workspace, edit labels, archive the chat, or archive the workspace. Destructive actions confirm first.
- **Undo** — Settle, snooze, pin and archive decisions show an Undo bar for a few seconds.
- **Needs you** — An optional bell beside the search counts the chats that wait for an answer or approval or have failed, on all machines, and shows only those. **Alt+Shift+N** opens the next one; change the keys under **Settings → Shortcuts**.
- **Search and project filter** — Filter by title, project, workspace, model, branch or label, and narrow the list to one project.

### Groups and workspaces

- **Groups** — Right-click a chat and choose **Add to group…**, or drag it there. Chats opened by another chat join its group by themselves. This is a Labs feature in T3 Code, off by default there; here it is on, and **Thread groups** in settings turns it off. Groups can be pinned, snoozed, settled, renamed or ungrouped as one.
- **Collapsed groups** — A chat that works stays in its group. A collapsed group hides all its chats and shows how many there are, their subagents together and their most urgent status.
- **By project** — **Group by project** lists active chats under project headings instead.
- **By workspace** — **Group by workspace** makes one group of everything open in a workspace: its chats, terminals, files and other tabs. Terminals come from every connected machine, the other tabs from this device and the machine the plugin was loaded from.
- **Inside the first chat** — The same without a heading: the first chat of a workspace opens as usual and the line under it opens to the rest. Settling, snoozing, pinning or moving that chat takes the whole workspace along.

### Make it yours

Everything here is optional.

- **Settings with a live preview** — Every change shows at once on sample chats. Choose the palette, the row size (three, two or one line), what each row shows (machine, branch, changes, commits, labels, pull request, agents), whether Working has its own section, the evening and morning hours for Snooze, and when chats settle by themselves: after 3, 7, 14 or 30 idle days, or when their pull request is merged. The preview stays beside the settings while you scroll; in a narrow window it is above them. Settings are per device.
- **Colors** — **Match Paseo** follows whatever theme Paseo uses. Or give only the sidebar one of T3 Code's six palettes, or Paper, Terminal or High contrast.
- **Styles** — One choice sets corners, cards, row size, status and motion: T3 Code, Calm, Colorful or Compact. Your own mix is kept to go back to.
- **Status looks** — Besides T3 Code's small mark, a chat's status can color its whole row, be a gradient on the right or left, or a large mark cut off by the right or left edge. **Moving status** moves it while a chat works or waits; it is off by default and never plays with reduced motion. **Status animation** is Fast (switches at once, costs less) or Smooth (fades from one state to the next).
- **Shapes and font** — Square, soft or round corners, chats on cards, a colored edge for the state of a chat, and a rounded font (not in the Android app).

### Built to feel like T3 Code

- **Status presentation** — Working, Waiting, Approval, Input, Failed, Done and Needs you each have T3 Code's label, icon and foreground color. The marks stand still unless you turn on **Moving status**: T3 Code dropped its pulse in August 2026, because an endless animation keeps the screen redrawing.
- **Docked shelves** — Working, Snoozed and Settled stay at the bottom of the sidebar while the inbox scrolls above them. T3 Code scrolls them with the list; this plugin keeps them in view when there is room.
- **Project icons and provider marks** — Project tiles use Paseo's own project favicon/initial component, and provider marks sit muted at the right edge of the meta line.
- **T3 Code motion** — Row surfaces cross-fade, menus step in by 4px, the section chevron rotates, and `prefers-reduced-motion` turns the motion off.
- **Responsive** — Desktop and mobile share the same rows; the compact layout uses 44px touch targets, keeps the status visible and moves actions into a sheet. In a short sidebar the shelves scroll with the inbox, so the inbox always has room.

## The T3 Code look

T3 Paseo Sidebar carries all six T3 Code palettes directly from
[`pingdotgg/t3code`](https://github.com/pingdotgg/t3code) at commit
`3b87bfebe25f9d3f5ae9ea896f9503f25833e4a6`, converted from `oklch()` to hex and generated by
[`scripts/generate-t3-palettes.py`](scripts/generate-t3-palettes.py):

- T3 Code Light / Dark
- T3 Chat Light / Dark
- T3 Grove Light / Dark
- T3 Ocean Light / Dark
- T3 Ember Light / Dark
- T3 Iris Light / Dark

Each palette includes the full T3 role set the sidebar needs: sidebar background, foreground and muted foreground, control surface, row hover/active/selected, accent, warning, error, success, info and indigo status colors. These are T3 Code's values, not approximations.

**How it resolves your theme.** Paseo's plugin API exposes eleven generic theme tokens. T3 Paseo Sidebar fingerprints those tokens against all six T3 Code palettes. When a T3 Code palette is active, it recovers that theme's full role set, including sidebar whites and warning/error forecolors that Paseo does not pass to plugins. Under any other Paseo theme, the sidebar is made from that theme's own colors: its background, text, border, accent and status colors, with the same steps for hovered and open rows as Paseo's own sidebar. Paseo does not tell plugins its exact sidebar color. The sidebar knows it for Paseo's built-in themes and follows Paseo's default for the rest, so a theme whose author chose a special sidebar color can differ there. For T3 Code's black or white under any theme, choose **T3 Code** under **Colors**.

**Theme the whole app (optional).** Install the companion **T3 Themes** plugin and choose a T3 Code entry under **Settings → Appearance**:

```bash
paseo plugin add matchy233/t3-themes
paseo plugin reload t3-themes
```

After approving it in Paseo, select **T3 Code Dark** or **T3 Code Light** (or any of the other five pairs). T3 Paseo Sidebar then uses the matching palette automatically. Or pick any of the six for the sidebar alone under **T3 Paseo Sidebar settings → Look**.

You can also reproduce the palette file yourself:

```bash
curl -fsSL https://raw.githubusercontent.com/pingdotgg/t3code/main/packages/shared/src/themePalettes.ts -o /tmp/themePalettes.ts
python3 scripts/generate-t3-palettes.py /tmp/themePalettes.ts <commit>
```

### Pictures and tests

`showcase/` runs the real sidebar on a made-up host. In that folder, `npm install` and `node build.mjs`, then `node test.mjs` drives every action and `node images.mjs` makes the pictures above. Set `CHROMIUM` to use a browser you already have.

## Privacy and data

- **Reads** chat, workspace and project summaries from connected online Paseo hosts: titles, providers, models, status, pending request kinds, timestamps, branches, labels, diff stats and pull-request summaries, and which terminals are open there. With a **Workspaces** option on, also the titles of terminals and open tabs. On phones also the list of installed plugins, for the icon that opens their pages.
- **Writes** your triage decisions to the chat's Paseo metadata under `t3-sidebar.state`, `t3-sidebar.group`, `t3-sidebar.order` and `t3-sidebar.auto` (what automatic settling last did). Settled, snoozed and pinned states follow the chat across devices and hosts. Legacy `thread-inbox.settled` metadata is read and migrated automatically.
- **Only explicit actions change Paseo.** Rename, labels, archive chat and archive workspace call Paseo's APIs after you confirm them in the menu. T3 Paseo Sidebar never sends messages, answers prompts or reads chat transcripts. Archiving a chat that is still working stops it.
- **No network calls.** The plugin makes no external requests. Its palettes are bundled at build time; no telemetry, accounts or tokens.
- **Device preferences** (everything on the settings screen, and which sections and groups are open) stay on the device and never sync.

Auto-settle only changes T3 Paseo Sidebar's inbox state while the sidebar is open. It never archives, stops or edits a chat.

## Compatibility

- Paseo 0.22.0 or later.
- Desktop, web, iOS and Android. On desktop web the header hides Paseo's native sidebar search and new-workspace buttons and docks the native navigation list into a popup under the toolbar. Compact layouts keep Paseo's standard navigation.
- Searches and filters match titles, project and workspace names, providers, models, branches and labels. Message-content search is not included.

## Credits and license

T3 Paseo Sidebar is MIT licensed; see [LICENSE](LICENSE). T3 Code palette values and sidebar design cues come from
[pingdotgg/t3code](https://github.com/pingdotgg/t3code), MIT, copyright T3 Tools Inc.; its license is in
[LICENSE.upstream-t3code](LICENSE.upstream-t3code). Paseo logos and provider icons are covered by
[LICENSE.paseo](LICENSE.paseo). The original T3-Sidebar by safouane2de-del and the bb-plugin-t3sidebar design lineage by Michael Yong ([LICENSE.upstream](LICENSE.upstream)) are credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

T3 Paseo Sidebar is unofficial and is not affiliated with or endorsed by T3 Tools Inc. or Paseo.
