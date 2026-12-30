/// <reference lib="dom" />
import { Platform } from "react-native";
import { moveRules } from "./turning";

/** Rules React Native styles cannot express. Runs on every web layout, including compact. */
export function installSidebarStyles(): (() => void) | undefined {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const style = document.createElement("style");
  const mark = '[data-testid="t3-sidebar-project-mark"]';
  const image = '[data-testid="t3-sidebar-project-image"]';
  style.textContent = [
    // Paseo draws a solid lettered tile when a project has no image; T3 Code's monogram replaces it.
    `${mark} > ${image}:not(:has(img)) { visibility: hidden; }`,
    `${mark}:has(> ${image} img) > [data-testid="t3-sidebar-monogram"] { visibility: hidden; }`,
    ...moveRules(),
    '[data-testid="t3-sidebar-dimmed-mark"] { filter: grayscale(1); }',
  ].join("\n");
  document.head.append(style);
  return () => style.remove();
}

export function dockNavigation() {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const searchStyle = document.createElement("style");
  // Our header carries its own search/new-chat controls while this view is open.
  searchStyle.textContent = [
    '[data-testid="t3-sidebar-layout"] input:focus { outline: none; }',
    '#sidebar-search, #sidebar-global-new-workspace { display: none !important; }',
    // T3 Code motion, trimmed to what contributes to the sidebar:
    // hover rows cross-fade their surface, and menus step in by 4px.
    '[data-testid="t3-sidebar-layout"] div:has(> [data-testid^="t3-sidebar-row-"]) { transition: background-color 120ms ease, border-color 120ms ease; }',
    '[data-testid="t3-sidebar-layout"] [data-testid^="t3-sidebar-row-"] { transition: opacity 120ms ease; }',
    '[data-testid="t3-sidebar-thread-menu"], [data-testid="t3-sidebar-project-picker"] { animation: t3-sidebar-step-in 140ms cubic-bezier(0.2, 0, 0, 1); }',
    '@keyframes t3-sidebar-step-in { from { opacity: 0; transform: translateY(4px); } }',
    '@media (prefers-reduced-motion: reduce) { [data-testid="t3-sidebar-layout"] * { animation: none !important; transition: none !important; } }',
  ].join("\n");
  document.head.append(searchStyle);
  let cleanup = mountNavigation();
  const observer = new MutationObserver(() => {
    cleanup = mountNavigation();
    if (cleanup) observer.disconnect();
  });
  if (!cleanup) observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    cleanup?.();
    searchStyle.remove();
  };
}

function findSidebar() {
  const marker = document.querySelector('[data-testid="t3-sidebar-layout"]');
  let sidebar = marker?.parentElement;
  while (sidebar && !sidebar.querySelector('[data-testid="sidebar-footer-bottom-line"]')) {
    sidebar = sidebar.parentElement;
  }
  return sidebar;
}

export function openAddProject() {
  return clickSidebarAction("sidebar-add-project");
}

export function openNewChat() {
  return clickSidebarAction("sidebar-global-new-workspace");
}

function clickSidebarAction(testId: string) {
  if (Platform.OS !== "web") return false;
  const trigger = findSidebar()?.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (!trigger) return false;
  trigger.click();
  return true;
}

export function navigateHistory(direction: "back" | "forward") {
  if (Platform.OS !== "web") return;
  if (direction === "back") window.history.back();
  else window.history.forward();
}

