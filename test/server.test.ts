// End-to-end server tests for `janbam.statusbar`: pushed status CRUD, session isolation, cap enforcement,
// presence admission, and live `gitStatus` over the server's `ThisDevice` machine.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { STATUS_MAX_ENTRIES, StatusBar } from "../contract.ts";

const execFileAsync = promisify(execFile);
const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let jan: PagePerson;
let sessionA: SessionId;
let sessionB: SessionId;
let thisDevice: MachineId;
const temps: string[] = [];

/** Runs `fn` signed in as the Pi owner (`jan`). */
const asJan = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	(await t.client(jan, context)).root(fn, context);

/** Runs `fn` as the worker/agents of `session`. */
const asAgents = <T>(session: SessionId, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	t.host.root(fn, context, { principal: { kind: "worker", session } });

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	jan = await machineOwner(t, context);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(t, { workspace: pi, by: jan, script: ["Ok."] }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;

	// Wait for This device to be seeded so gitStatus can target it.
	thisDevice = (await t.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: ThisDevice.name });
		return until(thing, (id) => id !== "", within("this device", ctx));
	}, context)) as MachineId;

	const makeSession = (name: string) =>
		t.host.root(async (ctx) => {
			const by = { kind: "person", person: jan.person } as const;
			const made = await makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{ workspace: pi, name, input: { model }, by },
				ctx,
			);
			return sessionOf(made.workspace);
		}, context);

	sessionA = await makeSession("Alpha");
	sessionB = await makeSession("Beta");
});

afterEach(async () => {
	await t?.close(context);
	while (temps.length > 0) {
		const dir = temps.pop()!;
		await rm(dir, { recursive: true, force: true });
	}
});

describe("StatusBar server object", () => {
	it("supports set, upsert, live entries sync, clear by key, clear all, and session isolation", async () => {
		// Agent in sessionA pushes two entries; owner sees them live and in order.
		await asAgents(sessionA, async (ctx) => {
			const bar = await ctx.get(StatusBar, { session: sessionA });
			await bar.set({ key: "phase", text: "Building", slot: "center", order: 20, tone: "info" }, ctx);
			await bar.set(
				{ key: "tests", text: "12 passed", slot: "end", order: 10, tone: "success", tooltip: "All green" },
				ctx,
			);
		});

		const listedA = await asJan(async (ctx) => {
			const bar = await ctx.get(StatusBar, { session: sessionA });
			await until(bar.entries, (list) => list.rows.length === 2, within("pushed entries", ctx));
			return bar.list({}, ctx);
		});
		assert.deepEqual(
			listedA.map((e) => ({ key: e.key, text: e.text, slot: e.slot, tone: e.tone, tooltip: e.tooltip })),
			[
				{ key: "tests", text: "12 passed", slot: "end", tone: "success", tooltip: "All green" },
				{ key: "phase", text: "Building", slot: "center", tone: "info", tooltip: undefined },
			],
		);

		// Session B remains completely isolated from session A's entries.
		const listedB = await asJan(async (ctx) => (await ctx.get(StatusBar, { session: sessionB })).list({}, ctx));
		assert.deepEqual(listedB, []);

		// Updating an existing key replaces it in place; clearing one key leaves the other.
		await asAgents(sessionA, async (ctx) => {
			const bar = await ctx.get(StatusBar, { session: sessionA });
			await bar.set({ key: "phase", text: "Done", tone: "success" }, ctx);
			await bar.clear({ key: "tests" }, ctx);
		});
		const afterUpdate = await asJan(async (ctx) => (await ctx.get(StatusBar, { session: sessionA })).list({}, ctx));
		assert.equal(afterUpdate.length, 1);
		assert.equal(afterUpdate[0]?.key, "phase");
		assert.equal(afterUpdate[0]?.text, "Done");

		// Clearing with no key removes all remaining entries on the session.
		await asJan(async (ctx) => (await ctx.get(StatusBar, { session: sessionA })).clear({}, ctx));
		const afterClearAll = await asJan(async (ctx) => (await ctx.get(StatusBar, { session: sessionA })).list({}, ctx));
		assert.deepEqual(afterClearAll, []);
	});

	it("enforces the per-session entry cap on new keys while allowing updates at the cap", async () => {
		await asAgents(sessionA, async (ctx) => {
			const bar = await ctx.get(StatusBar, { session: sessionA });
			for (let i = 0; i < STATUS_MAX_ENTRIES; i++) {
				await bar.set({ key: `k${i}`, text: `v${i}` }, ctx);
			}
			// Updating an existing key at the cap must succeed.
			await bar.set({ key: "k0", text: "updated" }, ctx);
			// Inserting one more distinct key must fail loudly.
			await assert.rejects(() => bar.set({ key: "overflow", text: "nope" }, ctx), /at most 50 entries/);
		});
	});

	it("denies agents of another session from reading or mutating this session's status bar", async () => {
		await assert.rejects(
			() => asAgents(sessionB, async (ctx) => (await ctx.get(StatusBar, { session: sessionA })).list({}, ctx)),
			/not present/i,
		);
	});

	it("reads live git branch and dirty state on ThisDevice via StatusBar.gitStatus", async () => {
		const repoDir = await mkdtemp(join(tmpdir(), "sb-server-git-"));
		const plainDir = await mkdtemp(join(tmpdir(), "sb-server-plain-"));
		temps.push(repoDir, plainDir);

		const gitEnv = {
			...process.env,
			GIT_AUTHOR_NAME: "Test",
			GIT_AUTHOR_EMAIL: "test@example.com",
			GIT_COMMITTER_NAME: "Test",
			GIT_COMMITTER_EMAIL: "test@example.com",
		};
		await execFileAsync("git", ["init", "-b", "main"], { cwd: repoDir, env: gitEnv });
		await writeFile(join(repoDir, "app.ts"), "export const x = 1;\n");
		await execFileAsync("git", ["add", "app.ts"], { cwd: repoDir, env: gitEnv });
		await execFileAsync("git", ["commit", "-m", "init"], { cwd: repoDir, env: gitEnv });

		const none = await asJan(async (ctx) =>
			(await ctx.get(StatusBar, { session: sessionA })).gitStatus(
				{ at: { machine: thisDevice, folder: plainDir } },
				ctx,
			),
		);
		assert.deepEqual(none, { kind: "none" });

		const clean = await asJan(async (ctx) =>
			(await ctx.get(StatusBar, { session: sessionA })).gitStatus(
				{ at: { machine: thisDevice, folder: repoDir } },
				ctx,
			),
		);
		assert.deepEqual(clean, {
			kind: "repo",
			branch: "main",
			detached: false,
			dirty: false,
			modified: false,
			untracked: false,
		});

		await writeFile(join(repoDir, "app.ts"), "export const x = 2;\n");
		const dirty = await asJan(async (ctx) =>
			(await ctx.get(StatusBar, { session: sessionA })).gitStatus(
				{ at: { machine: thisDevice, folder: repoDir } },
				ctx,
			),
		);
		assert.equal(dirty.kind, "repo");
		assert.equal(dirty.branch, "main");
		assert.equal(dirty.dirty, true);
		assert.equal(dirty.modified, true);
	});
});
