/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The bridge to uBlock Origin for the shield.
 *
 * uBlock stays the signed upstream add-on and has no external messaging, so a
 * frame script (content/shield-ublock-frame.js) runs in its background page
 * and calls the listeners its own UI uses. This module injects that script,
 * matches replies to calls, and reads uBlock's toolbar badge. See
 * docs/shield-ublock-control.md.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  ExtensionParent: "resource://gre/modules/ExtensionParent.sys.mjs",
  ExtensionPermissions: "resource://gre/modules/ExtensionPermissions.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const UBLOCK_ID = "uBlock0@raymondhill.net";
const FRAME_SCRIPT = "chrome://kyberfox/content/shield-ublock-frame.js";
const CALL_TIMEOUT_MS = 5000;
const READY_RETRY_MS = 500;
const READY_TRIES = 120;
const PRIVATE_GRANTED_PREF = "kyberfox.ublock.privateGranted";
const PRIVATE_PERMS = {
  permissions: ["internal:privateBrowsingAllowed"],
  origins: [],
};

/** Background pages that already have the frame script. */
const gScripted = new WeakSet();
let gCallId = 0;

/** Sites uBlock does not filter, as of its last reply. */
let gOffSites = new Set();

/** Every toggle sent, for tests: {domain, protect, ok}. */
const gCallLog = [];

const gStartCallbacks = new Set();
const gStopCallbacks = new Set();
let gWatching = false;
let gPrivateGrant = null;

async function grantPrivate() {
  if (Services.prefs.getBoolPref(PRIVATE_GRANTED_PREF, false)) {
    return;
  }
  let addon = await lazy.AddonManager.getAddonByID(UBLOCK_ID);
  if (!addon) {
    return;
  }
  let { permissions } = await lazy.ExtensionPermissions.get(UBLOCK_ID);
  if (
    addon.permissions &
      lazy.AddonManager.PERM_CAN_CHANGE_PRIVATEBROWSING_ACCESS &&
    !permissions.includes(PRIVATE_PERMS.permissions[0])
  ) {
    await lazy.ExtensionPermissions.add(
      UBLOCK_ID,
      PRIVATE_PERMS,
      WebExtensionPolicy.getByID(UBLOCK_ID)?.extension
    );
    // As in Add-ons and themes: a running extension picks the change up on
    // reload.
    if (addon.isActive) {
      await addon.reload();
    }
  }
  Services.prefs.setBoolPref(PRIVATE_GRANTED_PREF, true);
}

// uBlock's own rule: the page's hostname or any parent domain is trusted.
function isOff(sites, domain) {
  for (let key = domain; ; key = key.slice(key.indexOf(".") + 1)) {
    if (sites.has(key)) {
      return true;
    }
    if (!key.includes(".")) {
      return false;
    }
  }
}

function extension() {
  return lazy.ExtensionParent.GlobalManager.getExtension(UBLOCK_ID);
}

// Sends one request to the frame script and waits for the matching reply.
// Resolves {ok, starting, sites}, or null if uBlock is not running, did not answer in
// time, or could not be called.
async function send(request) {
  let bg = extension()?.backgroundContext?.xulBrowser;
  if (!bg) {
    return null;
  }
  try {
    let mm = bg.messageManager;
    if (!gScripted.has(bg)) {
      mm.loadFrameScript(FRAME_SCRIPT, true);
      gScripted.add(bg);
    }
    let id = ++gCallId;
    return await new Promise(resolve => {
      let done = reply => {
        lazy.clearTimeout(timer);
        mm.removeMessageListener("KyberShield:UblockDone", listener);
        resolve(reply);
      };
      let listener = ({ data }) => {
        if (data.id == id) {
          done(data);
        }
      };
      let timer = lazy.setTimeout(() => done(null), CALL_TIMEOUT_MS);
      mm.addMessageListener("KyberShield:UblockDone", listener);
      mm.sendAsyncMessage("KyberShield:Ublock", { id, ...request });
    });
  } catch (e) {
    console.error("KyberShield: could not reach uBlock Origin", e);
    return null;
  }
}

