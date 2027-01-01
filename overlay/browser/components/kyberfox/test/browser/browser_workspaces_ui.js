/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
"use strict";

const { KyberWorkspaces } = ChromeUtils.importESModule(
  "resource:///modules/KyberWorkspaces.sys.mjs"
);

const LIST_PREF = "kyberfox.workspaces.list";

// Runs `task(win, home, work)` in a fresh window whose workspace list is
// freshly created: "Personal" (active) and "Work".
async function withWorkspaces(task) {
  Services.prefs.clearUserPref(LIST_PREF);
  let win = await BrowserTestUtils.openNewBrowserWindow();
  try {
    KyberWorkspaces.init(win);
    let home = KyberWorkspaces.list()[0];
    let work = KyberWorkspaces.create("Work");
    await task(win, home, work);
  } finally {
    await BrowserTestUtils.closeWindow(win);
    Services.prefs.clearUserPref(LIST_PREF);
  }
}

function button(win) {
  return win.document.getElementById("kyber-workspace-button");
}

function panel(win) {
  return win.document.getElementById("kyber-workspace-panel");
}

async function openPanel(win) {
  let shown = BrowserTestUtils.waitForEvent(
    win.document,
    "popupshown",
    false,
    e => e.target.id == "kyber-workspace-panel"
  );
  EventUtils.synthesizeMouseAtCenter(button(win), {}, win);
  await shown;
  return panel(win);
}

async function closePanel(win) {
  let p = panel(win);
  if (p.state == "closed") {
    return;
  }
  let hidden = BrowserTestUtils.waitForEvent(p, "popuphidden");
  p.hidePopup();
  await hidden;
}

function rows(win) {
  return [...panel(win).querySelectorAll(".kyber-workspace-item")];
}

function rowFor(win, id) {
  return rows(win).find(r => r.getAttribute("workspace-id") == id);
}

function clickItem(win, el) {
  EventUtils.synthesizeMouseAtCenter(el, {}, win);
}