function mountNavigation() {
  const sidebar = findSidebar();
  const button = sidebar?.querySelector<HTMLElement>('[data-testid="t3-sidebar-navigation"]');
  const navigation = sidebar?.querySelector<HTMLElement>('[data-testid="sidebar-nav-scroll"]');
  if (!button || !navigation) return;
  const separator = sidebar?.querySelector<HTMLElement>('[data-testid="sidebar-nav-separator"]');
  const footer = sidebar?.querySelector<HTMLElement>('[data-testid="sidebar-footer"]');
  const previousFooterBorder = footer?.style.borderTopWidth;
  if (footer) footer.style.borderTopWidth = "0px";
  const previousNav = navigation.style.cssText;
  const previousSeparator = separator?.style.display;
  const menuId = navigation.id || "t3-sidebar-native-navigation";
  const previousId = navigation.id;
  navigation.id = menuId;
  button.setAttribute("aria-controls", menuId);
  button.setAttribute("aria-expanded", "false");
  navigation.style.display = "none";
  if (separator) separator.style.display = "none";

  function setOpen(open: boolean) {
    if (!navigation || !button) return;
    button.setAttribute("aria-expanded", String(open));
    navigation.style.cssText = previousNav;
    navigation.style.display = open ? "flex" : "none";
    if (!open) return;
    const bounds = button.getBoundingClientRect();
    const panel = sidebar?.querySelector('[data-testid="t3-sidebar-layout"]')?.getBoundingClientRect();
    if (!panel) return;
    const background = getComputedStyle(navigation.parentElement ?? navigation).backgroundColor;
    Object.assign(navigation.style, {
      position: "fixed", left: panel.left + 6 + "px",
      top: bounds.bottom + 4 + "px",
      width: Math.max(0, panel.width - 12) + "px",
      maxHeight: Math.max(0, Math.min(window.innerHeight - bounds.bottom - 12, 360)) + "px",
      zIndex: "1000", backgroundColor: background === "rgba(0, 0, 0, 0)" ? "Canvas" : background,
      borderRadius: "8px", boxShadow: "0 4px 20px #0006",
      border: "1px solid #8885", overflowY: "auto",
    });
  }

  const toggle = () => {
    const open = button.getAttribute("aria-expanded") !== "true";
    setOpen(open);
    if (open) navigation.querySelector<HTMLElement>('button,[role="button"]')?.focus();
  };
  const reposition = () => {
    if (button.getAttribute("aria-expanded") === "true") setOpen(true);
  };
  const closeOutside = (event: PointerEvent) => {
    if (event.target instanceof Node && !button.contains(event.target) && !navigation.contains(event.target)) setOpen(false);
  };
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && button.getAttribute("aria-expanded") === "true") {
      setOpen(false);
      button.focus();
    }
  };
  const closeAfterSelection = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('button,[role="button"]')) setOpen(false);
  };
  button.addEventListener("click", toggle);
  navigation.addEventListener("click", closeAfterSelection);
  document.addEventListener("pointerdown", closeOutside);
  document.addEventListener("keydown", closeOnEscape);
  window.addEventListener("resize", reposition);
  return () => {
    button.removeEventListener("click", toggle);
    button.removeAttribute("aria-controls");
    button.removeAttribute("aria-expanded");
    navigation.removeEventListener("click", closeAfterSelection);
    navigation.style.cssText = previousNav;
    navigation.id = previousId;
    if (separator) separator.style.display = previousSeparator ?? "";
    if (footer) footer.style.borderTopWidth = previousFooterBorder ?? "";
    document.removeEventListener("pointerdown", closeOutside);
    document.removeEventListener("keydown", closeOnEscape);
    window.removeEventListener("resize", reposition);
  };
}

/** The font `RoundedFont` draws with where the system has none. */
export const ROUNDED_FAMILY = "T3 Sidebar Rounded";
let roundedLoaded = false;

/** Adds the bundled rounded font to the page, once. */
export function loadRoundedFont(parts: readonly { range: string; data: string }[]) {
  if (Platform.OS !== "web" || roundedLoaded || typeof FontFace === "undefined") return;
  roundedLoaded = true;
  for (const { range, data } of parts) {
    const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
    (document.fonts as unknown as Set<FontFace>).add(new FontFace(ROUNDED_FAMILY, bytes, { weight: "200 1000", unicodeRange: range }));
  }
}

/**
 * How wide `view` can grow to the right inside the page that scrolls it. Paseo keeps settings in a
 * narrow column and leaves the rest of a wide window empty.
 */
export function watchRoom(view: unknown, onRoom: (width: number) => void): (() => void) | undefined {
  if (Platform.OS !== "web" || !(view instanceof HTMLElement)) return;
  let page = view.parentElement;
  while (page && !/auto|scroll/.test(getComputedStyle(page).overflowY)) page = page.parentElement;
  if (!page) return;
  const scroller = page;
  const measure = () => onRoom(Math.floor(scroller.getBoundingClientRect().left + scroller.clientWidth - 16 - view.getBoundingClientRect().left));
  const observer = new ResizeObserver(measure);
  observer.observe(scroller);
  measure();
  return () => observer.disconnect();
}
