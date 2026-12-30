// Unit tests for tail-truncation of working directory paths (`path-format.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { truncateTailPath } from "../path-format.ts";

describe("truncateTailPath", () => {
	it("rewrites home directory and keeps short paths intact", () => {
		assert.equal(truncateTailPath("/home/robin", { home: "/home/robin" }), "~");
		assert.equal(truncateTailPath("/home/robin/work/pi-plugins", { home: "/home/robin" }), "~/work/pi-plugins");
		assert.equal(truncateTailPath("/tmp"), "/tmp");
		assert.equal(truncateTailPath("/"), "/");
	});

	it("truncates deep paths to the last two segments prefixed by an ellipsis", () => {
		assert.equal(
			truncateTailPath("/home/robin/src/pi:roam/apps/roam/plugins/transcript", { home: "/home/robin" }),
			"…/plugins/transcript",
		);
		assert.equal(truncateTailPath("/var/log/nginx/sites-enabled/default"), "…/sites-enabled/default");
	});

	it("strips redundant trailing slashes without corrupting roots", () => {
		assert.equal(truncateTailPath("/home/robin/work/pi-plugins///", { home: "/home/robin" }), "~/work/pi-plugins");
		assert.equal(truncateTailPath("///"), "/");
		assert.equal(truncateTailPath("C:\\"), "C:\\");
	});

	it("falls back to fewer segments and then left-truncates an overlong final segment", () => {
		assert.equal(
			truncateTailPath("/a/long-parent-directory/long-child-directory", { maxChars: 24 }),
			"…/long-child-directory",
		);
		const veryLong = truncateTailPath("/a/b/super-extremely-long-repository-directory-name", { maxChars: 20 });
		assert.equal(veryLong.length, 20);
		assert.ok(veryLong.startsWith("…"));
		assert.ok(veryLong.endsWith("directory-name"));
	});

	it("preserves backslash separators on Windows paths", () => {
		assert.equal(truncateTailPath("C:\\Users\\jan\\code\\pi\\apps\\roam"), "…\\apps\\roam");
	});
});
