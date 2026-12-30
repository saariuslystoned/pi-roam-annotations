// Pure formatting and geometry helpers for queued inline annotations and side-chat prompts.

/** One queued inline annotation attached to a conversation composer. */
export type QueuedAnnotation = {
	readonly id: string;
	readonly quote: string;
	readonly note: string;
	readonly createdAt: number;
};

/** A viewport-relative box (subset of DOMRect). */
export type RectLike = {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
	readonly width: number;
	readonly height: number;
};

/** Computed fixed coordinates and placement for a floating selection popover. */
export type PopoverPosition = {
	readonly left: number;
	readonly top: number;
	readonly placement: "above" | "below";
};

/**
 * Normalizes a highlighted excerpt so inline flex chips (which Chromium wraps with stray newlines) stay on one
 * smooth line while real paragraph breaks (blank lines) are preserved.
 */
export function normalizeQuote(text: string): string {
	return text
		.replace(/\r\n?/g, "\n")
		.split(/\n{2,}/)
		.map((paragraph) =>
			paragraph
				.replace(/\s*\n\s*/g, " ")
				.replace(/[ \t]{2,}/g, " ")
				.trim(),
		)
		.filter((paragraph) => paragraph !== "")
		.join("\n\n");
}

/** Collapses internal whitespace runs for single-line chip previews without breaking UTF-16 surrogate pairs. */
export function excerptOf(text: string, max = 96): string {
	const clean = text.replace(/\s+/g, " ").trim();
	if (clean.length <= max) return clean;
	const cut = max - 1;
	const low = clean.charCodeAt(cut);
	const end = low >= 0xdc00 && low <= 0xdfff ? cut - 1 : cut;
	return `${clean.slice(0, Math.max(1, end)).trimEnd()}…`;
}

/** Prefixes every line of `text` with Markdown blockquote `> `. */
function blockquote(text: string): string {
	return normalizeQuote(text)
		.split("\n")
		.map((line) => (line.trim() === "" ? ">" : `> ${line}`))
		.join("\n");
}

/**
 * Formats queued inline annotations into clean Markdown quote blocks separated by blank lines so Pi Roam renders
 * every quote inside its native recessed quote card with each inline note cleanly beneath it.
 */
export function formatAnnotationsForSend(annotations: readonly QueuedAnnotation[]): string {
	if (annotations.length === 0) return "";
	return annotations
		.map((item) => {
			const quoted = blockquote(item.quote);
			const note = item.note.trim();
			return note === "" ? quoted : `${quoted}\n\n${note}`;
		})
		.join("\n\n");
}

/** Formats the initial prompt submitted into a forked side chat when the user types an inline question. */
export function formatSideChatPrompt(quote: string, question?: string): string {
	const quoted = blockquote(quote);
	const trimmed = question?.trim() ?? "";
	if (trimmed === "") return quoted;
	return `${quoted}\n\n${trimmed}`;
}

/**
 * Places a floating popover centered horizontally over `selection`, preferring above it and flipping below when there
 * is not enough room above, always clamped within `viewport` with `margin` padding.
 */
export function clampPopoverPosition(
	selection: RectLike,
	popover: { readonly width: number; readonly height: number },
	viewport: { readonly width: number; readonly height: number },
	options?: { readonly gap?: number; readonly margin?: number },
): PopoverPosition {
	const gap = options?.gap ?? 10;
	const margin = options?.margin ?? 12;
	const centerX = selection.left + selection.width / 2;
	const rawLeft = centerX - popover.width / 2;
	const maxLeft = Math.max(margin, viewport.width - popover.width - margin);
	const left = Math.min(Math.max(rawLeft, margin), maxLeft);

	const aboveTop = selection.top - popover.height - gap;
	if (aboveTop >= margin) {
		return { left, top: aboveTop, placement: "above" };
	}

	const belowTop = selection.bottom + gap;
	const maxTop = Math.max(margin, viewport.height - popover.height - margin);
	if (belowTop <= maxTop) {
		return { left, top: belowTop, placement: "below" };
	}

	return {
		left,
		top: Math.min(Math.max(aboveTop, margin), maxTop),
		placement: "above",
	};
}
