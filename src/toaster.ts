import { regionLabel, rememberToasterPosition, setExpandSource, wireRegion } from "./a11y.js";
import { ensureAnnouncer, getAnnouncerHost } from "./announcer.js";
import { config, registerConfigUpdateCallback } from "./config.js";
import { Position } from "./types.js";

import style from "./style.css?inline";

// kept apart from the DOM: a removed dialog takes the host with it, and a query could not find it any more
let toastersHost: HTMLElement | null = null;

function getContainer(): ShadowRoot {
  const toasters = document.querySelector("[data-sonner-toasters]")?.shadowRoot;
  if (toasters) return toasters;

  const app = document.createElement("div");
  toastersHost = app;
  app.setAttribute("data-sonner-toasters", "");
  document.body.appendChild(app);
  const shadow = app.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(style);
  shadow.adoptedStyleSheets = [sheet];
  return shadow;
}

/**
 * Persistent wrapper around every <ol>, unlike the toasters themselves which are created on demand
 * and removed as soon as they are empty. It is the stable target for the pointer, focus and keyboard
 * listeners, and it carries the accessible name of the whole area.
 *
 * Never give this node a `transform`, `filter`, `backdrop-filter`, `perspective`, `contain` or
 * `will-change`: it would become the containing block of the `position: fixed` toasters and break
 * every position. It needs no CSS at all.
 */
export function getRegion(): HTMLElement {
  const shadow = getContainer();

  const existing = shadow.querySelector<HTMLElement>("section[data-sonner-region]");
  if (existing) return existing;

  const region = document.createElement("section");
  region.setAttribute("data-sonner-region", "");
  region.setAttribute("tabindex", "-1");
  // <section> + aria-label implies role="region", so it shows up as a landmark
  region.setAttribute("aria-label", regionLabel());
  shadow.appendChild(region);

  wireRegion(region, shadow);
  // created here so a toast.config() call at boot warms the live region up long before the first toast
  ensureAnnouncer();
  // the host may be created while a modal dialog is already open
  if (config.topLayer) syncTopLayer();

  return region;
}

let topLayerObserver: MutationObserver | null = null;

/**
 * An element in the top layer covers the page whatever the z-index of what is behind it, so a toast left
 * in <body> is hidden. A modal <dialog> also makes everything outside of its subtree inert, and so can a
 * page that locks its background behind a manual popover: the toasts would then be visible at best, but
 * impossible to click or focus, and their live region would no longer be announced. Following the last
 * open modal dialog, or else the last open manual popover, fixes both.
 */
function topLayerParent(): HTMLElement {
  const modals = document.querySelectorAll<HTMLElement>("dialog[open]:modal");
  if (modals.length) return modals[modals.length - 1];
  // :popover-open throws as an invalid selector where the Popover API is missing
  if (CSS.supports("selector(:popover-open)")) {
    const popovers = document.querySelectorAll<HTMLElement>("[popover=manual]:popover-open");
    if (popovers.length) return popovers[popovers.length - 1];
  }
  return document.body;
}

function syncTopLayer() {
  const host = toastersHost;
  if (!host) return;
  const parent = config.topLayer ? topLayerParent() : document.body;
  for (const el of [host, getAnnouncerHost()]) {
    if (!el || el.parentNode === parent) continue;
    parent.appendChild(el);
    // an application that locks its background right as the popover opens marks the siblings it sees in
    // <body>, the toasts included, before they are moved: inside the top-layer element they must work
    if (parent !== document.body) el.inert = false;
  }
}

function updateTopLayer() {
  if (!config.topLayer || typeof MutationObserver === "undefined") {
    topLayerObserver?.disconnect();
    topLayerObserver = null;
    document.removeEventListener("toggle", syncTopLayer, true);
    syncTopLayer();
    return;
  }
  if (!topLayerObserver) {
    // childList: a dialog that is removed from the DOM takes the toasts with it
    topLayerObserver = new MutationObserver(syncTopLayer);
    topLayerObserver.observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
      childList: true,
    });
    // a popover has no attribute for its state: `toggle` does not bubble, hence the capture phase
    document.addEventListener("toggle", syncTopLayer, true);
  }
  syncTopLayer();
}

