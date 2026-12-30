// Draw the status bar against an actual session and Git repository to check displayed paths, labels and live entries.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, sessionOf } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPageOptions, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type StatusBarContext, statusBarItem } from "../contract.web.ts";
import { ComposerStatusBar, SessionStatusBar } from "../status-bar.tsx";
import { makeRepo, pushStatus } from "./status-bar.node.ts";

/** Mounts the bar for a session in the case's own repository. */
async function mountStatusBar(
	path: string,
	branch: string,
	state: Parameters<typeof makeRepo>[2],
	facets: ComponentPageOptions["facets"] = [],
) {
	const page = await componentPage({
		builtIns: ["things", "transcript", "sessions", "environments", "mentions", "preferences"],
		facets,
	});
	const device = (await page.things.placesIn(page.pi)).find(({ kind }) => kind === ThisDevice.name);
	assert.ok(device);
	const { folder, short } = await makeRepo(path, branch, state);
	const workspace = await page.things.makeWorkspace({
		workspace: page.team,
		kind: SessionWorkspace.name,
		name: "Work",
		by: { kind: "person", person: page.person },
		input: { location: { kind: "folder", location: { machine: ids.thing(device.thing, ThisDevice), folder } } },
	});
	const session = sessionOf(workspace);
	page.render(<SessionStatusBar session={session} conversation={ROOT_CONVERSATION} />);
	return { session, short };
}

describe("SessionStatusBar page UI", () => {
	it("renders tail-truncated working directory and clean/dirty Git branch with star", async () => {
		await mountStatusBar("src/pi-roam/apps/roam/plugins/transcript", "feat/status-bar", "dirty");

		await waitFor(() => {
			assert.equal(document.querySelector("[data-status-cwd]")?.textContent, "…/plugins/transcript");
			assert.equal(document.querySelector("[data-status-git-branch]")?.textContent, "feat/status-bar");
			assert.equal(document.querySelector("[data-status-git-dirty]")?.textContent, "*");
			assert.equal(
				document.querySelector("[data-status-item='git']")?.getAttribute("title"),
				"Git branch feat/status-bar (uncommitted changes)",
			);
		});
	});

	it("omits the star on a clean branch and formats detached HEAD with @", async () => {
		const { short } = await mountStatusBar("work/pi-plugins", "main", "detached");

		await waitFor(() => {
			assert.equal(document.querySelector("[data-status-cwd]")?.textContent, "~/work/pi-plugins");
			assert.equal(document.querySelector("[data-status-git-branch]")?.textContent, `@${short}`);
		});
		assert.ok(document.querySelector("[data-status-git-dirty]") === null);
	});

	it("keeps right-to-left branch names in one text run with their own direction", async () => {
		const branch = "إصلاح-شريط-الحالة";
		await mountStatusBar("work/pi-plugins", branch, "clean");

		await waitFor(() => {
			const label = document.querySelector("[data-status-git-branch]");
			assert.equal(label?.childElementCount, 1);
			assert.equal(label?.firstElementChild?.getAttribute("dir"), "auto");
			assert.equal(label?.textContent, branch);
		});
	});

	it("renders live pushed entries and custom StatusBarItems contributed by another plugin", async () => {
		// Second plugin contributing a custom React segment to the center zone.
		const customSegment = ({ location }: StatusBarContext) => (
			<span data-custom-segment="">{location === null ? "nowhere" : "custom-ready"}</span>
		);
		const extraFacet = defineFacet((_host, self) => {
			statusBarItem(self, {
				slot: "center",
				part: "acme.extra.badge",
				order: 30,
				component: customSegment,
			});
		});

		const { session } = await mountStatusBar("work/pi-plugins", "main", "clean", [
			{ name: "acme.extra", facet: extraFacet },
		]);

		// Verify third-party StatusBarItems contribution receives live location context.
		await waitFor(() => {
			assert.equal(document.querySelector("[data-custom-segment]")?.textContent, "custom-ready");
		});

		// Push a server status entry live and verify it renders in the requested end zone with its tone.
		await pushStatus(session, true);

		await waitFor(() => {
			const pill = document.querySelector("[data-status-entry='ci']");
			assert.equal(pill?.textContent, "Tests green");
			assert.equal(pill?.getAttribute("data-tone"), "success");
		});

		// Clearing entries removes the pill live.
		await pushStatus(session, false);
		await waitFor(() => {
			assert.ok(document.querySelector("[data-status-entry='ci']") === null);
		});
	});

	it("renders nothing in ComposerStatusBar outside a session (start screen)", async () => {
		const page = await componentPage({ builtIns: ["transcript", "mentions", "preferences"] });
		page.render(<ComposerStatusBar focus={() => {}} insert={() => {}} where={{ workspace: page.pi }} />);
		await page.loaded();
		assert.ok(document.querySelector("[data-status-bar]") === null);
	});
});