function watchStart() {
  if (gWatching) {
    return;
  }
  gWatching = true;
  lazy.ExtensionParent.apiManager.on("ready", async (kind, ext) => {
    if (ext.id != UBLOCK_ID) {
      return;
    }
    // uBlock loads its saved settings and filter lists after its page loads.
    for (let i = 0; i < READY_TRIES; i++) {
      if (extension() != ext) {
        return;
      }
      if (await KyberUBlockBridge.refresh()) {
        for (let callback of gStartCallbacks) {
          callback();
        }
        return;
      }
      await new Promise(r => lazy.setTimeout(r, READY_RETRY_MS));
    }
    console.warn("KyberShield: uBlock Origin started but cannot be called");
  });
  // Emitted once the extension is gone: running reads false by then.
  lazy.ExtensionParent.apiManager.on("shutdown", (kind, ext) => {
    if (ext.id == UBLOCK_ID) {
      for (let callback of gStopCallbacks) {
        callback();
      }
    }
  });
}

export const KyberUBlockBridge = {
  /** Whether uBlock Origin is running. */
  get running() {
    return !!extension();
  },

  /** The toggles sent so far, newest last. */
  get callLog() {
    return gCallLog;
  },

  /**
   * Runs a callback each time uBlock has started and answers calls.
   *
   * @param {Function} callback
   * @returns {Function} Removes the callback.
   */
  onStart(callback) {
    gStartCallbacks.add(callback);
    watchStart();
    return () => gStartCallbacks.delete(callback);
  },

  /**
   * Runs a callback each time uBlock stops: turned off, removed or updated.
   *
   * @param {Function} callback
   * @returns {Function} Removes the callback.
   */
  onStop(callback) {
    gStopCallbacks.add(callback);
    watchStart();
    return () => gStopCallbacks.delete(callback);
  },

  /**
   * Allows uBlock in private windows, once per profile, so that turning it
   * off later in Add-ons and themes stands. Does nothing until uBlock is
   * installed.
   *
   * @returns {Promise<void>}
   */
  allowInPrivateOnce() {
    gPrivateGrant ??= grantPrivate().finally(() => (gPrivateGrant = null));
    return gPrivateGrant;
  },

  /** Whether uBlock is allowed to run in private windows. */
  get privateAllowed() {
    return !!extension()?.privateBrowsingAllowed;
  },

  // Whether uBlock does not filter a base domain (last known): a trusted-site
  // directive for it or for a parent domain.
  isSiteOff(domain) {
    return isOff(gOffSites, domain);
  },

  /**
   * Re-reads the sites uBlock does not filter.
   *
   * @returns {Promise<boolean>} Whether uBlock answered.
   */
  async refresh() {
    let reply = await send({ op: "read" });
    if (reply?.ok) {
      gOffSites = new Set(reply.sites);
    }
    return !!reply?.ok;
  },

  /**
   * Turns uBlock's filtering on or off for a base domain (and its
   * subdomains). Resolves true when the change took effect, or when uBlock is
   * not running (nothing to do); false, with a warning, if it runs but the
   * call failed.
   *
   * @param {string} domain
   * @param {boolean} protect
   * @returns {Promise<boolean>}
   */
  async setSite(domain, protect) {
    if (!this.running) {
      return true;
    }
    let reply;
    for (let i = 0; i < READY_TRIES; i++) {
      reply = await send({
        op: "toggle",
        domain,
        url: `https://${domain}/`,
        state: protect,
      });
      if (!reply?.starting) {
        break;
      }
      await new Promise(r => lazy.setTimeout(r, READY_RETRY_MS));
    }
    if (reply?.ok) {
      gOffSites = new Set(reply.sites);
    }
    // Compare the effective state, not the exact directive.
    let ok = !!reply?.ok && isOff(gOffSites, domain) == !protect;
    gCallLog.push({ domain, protect, ok });
    if (!ok) {
      console.warn(
        `KyberShield: uBlock Origin did not ${protect ? "enable" : "disable"} filtering for ${domain}`
      );
    }
    return ok;
  },

  /**
   * The text of uBlock's toolbar badge on a browser's tab: the number of
   * requests it blocked there. Empty when there are none, or uBlock is not
   * running or not allowed on the page.
   *
   * @param {XULBrowserElement} browser
   * @returns {string}
   */
  blockedCount(browser) {
    try {
      let ext = extension();
      let win = browser.documentGlobal;
      let tab = win?.gBrowser?.getTabForBrowser(browser);
      if (!ext || !tab) {
        return "";
      }
      // browserActionFor() returns the API object; its action holds the
      // per-tab data.
      let api = lazy.ExtensionParent.apiManager.global.browserActionFor(ext);
      return api.action.getContextData(tab).badgeText ?? "";
    } catch (e) {
      return "";
    }
  },
};
