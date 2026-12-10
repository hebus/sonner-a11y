import axe from "axe-core";
import { beforeEach, expect, it, vi } from "vitest";

import toast from "./index.js";

/**
 * Dismisses rather than removing the host: `attachHotkey` captures the notification region in a
 * closure behind a one-shot flag, so a fresh host would leave the hotkey bound to a detached node.
 * The library never removes its own host either, so this matches how it really lives.
 */
async function reset() {
  toast.dismiss();
  toast.resetConfig();
  const shadowRoot = document.querySelector("[data-sonner-toasters]")?.shadowRoot;
  if (!shadowRoot) return;
  await vi.waitUntil(() => shadowRoot.querySelectorAll("li").length === 0);
}

/** The announcer is deliberately persistent, so it is reused rather than removed between tests. */
function shadow() {
  return document.querySelector("[data-sonner-toasters]")!.shadowRoot!;
}

const toasts = () => shadow().querySelectorAll("li");

beforeEach(reset);

it("renders into a shadow root carrying the stylesheet", async () => {
  toast("hello");
  await vi.waitFor(() => expect(document.querySelector("[data-sonner-toasters]")).not.toBeNull());

  const host = document.querySelector("[data-sonner-toasters]")!;
  expect(host.shadowRoot).not.toBeNull();
  // constructable stylesheet rather than a <style> element, so a strict style-src CSP allows it
  expect(host.shadowRoot!.adoptedStyleSheets).toHaveLength(1);
  expect(host.shadowRoot!.adoptedStyleSheets[0].cssRules.length).toBeGreaterThan(10);
});

it("keeps the list semantics WebKit strips with list-style: none", async () => {
  toast("hello");
  await vi.waitFor(() => expect(toasts()).toHaveLength(1));

  const list = shadow().querySelector("ol")!;
  // explicit role: `list-style: none` drops the implicit list semantics on WebKit
  expect(list.getAttribute("role")).toBe("list");
  expect(toasts()[0].tagName).toBe("LI");
  expect(toasts()[0].parentElement).toBe(list);
  // explicit too: these <li> are `display: flex`, and a non-list-item display drops the implicit
  // `listitem` role on WebKit even when the parent carries role="list"
  expect(toasts()[0].getAttribute("role")).toBe("listitem");
});

it("inserts the title as plain text unless titleAsHtml is set", async () => {
  toast("<b>bold</b>");
  await vi.waitFor(() => expect(toasts()).toHaveLength(1));
  expect(shadow().querySelector("b")).toBeNull();
  expect(toasts()[0].textContent).toContain("<b>bold</b>");

  await reset();
  toast("<b>bold</b>", { titleAsHtml: true });
  await vi.waitFor(() => expect(shadow().querySelector("b")).not.toBeNull());
});