function updateToasterConfig() {
  updateTopLayer();
  const region = getRegion();
  // the hotkey and the region label are both configurable after the region was created
  region.setAttribute("aria-label", regionLabel());

  region.querySelectorAll<HTMLElement>("[data-sonner-toaster]").forEach((toaster) => {
    toaster.setAttribute("data-sonner-theme", config.theme);
    toaster.setAttribute("dir", config.dir);

    toaster.style.setProperty("--gap", `${config.gap}px`);
    toaster.style.setProperty("--offset", `${config.offset}px`);
    toaster.style.setProperty("--mobile-offset", `${config.mobileOffset}px`);

    // goes through setExpandSource so a stack expanded by focus is not collapsed from under the user
    setExpandSource(toaster, "hover", false);
    // visibleToasts may have changed, which decides who is hidden from assistive technologies
    assignOffset(toaster);
  });
}

export function getToaster(position: Position) {
  const region = getRegion();
  rememberToasterPosition(position);

  const el = region.querySelector(`ol[data-position="${position}"]`);
  if (el) return el;

  const toaster = document.createElement("ol");
  toaster.setAttribute("data-sonner-toaster", "");
  // list-style: none strips the list/listitem semantics on WebKit, so restore them explicitly —
  // the matching role="listitem" is set on each toast in toast.ts
  toaster.setAttribute("role", "list");
  toaster.setAttribute("tabindex", "-1");

  toaster.setAttribute("data-position", position);
  toaster.setAttribute("data-expand", config.expand.toString());
  toaster.setAttribute("data-sonner-theme", config.theme);
  toaster.setAttribute("dir", config.dir);

  toaster.style.setProperty("--gap", `${config.gap}px`);
  toaster.style.setProperty("--offset", `${config.offset}px`);
  toaster.style.setProperty("--mobile-offset", `${config.mobileOffset}px`);

  const observer = new MutationObserver(() => {
    if (toaster.querySelectorAll("*").length === 0) {
      observer.disconnect();
      // remove() and not container.removeChild(): the parent is the region now
      toaster.remove();
    } else {
      requestAnimationFrame(() => assignOffset(toaster));
    }
  });
  observer.observe(toaster, { childList: true });

  // hover to expand — focus does the same, through the same set of sources
  toaster.addEventListener("mouseenter", () => setExpandSource(toaster, "hover", true));
  toaster.addEventListener("mouseleave", () => setExpandSource(toaster, "hover", false));

  region.appendChild(toaster);
  return toaster;
}

export function assignOffset(container: HTMLElement) {
  const { visibleToasts, gap } = config;
  const toasts = [
    ...container.querySelectorAll('li:not([data-state="deleting"])'),
  ].reverse() as HTMLLIElement[];
  if (toasts.length === 0) return;

  const frontToast = toasts[0];
  if (!getPropertyValue(frontToast, "init-height")) {
    frontToast.style.setProperty("--init-height", `${frontToast.offsetHeight}px`);
  }

  toasts.forEach((toast, index) => {
    const nextCard = toast.nextElementSibling as HTMLLIElement;
    const offset =
      index > 0
        ? parseFloat(getPropertyValue(nextCard, "offset")) +
          parseFloat(getPropertyValue(nextCard, "init-height")) +
          gap
        : 0;

    toast.style.setProperty("--offset", `${offset}px`);
    toast.style.setProperty("--index", index.toString());

    // beyond visibleToasts the toast is hidden for good (even expanded), so CSS visibility is enough
    const hidden = index + 1 > visibleToasts;
    toast.setAttribute("data-state", hidden ? "invisible" : "mounted");
    if (!hidden) revealToast(toast);
  });

  container.style.setProperty("--front-height", `${toasts[0]?.offsetHeight}px`);
}

/** Undoes hideToast when a toast comes back within visibleToasts. */
function revealToast(toast: HTMLElement) {
  if (toast.getAttribute("aria-hidden") !== "true") return;
  toast.removeAttribute("aria-hidden");
  toast.inert = false;
  toast.setAttribute("tabindex", "0");
}

export function getOffset(el: Element): number {
  const offset = getComputedStyle(el).getPropertyValue("--offset");
  if (offset === undefined || offset.match(/%/)) return 0;
  return Math.abs(Number(offset.replace("px", "")));
}

function getPropertyValue(el: Element, key: string) {
  return getComputedStyle(el).getPropertyValue(`--${key}`);
}

// Register the config update callback to break circular dependency
registerConfigUpdateCallback(updateToasterConfig);