add_task(async function test_button_first_in_tab_bar() {
  await withWorkspaces(async (win, home) => {
    let btn = button(win);
    Assert.ok(btn, "the workspace button exists");
    Assert.equal(btn.localName, "toolbarbutton", "it is a toolbarbutton");
    let items = win.document.querySelector("#TabsToolbar .toolbar-items");
    Assert.equal(btn.parentNode, items, "it lives in the tab bar");
    let first = [...items.children].find(c => c.localName != "toolbartabstop");
    Assert.equal(first, btn, "it is the first item");
    Assert.equal(
      btn.nextElementSibling.id,
      "TabsToolbar-customization-target",
      "the tab strip follows it"
    );
    Assert.ok(
      btn.compareDocumentPosition(
        win.document.getElementById("tabbrowser-tabs")
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
      "it comes before the tabs"
    );
    Assert.ok(BrowserTestUtils.isVisible(btn), "it is visible");
    await TestUtils.waitForCondition(
      () => btn.label == home.name,
      "the button shows the active workspace name"
    );
    Assert.ok(
      btn.style.getPropertyValue("--kyber-workspace-color"),
      "the dot has a color"
    );
    let text = btn.querySelector(".toolbarbutton-text");
    Assert.ok(
      text.checkVisibility() && text.getBoundingClientRect().width > 0,
      "the name is shown, not only set"
    );
  });
});

add_task(async function test_panel_lists_workspaces() {
  await withWorkspaces(async (win, home, work) => {
    await openPanel(win);
    Assert.deepEqual(
      rows(win).map(r => r.label),
      [home.name, work.name],
      "every workspace is listed, in order"
    );
    Assert.equal(
      rowFor(win, home.id).getAttribute("aria-checked"),
      "true",
      "the active workspace is marked"
    );
    Assert.equal(
      rowFor(win, work.id).getAttribute("aria-checked"),
      "false",
      "the others are not"
    );

    let hidden = BrowserTestUtils.waitForEvent(panel(win), "popuphidden");
    clickItem(win, rowFor(win, work.id));
    await hidden;
    Assert.equal(KyberWorkspaces.activeId(win), work.id, "click switches");
    await TestUtils.waitForCondition(
      () => button(win).label == "Work",
      "the button follows the switch"
    );

    KyberWorkspaces.rename(work.id, "Job");
    await TestUtils.waitForCondition(
      () => button(win).label == "Job",
      "the button follows a rename"
    );

    // Delete is disabled while only one workspace exists.
    KyberWorkspaces.remove(home.id, win);
    await openPanel(win);
    Assert.ok(
      panel(win).querySelector("#kyber-workspace-delete").disabled,
      "Delete is disabled for the last workspace"
    );
    await closePanel(win);
  });
});

add_task(async function test_create_rename_delete_from_panel() {
  await withWorkspaces(async (win, home, work) => {
    // Create: the new workspace becomes active and its name is editable.
    await openPanel(win);
    clickItem(win, panel(win).querySelector("#kyber-workspace-new"));
    let input = await TestUtils.waitForCondition(() =>
      panel(win).querySelector(".kyber-workspace-rename-input")
    );
    let list = KyberWorkspaces.list();
    Assert.equal(list.length, 3, "a workspace was created");
    let created = list[2];
    Assert.equal(created.name, "Workspace 3", "it gets a localized name");
    Assert.equal(KyberWorkspaces.activeId(win), created.id, "it is active");
    for (let [id, label] of [
      ["new", "New workspace"],
      ["rename", "Rename"],
      ["delete", "Delete"],
    ]) {
      await TestUtils.waitForCondition(
        () => panel(win).querySelector(`#kyber-workspace-${id}`).label == label,
        `the ${id} item is localized`
      );
    }

    // Rename it inline. The field is selected, so typing replaces the name.
    // A click inside the field and a Space must not reach the row.
    EventUtils.synthesizeMouseAtCenter(input, {}, win);
    input.select();
    for (let ch of "Deep Research") {
      EventUtils.synthesizeKey(ch, {}, win);
    }
    Assert.equal(input.value, "Deep Research", "spaces can be typed");
    Assert.equal(panel(win).state, "open", "the panel stays open while typing");
    Assert.equal(
      KyberWorkspaces.activeId(win),
      created.id,
      "nothing switches during the edit"
    );
    EventUtils.synthesizeKey("KEY_Enter", {}, win);
    Assert.equal(
      KyberWorkspaces.list()[2].name,
      "Deep Research",
      "Enter commits the new name"
    );
    Assert.ok(
      !panel(win).querySelector(".kyber-workspace-rename-input"),
      "the input is gone"
    );
    await TestUtils.waitForCondition(
      () => button(win).label == "Deep Research",
      "the button shows the new name"
    );

    // Rename through the footer item, then cancel with Escape.
    clickItem(win, panel(win).querySelector("#kyber-workspace-rename"));
    input = await TestUtils.waitForCondition(() =>
      panel(win).querySelector(".kyber-workspace-rename-input")
    );
    input.value = "Nope";
    EventUtils.synthesizeKey("KEY_Escape", {}, win);
    Assert.equal(
      KyberWorkspaces.list()[2].name,
      "Deep Research",
      "Escape keeps the old name"
    );
    Assert.equal(panel(win).state, "open", "Escape only ends the edit");

    // Delete with tabs: the prompt can be declined...
    let dialog = BrowserTestUtils.promiseAlertDialog("cancel");
    clickItem(win, panel(win).querySelector("#kyber-workspace-delete"));
    await dialog;
    Assert.equal(KyberWorkspaces.list().length, 3, "Cancel keeps it");

    // ...and accepted. The tabs move to the first workspace.
    await openPanelIfClosed(win);
    dialog = BrowserTestUtils.promiseAlertDialog("accept");
    clickItem(win, panel(win).querySelector("#kyber-workspace-delete"));
    await dialog;
    await TestUtils.waitForCondition(
      () => KyberWorkspaces.list().length == 2,
      "OK deletes the workspace"
    );
    Assert.equal(
      KyberWorkspaces.activeId(win),
      home.id,
      "the first workspace is active"
    );
    await closePanel(win);

    // A workspace without tabs in this window is deleted without a prompt.
    KyberWorkspaces.switchTo(win, work.id);
    KyberWorkspaces.assign(win.gBrowser.selectedTab, home.id);
    await openPanelIfClosed(win);
    clickItem(win, panel(win).querySelector("#kyber-workspace-delete"));
    await TestUtils.waitForCondition(
      () => KyberWorkspaces.list().length == 1,
      "an empty workspace is deleted without a prompt"
    );
    await closePanel(win);
  });
});

async function openPanelIfClosed(win) {
  if (panel(win).state != "open") {
    await openPanel(win);
  }
}

add_task(async function test_row_context_menu_renames_without_switching() {
  await withWorkspaces(async (win, home, work) => {
    await openPanel(win);
    let menu = win.document.getElementById("kyber-workspace-context");
    let shown = BrowserTestUtils.waitForPopupEvent(menu, "shown");
    EventUtils.synthesizeMouseAtCenter(
      rowFor(win, work.id),
      { type: "contextmenu", button: 2 },
      win
    );
    await shown;
    let hidden = BrowserTestUtils.waitForPopupEvent(menu, "hidden");
    menu.activateItem(
      win.document.getElementById("kyber-workspace-context-rename")
    );
    await hidden;
    let input = await TestUtils.waitForCondition(() =>
      rowFor(win, work.id).querySelector(".kyber-workspace-rename-input")
    );
    Assert.equal(input.value, work.name, "the field holds the current name");
    EventUtils.synthesizeMouseAtCenter(input, {}, win);
    EventUtils.synthesizeKey("KEY_Escape", {}, win);
    Assert.equal(KyberWorkspaces.activeId(win), home.id, "no switch");
    Assert.equal(panel(win).state, "open", "the panel stays open");
    Assert.equal(
      rowFor(win, work.id).label,
      work.name,
      "Escape restored the row"
    );
    await closePanel(win);
  });
});

add_task(async function test_hidden_in_private_window() {
  let win = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  try {
    let btn = button(win);
    Assert.ok(
      !btn || !BrowserTestUtils.isVisible(btn),
      "workspaces are not offered in a private window"
    );
    Assert.ok(!panel(win), "and no panel is built");
  } finally {
    await BrowserTestUtils.closeWindow(win);
  }
});

add_task(async function test_tabs_on_top_toolbar_below() {
  Assert.strictEqual(
    Services.prefs.getBoolPref("sidebar.verticalTabs"),
    false,
    "vertical tabs stay off"
  );
  let toolbox = document.getElementById("navigator-toolbox");
  let ids = [...toolbox.children].map(c => c.id);
  Assert.less(
    ids.indexOf("TabsToolbar"),
    ids.indexOf("nav-bar"),
    "the tab bar is above the nav bar"
  );
  Assert.greaterOrEqual(ids.indexOf("TabsToolbar"), 0, "TabsToolbar found");
});

// Upstream behavior Kyber Fox leaves untouched. These catch a regression
// when Firefox is rebased.

add_task(async function test_split_view_opens_from_tab_menu() {
  Assert.ok(
    Services.prefs.getBoolPref("browser.tabs.splitView.enabled"),
    "split view is on by default"
  );
  let win = await BrowserTestUtils.openNewBrowserWindow();
  try {
    let tab = BrowserTestUtils.addTab(win.gBrowser, "about:blank");
    let menu = win.document.getElementById("tabContextMenu");
    let shown = BrowserTestUtils.waitForPopupEvent(menu, "shown");
    EventUtils.synthesizeMouseAtCenter(
      tab,
      { type: "contextmenu", button: 2 },
      win
    );
    await shown;
    let item = win.document.getElementById("context_moveTabToSplitView");
    Assert.ok(!item.hidden && !item.disabled, "the menu offers split view");
    let hidden = BrowserTestUtils.waitForPopupEvent(menu, "hidden");
    menu.activateItem(item);
    await hidden;

    await TestUtils.waitForCondition(
      () => tab.splitview,
      "the tab joined a split view"
    );
    Assert.equal(tab.splitview.tabs.length, 2, "two panes");
    Assert.ok(
      win.document
        .getElementById("tabbrowser-tabpanels")
        .hasAttribute("splitview"),
      "the content area shows the split"
    );
    // Upstream already outlines the focused pane; no Kyber rule is needed.
    let pane = win.document.querySelector(
      ".split-view-panel.deck-selected > .browserContainer"
    );
    Assert.ok(pane, "the focused pane exists");
    Assert.notEqual(
      win.getComputedStyle(pane).borderTopColor,
      "rgba(0, 0, 0, 0)",
      "the focused pane has a visible focus border"
    );
  } finally {
    await BrowserTestUtils.closeWindow(win);
    Services.prefs.clearUserPref("browser.tabs.splitview.hasUsed");
  }
});

add_task(async function test_tab_group_create() {
  let win = await BrowserTestUtils.openNewBrowserWindow();
  try {
    let tabs = [
      BrowserTestUtils.addTab(win.gBrowser, "about:blank"),
      BrowserTestUtils.addTab(win.gBrowser, "about:blank"),
    ];
    let group = win.gBrowser.addTabGroup(tabs, {
      label: "Reading",
      insertBefore: tabs[0],
    });
    Assert.ok(group, "a group was created");
    Assert.equal(group.label, "Reading", "it has its label");
    Assert.deepEqual(group.tabs, tabs, "it holds both tabs");
    Assert.ok(
      tabs.every(t => t.group == group),
      "each tab reports the group"
    );
    Assert.ok(
      win.gBrowser.tabGroups.includes(group),
      "the window lists the group"
    );
  } finally {
    await BrowserTestUtils.closeWindow(win);
  }
});

// The dot is drawn in the workspace's color. A data: image cannot take the
// color (context-fill works only for images the browser ships), so it would
// draw black.
add_task(async function test_dot_is_drawn_in_the_workspace_color() {
  await withWorkspaces(async win => {
    let btn = button(win);
    await TestUtils.waitForCondition(() => btn.label, "the button is drawn");
    let wanted = btn.style.getPropertyValue("--kyber-workspace-color").trim();
    let rect = btn.querySelector(".toolbarbutton-icon").getBoundingClientRect();
    let cx = rect.left + rect.width / 2;
    let cy = rect.top + rect.height / 2;
    let bitmap = await win.browsingContext.currentWindowGlobal.drawSnapshot(
      new DOMRect(cx - 1, cy - 1, 2, 2),
      1,
      "white"
    );
    let canvas = win.document.createElement("canvas");
    canvas.width = canvas.height = 2;
    let ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    let [r, g, b] = ctx.getImageData(1, 1, 1, 1).data;
    let hex = n => parseInt(wanted.slice(n, n + 2), 16);
    let diff =
      Math.abs(r - hex(1)) + Math.abs(g - hex(3)) + Math.abs(b - hex(5));
    Assert.less(
      diff,
      40,
      `the dot is ${wanted}, drawn as rgb(${r}, ${g}, ${b})`
    );
  });
});

// The hover and open highlight covers the whole button (logo, dot, name and
// chevron), not just the name.
add_task(async function test_open_highlight_covers_the_button() {
  await withWorkspaces(async win => {
    let btn = button(win);
    await TestUtils.waitForCondition(() => btn.label, "the button is drawn");
    await openPanel(win);
    Assert.equal(btn.getAttribute("aria-expanded"), "true", "marked open");
    let transparent = "rgba(0, 0, 0, 0)";
    Assert.notEqual(
      win.getComputedStyle(btn).backgroundColor,
      transparent,
      "the button itself is highlighted"
    );
    for (let part of [".toolbarbutton-icon", ".toolbarbutton-text"]) {
      Assert.equal(
        win.getComputedStyle(btn.querySelector(part)).backgroundColor,
        transparent,
        `${part} carries no highlight of its own`
      );
    }
    await closePanel(win);
    Assert.equal(btn.getAttribute("aria-expanded"), "false", "and closed");
  });
});

// The New, Rename and Delete buttons sit under the list, at full width.
add_task(async function test_footer_sits_under_the_list() {
  await withWorkspaces(async win => {
    let p = await openPanel(win);
    let list = p.querySelector("#kyber-workspace-list").getBoundingClientRect();
    let footer = p
      .querySelector(".kyber-workspace-footer")
      .getBoundingClientRect();
    Assert.greaterOrEqual(footer.top, list.bottom, "the footer is below");
    Assert.equal(
      Math.round(footer.width),
      Math.round(list.width),
      "and as wide as the list"
    );
    await closePanel(win);
  });
});

// Nothing in the panel is cut off, and the labels of the workspace rows and
// of the New, Rename and Delete buttons start at the same x.
add_task(async function test_panel_rows_fit_and_line_up() {
  await withWorkspaces(async win => {
    let p = await openPanel(win);
    let body = p.querySelector(".kyber-workspace-body").getBoundingClientRect();
    let label = el =>
      el.querySelector(".toolbarbutton-text").getBoundingClientRect();
    let rowLeft = Math.round(label(rows(win)[0]).left);
    for (let kind of ["new", "rename", "delete"]) {
      let btn = p.querySelector(`#kyber-workspace-${kind}`);
      let rect = btn.getBoundingClientRect();
      Assert.greater(rect.height, 0, `${kind} is shown`);
      Assert.lessOrEqual(
        Math.round(rect.bottom),
        Math.round(body.bottom),
        `${kind} is not cut off`
      );
      Assert.equal(
        Math.round(label(btn).left),
        rowLeft,
        `${kind} lines up with the workspace names`
      );
      let icon = btn.querySelector(".toolbarbutton-icon-image");
      Assert.ok(
        icon.getAttribute("src") && icon.getBoundingClientRect().width > 0,
        `${kind} has an icon`
      );
    }
    let { scrollHeight, clientHeight } = p.querySelector(
      ".kyber-workspace-body"
    );
    Assert.lessOrEqual(scrollHeight, clientHeight, "the panel does not scroll");
    await closePanel(win);
  });
});
