# Roadmap

Kyber Fox is a Firefox fork in **alpha**. Releases go to close
friends on Windows and Arch Linux: 159.0-1 through 159.0.1-9 from 2026-11-04 to
2026-11-06, then 162.0.2-1 on 2026-12-31, the current one. This file tracks what is done, what is next, and
what is only an idea. The design behind release 1 is
[docs/superpowers/specs/2026-11-02-kyber-fox-design.md](docs/superpowers/specs/2026-11-02-kyber-fox-design.md).

Status labels:

- **complete**: shipped and checked, by an automated test or a recorded manual check
- **in review**: done in an open pull request
- **in progress**: being worked on
- **planned**: agreed, not started
- **blocked**: waiting on something named in the item
- **research**: feasibility not shown yet; no promise to ship

Kyber Fox stays an alpha until the update path has been checked on real
machines (Phase 1 exit criteria). It is not called stable or production-ready
before then.

## Phase 0: Foundation (release 159.0-1)

Exit criteria: a signed, installable build on Windows and Arch that updates
itself, with no telemetry or AI code. **Met on 2026-11-04.**

- [x] Built from the pinned Firefox release tarball plus a reviewed subset of LibreWolf patches (complete; `pins.toml`, `patches/`)
- [x] Own name, binary, app ID and profile: `kyberfox`, profile in `~/.config/kyberfox`, runs beside Firefox (complete; [ADR 0002](docs/adr/0002-xdg-profile-directories.md))
- [x] Version shows the Firefox base: `159.0-1` (complete; [ADR 0001](docs/adr/0001-version-tracks-firefox.md))
- [x] Repeatable builds on GitHub Actions from pinned hashes (complete; [docs/build-gate.md](docs/build-gate.md))
- [x] Telemetry, studies, crash reporting and AI features removed, with a release check that fails if they return (complete; `tools/check_forbidden.py`)
- [x] First-run network audit (complete; [docs/network-audit.md](docs/network-audit.md)); the one unexpected host it found, Mozilla's system add-on update service at `aus5.mozilla.org`, is turned off and locked in `settings/kyberfox.cfg`
- [x] uBlock Origin bundled, per-site shield, Standard and Strict privacy presets (complete; browser tests)
- [x] Workspaces, theme picker, color themes, GX-style and One-style skins (complete; browser tests)
- [x] Welcome page: pick a search engine and optional add-ons, nothing pre-ticked (complete)
- [x] Signed automatic updates on Windows (MAR signing) and a signed pacman repository (complete; [docs/update-signing.md](docs/update-signing.md), [docs/arch-repo.md](docs/arch-repo.md))
- [x] Upstream watch opens a pull request for each Firefox release (complete; [docs/upstream-watch.md](docs/upstream-watch.md))

## Phase 1: Dependable friends release

Exit criteria: an update from one Kyber Fox release to the next has been
installed on a real Windows PC and a real Arch or Garuda machine; the release
checklist in [docs/testing.md](docs/testing.md) has been run once by hand; the
signing keys have an offline backup.

