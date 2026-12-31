/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* global addMessageListener, sendAsyncMessage, content */

// Runs in uBlock Origin's background page (loaded by KyberUBlockBridge).
// uBlock has no external messaging, so this calls the same listeners its own
// popup panel and dashboard use. Neither uBlock nor its signature is changed.
// See docs/shield-ublock-control.md.

"use strict";

/** A listener that does not know the request, as in another uBlock version. */
class UnhandledError extends Error {}

/**
 * Calls one of uBlock's message listeners as a privileged port would. A null
 * channel is its default handler. uBlock 1.78 and newer return a promise for
 * the response; older versions pass it to a callback before they return.
 *
 * @param {string|null} channel
 * @param {object} request
 * @returns {Promise<any>} The listener's response.
 */
async function callListener(channel, request) {
  let { vAPI } = content.wrappedJSObject;
  let fn = channel
    ? vAPI.messaging.listeners.get(channel)?.fn
    : vAPI.messaging.defaultHandler;
  if (!fn) {
    throw new Error(`no ${channel ?? "default"} listener`);
  }
  let response;
  let result = await fn(
    Cu.cloneInto(request, content),
    Cu.cloneInto({ privileged: true }, content),
    Cu.exportFunction(r => {
      response = r;
    }, content)
  );
  if (result === vAPI.messaging.UNHANDLED) {
    throw new UnhandledError(`${channel} did not handle ${request.what}`);
  }
  return response === undefined ? result : response;
}

/**
 * Turns uBlock's filtering on or off for the site of url. uBlock 1.77 and
 * newer call the switch toggleTrustedStatus, where true means trusted, that
 * is, not filtered. Older versions call it toggleNetFiltering, where true
 * means filtered. A profile can hold either: uBlock updates itself from
 * addons.mozilla.org.
 *
 * @param {string} url
 * @param {boolean} filtering
 */
async function setFiltering(url, filtering) {
  // tabId -1 is vAPI.noTabId: uBlock keeps a "behind the scene" page store
  // for it that always exists, so no tab is involved.
  try {
    await callListener("popupPanel", {
      what: "toggleTrustedStatus",
      url,
      scope: "",
      state: !filtering,
      tabId: -1,
    });
  } catch (e) {
    if (!(e instanceof UnhandledError)) {
      throw e;
    }
    await callListener("popupPanel", {
      what: "toggleNetFiltering",
      url,
      scope: "",
      state: filtering,
      tabId: -1,
    });
  }
}

/** The sites uBlock does not filter, as its trusted-sites directives. */
async function readSites() {
  let response = await callListener(null, { what: "getWhitelist" });
  return Array.from(response.whitelist, String);
}

/**
 * Whether uBlock has loaded its saved settings. Until then it accepts calls,
 * but loading replaces the trusted-sites list and drops what they changed.
 */
async function isReady() {
  if (!content.wrappedJSObject.vAPI?.messaging?.defaultHandler) {
    return false;
  }
  return (await callListener(null, { what: "readyToFilter" })) === true;
}

async function handle(data) {
  let reply = { id: data.id, ok: false, starting: false, sites: [] };
  try {
    if (!(await isReady())) {
      reply.starting = true;
      sendAsyncMessage("KyberShield:UblockDone", reply);
      return;
    }
    if (data.op == "toggle") {
      await setFiltering(data.url, data.state);
    }
    reply.sites = await readSites();
    // The parent compares the effective state with the request, which also
    // shows a call that found no page store.
    reply.ok = true;
  } catch (e) {
    console.error("KyberShield: uBlock call failed", e);
  }
  sendAsyncMessage("KyberShield:UblockDone", reply);
}

// One request at a time, so that each reply shows the effect of its own call.
let gQueue = Promise.resolve();
addMessageListener("KyberShield:Ublock", ({ data }) => {
  gQueue = gQueue.then(() => handle(data));
});
