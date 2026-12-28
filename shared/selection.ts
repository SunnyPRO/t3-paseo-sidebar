/** T3 Code's thread selection: Ctrl or ⌘ click toggles, Shift click takes everything between. */
export type Selection = {
  keys: ReadonlySet<string>;
  anchor: string | null;
  /** What the last range from this anchor added, so the next one can replace it. */
  range: ReadonlySet<string>;
};

const NONE: ReadonlySet<string> = new Set();
export const NO_SELECTION: Selection = { keys: NONE, anchor: null, range: NONE };

/** The open chat looks selected, so a new selection starts from it. */
export function toggleKey(state: Selection, key: string, openKey: string | null): Selection {
  const keys = new Set(state.keys);
  if (keys.size === 0 && openKey !== null && openKey !== key) keys.add(openKey).add(key);
  else if (!keys.delete(key)) keys.add(key);
  if (keys.size === 0) return NO_SELECTION;
  const anchor = keys.has(key) ? key : state.anchor === key ? null : state.anchor;
  return { keys, anchor, range: anchor === state.anchor ? state.range : NONE };
}

export function selectRange(
  state: Selection,
  key: string,
  ordered: readonly string[],
  openKey: string | null,
): Selection {
  const anchor = state.keys.size === 0 ? openKey : state.anchor;
  const keys = new Set([...state.keys].filter((entry) => !state.range.has(entry)));
  const from = anchor === null ? -1 : ordered.indexOf(anchor);
  const to = ordered.indexOf(key);
  if (from === -1 || to === -1) return { keys: keys.add(key), anchor: key, range: NONE };
  const added = ordered.slice(Math.min(from, to), Math.max(from, to) + 1).filter((entry) => !keys.has(entry));
  return { keys: new Set([...keys, ...added]), anchor, range: new Set(added) };
}

/** Forgets chats that are gone. */
export function keepListed(state: Selection, listed: ReadonlySet<string>): Selection {
  const keys = new Set([...state.keys].filter((key) => listed.has(key)));
  if (keys.size === state.keys.size) return state;
  if (keys.size === 0) return NO_SELECTION;
  return { ...state, keys, anchor: state.anchor !== null && keys.has(state.anchor) ? state.anchor : null };
}