- [x] Release 159.0.1-1, with the signed update from 159.0-1 applied in CI (complete; 2026-11-04)
- [x] Release 159.0.1-2 with the Kyber look and the new Settings layout (complete; 2026-11-04, the signed update from 159.0.1-1 applied in CI)
- [x] Releases 159.0.1-3 to 159.0.1-7 (complete; 2026-11-04 and 2026-11-05): Kyber Shields panel, uBlock Origin 1.75.4 and private windows, fewer Remote Settings lists, theme-matched fox art, and a separate taskbar entry for private windows on Linux
- [x] Releases 159.0.1-8 and 159.0.1-9 (complete; 2026-11-06): the mask icon for private windows in the Plasma taskbar, the Kyber Fox icon on the Windows installer, and one build ID per build, so Windows no longer offers the same update again after installing it (PR #57; the release checks that `kyberfox.exe` and `xul.dll` carry the build ID in `update.xml`)
- [x] Release 162.0.2-1 (complete; 2026-12-31): Firefox 162.0.2, LibreWolf 162.0.1-1 patches, uBlock Origin 1.78.2, and a shield that works with uBlock 1.77 and 1.78; the release run updated a Windows install from 159.0.1-9 to it
- [x] Final logo and private-browsing logo (complete; PR #12, [docs/branding.md](docs/branding.md))
- [x] Python tests on every pull request (complete; PR #11, the Checks workflow)
- [ ] Update from one release to the next on a real Windows PC (in progress; on 2026-11-06 the owner updated a Windows 11 virtual machine from 159.0.1-8 to 159.0.1-9 and it stopped offering updates after that; a check on a physical PC is still open)
- [x] Install and update on a real Garuda machine (complete; the owner updated from 159.0.1-1 to 159.0.1-2 with pacman on 2026-11-04 and the new look loaded)
- [ ] Offline backup of `kyber-fox-private/keys/` (blocked: owner task)
- [ ] KDE Plasma checks: file picker through the XDG portal, notifications, fractional scaling, Wayland and X11 sessions (in progress; `tools/plasma_check/run.sh` passed on 2026-11-05 for Wayland and XWayland at 100%, 125% and 150%, clipboard, the portal file picker, notifications and the app ID; the taskbar icons are checked through Plasma's task manager applet; drag and drop and the notification popup still need a real Plasma desktop; [docs/testing.md](docs/testing.md#kde-plasma-checks))
- [x] About dialog shows the Kyber Fox version and the Firefox version it is built from (complete; PR #28, browser test: the About dialog and the About section of Settings read "159.0.1-7 (64-bit), based on Firefox 159.0.1"; the wording may change with question 3 in [docs/licensing.md](docs/licensing.md#open-questions-for-a-lawyer))
- [x] Project documents: roadmap, vision, architecture, privacy defaults, testing, branding, licensing (complete; PRs #13 and #17)

## Phase 2: Transparent privacy

Exit criteria: every default in [docs/privacy-defaults.md](docs/privacy-defaults.md)
has a stated reason and a verification status, and the Settings page explains
the compatibility cost of each Strict option.

- [x] Explanations and compatibility notes under each option on the Privacy page: a "What Strict changes" list under the presets says what each Strict option does, what it can break, and whether it is on now
- [x] A short "this site is broken" path from the shield panel to the fixes: "Site not working?" in the Kyber Shields panel
- [x] Kyber Shields panel: Crystal Guard icon with on, partial, off and attention states, Fox Guard artwork, status card, blocked count, site permissions and settings rows ([docs/kyber-shields.md](docs/kyber-shields.md))
- [x] Self-hosted SearXNG as a search engine: [docs/searxng.md](docs/searxng.md) and a browser test; no welcome page field for now
- [ ] Network audit rerun on every major Firefox update, compared with the last one (162.0.2-1 rerun done 2026-12-31, 159.0.1-4 on 2026-11-05, both in [docs/network-audit.md](docs/network-audit.md); repeat for each major update)
- [ ] Mirror the security lists on project hosting instead of Mozilla's (research; the spec asks to revisit this before any public release)

### Built-in blocking in the style of Brave Shields

Firefox 159 already contains a fork of Brave's adblock-rust engine, off by
default and limited to network requests. The plan builds on it as a second
layer next to uBlock Origin, which stays bundled until the built-in blocker
can do what it does. Background and sources:
[docs/content-blocking-research.md](docs/content-blocking-research.md).

Exit criteria: the built-in blocker can be turned on and off from the shield,
blocks requests from the same lists uBlock Origin uses, has browser tests, and
has been measured for speed and site breakage against uBlock Origin alone.

- [x] Experiment on a development profile: turn on the in-tree engine with a local list, measure blocking, speed and breakage (complete; 2026-11-04, [result](docs/research/2026-11-04-content-classifier-experiment.md): fast and cheap, but with uBlock Origin's lists it cut third-party requests by 6% against uBlock Origin's 27%, and added nothing next to uBlock Origin; the next three items wait until the engine gains first-party or cosmetic blocking)
- [x] Decide how lists reach users: Mozilla's collection, a Kyber Fox signed list service, or download at runtime from the list hosts, and check each list's license (decided 2026-11-06: Mozilla's collection for now, a Kyber Fox signed list service later, once the engine gains first-party or cosmetic blocking and licensing question 7 is answered; [docs/research/2026-11-06-list-delivery-options.md](docs/research/2026-11-06-list-delivery-options.md#decision))
- [ ] Connect the engine to the shield's per-site switch and blocked count (planned)
- [ ] Element hiding and site fixes (cosmetic filters and scriptlets), which the in-tree engine lacks (planned; the largest piece, and the condition for ever dropping uBlock Origin)

## Phase 3: Power-user features

Exit criteria per feature: it can be turned off, it has a browser test, and it
survives a Firefox major update without code changes or ships disabled.

- [ ] Command palette driven by the keyboard (planned)
- [ ] Custom keyboard shortcuts (planned; check what Firefox itself offers first)
- [ ] Session snapshots: save and restore a set of windows by name (planned)
- [ ] Workspace templates, for example Development, Homelab and Research, with optional starter shortcuts (planned; workspaces stay tabs only and do not separate cookies or logins)
- [ ] New tab: optional clock, background image and local notes, with no remote content (planned)
- [ ] UI density options beyond Firefox's compact mode (planned)
- [ ] Separate logins per workspace through containers (research; would be the first real isolation, and must be tested before it is described as isolation)

## Phase 4: Sync (release 2 in the spec)

- [ ] Word-code sync, end-to-end encrypted, on the project's own server (planned; design in the spec, section Sync)

## Phase 5: Looks

- [ ] Glass theme, an original remake (planned)
- [ ] Neon or cyberpunk palette with optional glow, built on the existing theme engine (planned)
- [x] Kyber themes, skin, new tab and private page (complete; PRs #16 and #18, browser tests)
- [x] Crimson and Azure themes, from the owner's concept sheet (complete; PR #16, browser tests)
- [x] The masked fox illustration on the private window page (complete; PR #18)
- [x] Branded Settings layout and restyled Settings pages (complete; PRs #19 and #20, [docs/ui-implementation.md](docs/ui-implementation.md))
- [x] Theme-matched art: the fox, wordmark, theme cards and Fox Guard follow the Crystal, Crimson or Azure theme in the tab strip, new tab, Settings and Kyber Shields (complete; PR #47, browser tests)
- [x] Private windows on Linux get their own taskbar entry with the mask icon (complete; PRs #49, #51 and #55, browser and xpcshell tests, packaging checked in CI, the Plasma taskbar checked with `tools/plasma_check/run.sh`; [docs/branding.md](docs/branding.md))
- [x] The Windows installer `.exe` shows the Kyber Fox icon instead of Firefox's setup icon (complete; PR #58, Python tests and the Windows smoke install)

## Research tracks

These have no ship date. Each ends in a written result, not necessarily a
feature.

- [ ] Name check before any public release: Mozilla's trademark guidelines give "[Something]-fox" as an example of a name to avoid, and "Kyber" has other owners and meanings (research; the owner is looking into it; no rename for now; [docs/licensing.md](docs/licensing.md))
- [ ] Windows installer code signing (research; needed before any public release)
- [ ] Flatpak or AUR package in addition to the pacman repository (research)

## Later ideas, not commitments

- Android app, likely based on IronFox; iOS companion on WebKit
- macOS
- Built-in RSS reader
- Shortcuts to the owner's other tools (Helix Toolbox, Command Center, Config Bible), always optional; Kyber Fox must stay useful on its own
- Public release, which needs installer signing, the name check, the security-list decision above and a public support plan
