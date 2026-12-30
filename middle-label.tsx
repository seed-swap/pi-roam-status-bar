import type { ComponentProps } from "react";
import styles from "./status-bar.module.css";

/** Keeps combining marks and joined emoji intact when a label is split. */
const graphemes = new Intl.Segmenter();

/** Right-to-left script blocks and bidi controls, where splitting can change joining or order. */
const bidiSensitive =
	/[\u0590-\u08ff\u200e\u200f\u202a-\u202e\u2066-\u2069\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1eeff}]/u;

/** Lets the browser trim a label in the middle as its available width changes. */
export function MiddleLabel({
	text,
	className,
	...props
}: Omit<ComponentProps<"span">, "children"> & { readonly text: string }) {
	// Keep whitespace at the split visible without letting the label break onto another line.
	const line = text.replace(/[\n\r\f]+/g, " ");
	const labelClass = className === undefined ? styles.label : `${styles.label} ${className}`;

	// Keep bidi text in a single run so it still shapes and reads correctly even when it fits.
	if (bidiSensitive.test(line)) {
		return (
			<span {...props} className={labelClass}>
				<span className={styles.prefix} dir="auto">
					{line}
				</span>
			</span>
		);
	}

	const parts = [...graphemes.segment(line)];
	const split = parts[Math.ceil(parts.length / 2)]?.index ?? line.length;
	return (
		<span {...props} className={labelClass}>
			<span className={styles.prefix}>{line.slice(0, split)}</span>
			<span className={styles.suffix}>{line.slice(split)}</span>
		</span>
	);
}
