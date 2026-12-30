// Path formatting for the status bar: tail-truncates working directories so the deepest (most meaningful) end stays visible.

import { fromHome } from "@earendil-works/pi-roam/v1";

/** Default maximum number of trailing directory segments kept after an ellipsis. */
export const DEFAULT_MAX_SEGMENTS = 2;

/** Default maximum character length before collapsing further toward the tail. */
export const DEFAULT_MAX_CHARS = 36;

/** Options controlling how `truncateTailPath` shortens a working directory. */
export type TailPathOptions = {
	/** Known home directory on the same machine; rewritten to `~` when the path sits inside it. */
	readonly home?: string | undefined;
	/** Maximum trailing path segments kept when shortening deep paths (default `2`). */
	readonly maxSegments?: number | undefined;
	/** Character budget before dropping older segments or left-truncating the final segment (default `36`). */
	readonly maxChars?: number | undefined;
};

/**
 * Formats `folder` for a compact status bar, preserving the end of the path.
 * Rewrites `home` prefix to `~` when known, keeps short paths intact, collapses deep ancestors to `…/a/b`,
 * and left-truncates an overlong final segment so the tail stays readable.
 */
export function truncateTailPath(folder: string, options: TailPathOptions = {}): string {
	const maxSegments = Math.max(1, options.maxSegments ?? DEFAULT_MAX_SEGMENTS);
	const maxChars = Math.max(4, options.maxChars ?? DEFAULT_MAX_CHARS);

	// Rewrite machine home prefix to `~` when provided and matching.
	const homeShort = options.home === undefined ? undefined : fromHome(folder, options.home);
	const raw = homeShort ?? folder;
	if (raw === "" || raw === "~" || raw === "/" || raw === "\\") return raw;

	// Detect path separator (Windows drive/UNC vs POSIX) and strip redundant trailing separators.
	const sep = raw.includes("\\") && !raw.includes("/") ? "\\" : "/";
	const trimmed = stripTrailingSeparators(raw, sep);
	if (trimmed === "~" || trimmed === sep || /^[A-Za-z]:\\?$/.test(trimmed)) return trimmed;

	// Split into non-empty segments and check whether the whole path already fits cleanly.
	const segments = trimmed.split(sep).filter((part) => part !== "");
	const startsWithHome = segments[0] === "~";
	const allowedWholeSegments = startsWithHome ? maxSegments + 1 : maxSegments;
	if (segments.length <= allowedWholeSegments && trimmed.length <= maxChars) return trimmed;

	// Prefer keeping the last `maxSegments` segments prefixed by `…/`, shrinking segment count if over `maxChars`.
	for (let take = Math.min(maxSegments, segments.length); take >= 1; take--) {
		const tail = segments.slice(-take).join(sep);
		const needsEllipsis = take < segments.length;
		const candidate = needsEllipsis ? `…${sep}${tail}` : trimmed;
		if (candidate.length <= maxChars) return candidate;
	}

	// Single final segment still exceeds `maxChars`: keep the rightmost characters prefixed with `…`.
	const last = segments.at(-1) ?? trimmed;
	return `…${last.slice(-(maxChars - 1))}`;
}

/** Removes trailing `sep` characters unless the path is a bare root (`/`, `\`, or `C:\`). */
function stripTrailingSeparators(path: string, sep: string): string {
	let end = path.length;
	while (end > 1 && path[end - 1] === sep) {
		// Preserve Windows drive root such as `C:\`.
		if (end === 3 && path[1] === ":") break;
		end--;
	}
	return path.slice(0, end);
}
