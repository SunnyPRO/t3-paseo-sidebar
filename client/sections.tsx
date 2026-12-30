import { View } from "react-native";
import type { Preferences } from "../shared/preferences";
import { clusterByGroup, type ThreadGroup } from "../shared/groups";
import type { Flash, FlashMotion } from "./flash";
import type { GroupSection } from "./group";
import { byAge, shownWork, type Thread } from "./model";
import { TabRows } from "./tab-rows";
import { ThreadRow, type ThreadRowCallbacks } from "./row";
import { WorkList } from "./work-list";
import type { UI } from "./ui";

export type ListCluster = {
  key: string;
  /** Null for a single chat. */
  heading: { id: string; name: string; group: ThreadGroup | null; toggleKey: string; open: boolean } | null;
  /** Set when the chats list inside the first one, which is then also the first in `members`. */
  inside: { toggleKey: string; open: boolean } | null;
  members: readonly Thread[];
  shown: readonly Thread[];
};

/** A section's chats as they list: groups under a heading, or one heading per project. */
export function listClusters(
  section: GroupSection,
  threads: readonly Thread[],
  options: {
    byProject: boolean;
    /** `start` is how the heading begins, before anyone touches it. */
    isOpen: (toggleKey: string, start: boolean) => boolean;
  },
): ListCluster[] {
  const headed = (id: string, name: string, members: readonly Thread[], group: ThreadGroup | null): ListCluster => {
    // Set-aside groups start closed.
    const parked = section === "snoozed" || section === "settled";
    const toggleKey = parked ? `${section}:${id}` : id;
    const open = options.isOpen(toggleKey, !parked);
    return {
      key: `group:${section}:${id}`,
      heading: { id, name, group, toggleKey, open },
      inside: null,
      members,
      shown: open ? members : [],
    };
  };
  if (section === "active" && options.byProject) {
    const projects = new Map<string, Thread[]>();
    for (const thread of threads) {
      projects.set(thread.projectKey, [...(projects.get(thread.projectKey) ?? []), thread]);
    }
    return [...projects].map(([key, members]) =>
      headed(`project:${key}`, members[0]?.projectName ?? "No project", members, null),
    );
  }
  const place = (id: string, chats: readonly Thread[]): ListCluster => {
    const members = [...chats].sort(byAge);
    const toggleKey = `${section === "snoozed" || section === "settled" ? `${section}:` : ""}inside:${id}`;
    const nothing = members.length === 1 && members[0]!.openTabs.length === 0;
    const open = options.isOpen(toggleKey, false);
    return { key: `inside:${section}:${id}`, heading: null, inside: nothing ? null : { toggleKey, open }, members, shown: open ? members : members.slice(0, 1) };
  };
  // A chat and the chats it opened need a heading only where two of them are listed.
  const lone = new Set<string>();
  const listed = new Map<string, number>();
  for (const { group, openTabs } of threads) if (group) listed.set(group.id, (listed.get(group.id) ?? 0) + 1 + openTabs.length);
  for (const thread of threads) {
    if (thread.opened && listed.get(thread.group!.id) === 1) lone.add(thread.key);
  }
  const clusters = clusterByGroup(threads, (thread) =>
    thread.inside ? { id: `inside:${thread.inside}`, name: "" } : lone.has(thread.key) ? null : thread.group,
  ).map(({ group, members }): ListCluster =>
    members[0]!.inside
      ? place(members[0]!.inside, members)
      : group
        ? headed(group.id, group.name, members, group)
        : { key: members[0]!.key, heading: null, inside: null, members, shown: members },
  );
  // T3 Code's active inbox lists every group before the single chats.
  return section === "active" ? [...clusters.filter((c) => c.heading), ...clusters.filter((c) => !c.heading)] : clusters;
}

/** Remembers an open list of running work beside the open groups. */
export const workKey = (thread: Thread) => `work:${thread.key}`;

export function SectionRows({
  threads,
  empty,
  ui,
  selectedKey,
  show,
  now,
  variant = "card",
  nested = false,
  groupActive = false,
  draggable = false,
  flashes,
  replies,
  marked,
  picking = false,
  hideTabs = false,
  openWork = [],
  motion,
  callbacks,
  hideWork = false,
  below,
  settleBlocked = false,
  tabsOf,
}: {
  /** The line for the whole workspace lists it. */
  hideWork?: boolean;
  /** That line. */
  below?: React.ReactNode;
  /** Another chat in the workspace keeps these from being settled. */
  settleBlocked?: boolean;
  /** Chats whose tabs list here, when it is not these. */
  tabsOf?: readonly Thread[];
  /** `workKey` of the chats whose list of running work is open. */
  openWork?: readonly string[];
  marked: ReadonlySet<string>;
  picking?: boolean;
  /** A drag moves only chats, so the rows between them step aside. */
  hideTabs?: boolean;
  replies: ReadonlyMap<string, number>;
  flashes: ReadonlyMap<string, Flash>;
  motion: FlashMotion;
  nested?: boolean;
  groupActive?: boolean;
  draggable?: boolean;
  threads: readonly Thread[];
  empty?: React.ReactNode;
  ui: UI;
  selectedKey: string | null;
  show: Preferences;
  now: number;
  variant?: "card" | "slim";
  callbacks: ThreadRowCallbacks;
}) {
  const holders = tabsOf ?? threads;
  const tabs = nested && !hideTabs && holders.some(({ openTabs }) => openTabs.length > 0);
  return (
    <View>
      {threads.length === 0
        ? empty
        : threads.map((thread, index) => (
            <ThreadRow
              key={thread.key}
              thread={thread}
              selected={thread.key === selectedKey}
              show={show}
              now={now}
              ui={ui}
              variant={variant}
              nested={nested}
              last={index === threads.length - 1 && !tabs}
              groupActive={groupActive}
              draggable={draggable}
              settleBlocked={settleBlocked}
              below={
                !hideWork && Object.values(shownWork(thread, show)).includes(true) ? (
                  <WorkList
                    show={show}
                    thread={thread}
                    open={openWork.includes(workKey(thread))}
                    now={now}
                    ui={ui}
                    onToggle={() => callbacks.toggleWork(thread)}
                    onOpenChat={() => callbacks.openThread(thread)}
                  />
                ) : below
              }
              flash={flashes.get(thread.key)}
              marked={marked.has(thread.key)}
              picking={picking}
              repliedAt={replies.get(thread.key) ?? null}
              motion={motion}
              callbacks={callbacks}
            />
          ))}
      {tabs ? <TabRows threads={holders} active={groupActive} ui={ui} onOpen={callbacks.openTab} /> : null}
    </View>
  );
}
