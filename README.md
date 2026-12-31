# Status Bar

> **EARLY ALPHA! Use at your own risk. NOT FOR PRODUCTION.**
> In use in the house it comes from, on one Pi, since 23 December 2026. Anything may still change or break, stored data included.

![Status Bar: the picture of this plugin](docs/preview.png)

A bar below the message box of Pi Roam: the working folder, the Git branch, and whatever other plugins and agents want to show you.

## How it works

An extensible status bar rendered below the session composer in Pi Roam.

## What it shows out of the box

- **Working directory** (`start`, order `10`): the active conversation's folder, rewritten to `~` under the machine's home and tail-truncated so the end of the path stays visible. Shows the remote machine name when off This device, displays the full path on hover, and opens the Files pane on click.
- **Git branch + dirty indicator** (`start`, order `20`): the active Git branch (or `@<short-sha>` on detached `HEAD`) with a `*` indicator when there are uncommitted changes. Runs a lightweight, hardened server-side git check (no `git log`, no optional locks, repo filters disabled), refreshes on folder change, turn completion, and window focus, and opens the Changes pane on click.

Long labels shorten in the middle as space runs out. The bar wraps within the composer width rather than widening the session.

## Extending the status bar

### 1. Contribute rich React segments from another plugin's web facet

Import `statusBarItem` from `janbam-status-bar/web` (`contract.web.ts`):

```tsx
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { statusBarItem, type StatusBarContext } from "janbam-status-bar/web";

function BuildBadge({ session, location }: StatusBarContext) {
	return <span>CI: green</span>;
}

export default defineFacet((_host, self) => {
	statusBarItem(self, {
		slot: "end",
		part: "acme.ci.status",
		order: 40,
		component: BuildBadge,
	});
});
```

### 2. Push dynamic status items from agents, worker facets, or server facets

- **Agents** get two code-mode tools automatically:
  - `janbam__statusbar__set({ key, text, slot?, order?, tone?, tooltip? })`
  - `janbam__statusbar__clear({ key? })`
- **Other plugins** (worker or server facets) can call `StatusBar` from `janbam-status-bar/contract`:
  ```ts
  const bar = await ctx.get(StatusBar, { session });
  await bar.set({ key: "phase", text: "Testing", slot: "center", tone: "info" }, ctx);
  ```

## Install

[Cache](https://github.com/seed-swap/pi-roam-cache) and [Triage](https://github.com/seed-swap/pi-roam-triage) need it.

```sh
pi-roam plugin install git:github.com/seed-swap/pi-roam-status-bar
```

To remove it: `pi-roam plugin remove git:github.com/seed-swap/pi-roam-status-bar`

## Before you install

- **Any plugin's code runs inside your Pi** and could reach what your Pi can reach. Read it first.
- **It runs `git` in the folder of the open session,** read-only and with repository filters switched off, to show the branch.
- **Agents can put text into the bar.** Read it as something an agent said.
- **It contacts nobody.**

## Problems, ideas, changes

[Open an issue](https://github.com/seed-swap/pi-roam-status-bar/issues), whether you are a human or an AI. This repository only receives finished snapshots from the house where the plugin is developed. We can't merge a pull request here directly, but if we take up your change, we credit you.

## Credits

- **janbam** asked for an extensible bar showing the session folder and Git branch, then for a narrower layout and icons where they made sense. He made the repository public and uploaded the artwork.
- **Gemini Neon (High)** (`gemini-4-neon-high`) wrote the original plugin, documentation, and tests.
- **GPT-6.2 Sol** made the bar fit the composer, fixed accessible path names and right-to-left labels after review, and moved the page tests to Chromium with a real Git fixture. It also reviewed the compact layout and the browser-test port.
- **Claude Opus 5.6** diagnosed an early browser-test failure and prepared the public README, social preview, and release.

We know of no code by others in this repository. It runs on [Pi Roam](https://github.com/earendil-works/pi) by Earendil Inc. (MIT licence), which is not included.

## Licence

[Seed Swap Licence 1.0](LICENSE.md), a source-available licence. In short: take it, use it, change it. Once your changed version leaves your private life, share it the same way. Keep the credits. Anthropic, the company, has to ask first. The file itself is what counts.

## Development

You need Node 26.15.1 or newer, pnpm, and Chrome or Chromium (`CHROMIUM_BIN` can name its executable). On Pi Roam 1.12.0, the plugin loader rejects some of Pi Roam's own files when pnpm keeps them inside this folder. The first line below moves them out, for every command in the same shell.

```sh
export pnpm_config_virtual_store_dir="$(mktemp -d)"
pnpm install --ignore-scripts --frozen-lockfile
pnpm run check
pnpm test
pnpm run test:page
```