it("passes axe on every toast type", async () => {
  for (const type of ["success", "error", "info", "warning", "loading"] as const) {
    toast[type](`a ${type} toast`, { description: "with a description", closeButton: true });
  }
  await vi.waitFor(() => expect(toasts().length).toBeGreaterThanOrEqual(3));

  // axe reaches into the shadow root on its own; the host is passed so the page chrome is excluded
  const results = await axe.run(document.querySelector("[data-sonner-toasters]")!, {
    resultTypes: ["violations"],
  });
  expect(results.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
});

it("passes axe in every position", async () => {
  for (const position of [
    "top-left",
    "top-center",
    "top-right",
    "bottom-left",
    "bottom-center",
    "bottom-right",
  ] as const) {
    await reset();
    toast.config({ toastOptions: { position } });
    toast.success("positioned", {
      closeButton: true,
      action: { label: "Undo", onClick: () => {} },
    });
    await vi.waitFor(() => expect(toasts()).toHaveLength(1));

    const results = await axe.run(document.querySelector("[data-sonner-toasters]")!, {
      resultTypes: ["violations"],
    });
    expect(results.violations.map((violation) => `${position} — ${violation.id}`)).toEqual([]);
  }
});

it("leaves the viewport as the containing block for the fixed toasts", async () => {
  toast.config({ toastOptions: { position: "bottom-right" } });
  toast("anchored");
  await vi.waitFor(() => expect(toasts()).toHaveLength(1));
  await vi.waitFor(() => expect(toasts()[0].getAttribute("data-state")).toBe("mounted"));

  const list = shadow().querySelector<HTMLElement>("[data-sonner-toaster]")!;
  expect(getComputedStyle(list).position).toBe("fixed");
  // guards the invariant directly: a `transform`, `filter`, `contain` or `will-change` on
  // `[data-sonner-toasters]` would make it the containing block, and `offsetParent` would report it
  // instead of null — every position then shifts to the wrapper rather than the viewport
  expect(list.offsetParent).toBeNull();

  const wrapper = document.querySelector<HTMLElement>("[data-sonner-toasters]")!;
  const wrapperStyle = getComputedStyle(wrapper);
  expect(wrapperStyle.transform).toBe("none");
  expect(wrapperStyle.filter).toBe("none");
  expect(wrapperStyle.contain).toBe("none");
  expect(wrapperStyle.willChange).toBe("auto");
  expect(wrapperStyle.perspective).toBe("none");
});

it("topLayer: keeps the toasts and the live region usable inside an open modal dialog", async () => {
  const dialog = document.createElement("dialog");
  document.body.appendChild(dialog);
  toast.config({ topLayer: true });
  toast("hello", { closeButton: true, duration: 0 });
  await vi.waitFor(() => expect(toasts()).toHaveLength(1));
  const host = document.querySelector("[data-sonner-toasters]")!;
  const announcer = document.querySelector("[data-sonner-announcer]")!;
  expect(host.parentElement).toBe(document.body);

  dialog.showModal();
  await vi.waitFor(() => expect(host.parentElement).toBe(dialog));
  expect(announcer.parentElement).toBe(dialog);
  // hit-testable (not inert): the point lands on the toast once it has finished sliding in
  await vi.waitFor(() => {
    const rect = toasts()[0].getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    expect(hit).toBe(host); // retargeted to the shadow host
  });

  dialog.close();
  await vi.waitFor(() => expect(host.parentElement).toBe(document.body));
  expect(announcer.parentElement).toBe(document.body);

  // nested modal dialogs: the toasts follow the last one, and a removed dialog does not take them away
  const outer = document.createElement("dialog");
  document.body.appendChild(outer);
  outer.showModal();
  await vi.waitFor(() => expect(host.parentElement).toBe(outer));
  outer.remove();
  await vi.waitFor(() => expect(host.parentElement).toBe(document.body));
  expect(host.isConnected).toBe(true);
  dialog.remove();
});

it("topLayer: is off by default and can be turned off again", async () => {
  const dialog = document.createElement("dialog");
  document.body.appendChild(dialog);
  toast("hello", { duration: 0 });
  await vi.waitFor(() => expect(toasts()).toHaveLength(1));
  const host = document.querySelector("[data-sonner-toasters]")!;
  dialog.showModal();
  await new Promise((r) => setTimeout(r, 50));
  expect(host.parentElement).toBe(document.body);

  toast.config({ topLayer: true });
  expect(host.parentElement).toBe(dialog);
  toast.config({ topLayer: false });
  expect(host.parentElement).toBe(document.body);
  dialog.close();
  dialog.remove();
});

it("topLayer: follows an open manual popover, even when the page locks its background", async () => {
  const sibling = document.createElement("div");
  const popover = document.createElement("div");
  popover.setAttribute("popover", "manual");
  document.body.append(sibling, popover);
  toast.config({ topLayer: true });
  toast("hello", { closeButton: true, duration: 0 });
  await vi.waitFor(() => expect(toasts()).toHaveLength(1));
  const host = document.querySelector("[data-sonner-toasters]")!;
  const announcer = document.querySelector("[data-sonner-announcer]")!;

  popover.showPopover();
  // what an application does to emulate a modal, right as the popover opens: everything but the popover
  // becomes inert, the toasts and the announcer included, before they have been moved
  const locked = [...document.body.children].filter((el) => el !== popover) as HTMLElement[];
  locked.forEach((el) => (el.inert = true));
  await vi.waitFor(() => expect(host.parentElement).toBe(popover));
  expect((host as HTMLElement).inert).toBe(false);
  expect(announcer.parentElement).toBe(popover);
  await vi.waitFor(() => {
    const rect = toasts()[0].getBoundingClientRect();
    expect(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)).toBe(host);
  });

  popover.hidePopover();
  locked.forEach((el) => (el.inert = false));
  await vi.waitFor(() => expect(host.parentElement).toBe(document.body));
  expect(announcer.parentElement).toBe(document.body);

  // an auto popover (tooltip, menu) is left alone, and a modal dialog wins over a manual popover
  const auto = document.createElement("div");
  auto.setAttribute("popover", "auto");
  document.body.append(auto);
  auto.showPopover();
  await new Promise((r) => setTimeout(r, 50));
  expect(host.parentElement).toBe(document.body);
  auto.hidePopover();

  const dialog = document.createElement("dialog");
  document.body.append(dialog);
  popover.showPopover();
  await vi.waitFor(() => expect(host.parentElement).toBe(popover));
  dialog.showModal();
  await vi.waitFor(() => expect(host.parentElement).toBe(dialog));
  dialog.close();
  await vi.waitFor(() => expect(host.parentElement).toBe(popover));
  popover.hidePopover();
  await vi.waitFor(() => expect(host.parentElement).toBe(document.body));
  [sibling, popover, auto, dialog].forEach((el) => el.remove());
});
