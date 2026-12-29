// Per-conversation reactive store for queued inline annotations, backed by sessionStorage (so unsent private
// annotations stay in the current tab across reloads) plus live DOM Range highlights and badge positioning.

import type { QueuedAnnotation } from "./format.ts";

/** Live annotation item with an optional DOM Range for highlight painting and scroll-back. */
export type LiveAnnotation = QueuedAnnotation & {
	readonly range?: Range | undefined;
};

/** Snapshot of badge coordinates for one live annotation currently visible in the viewport. */
export type HighlightBadge = {
	readonly id: string;
	readonly number: number;
	readonly top: number;
	readonly left: number;
};

/** CSS Custom Highlight Registry name used to paint queued highlights over transcript text. */
const HIGHLIGHT_NAME = "saarius-annotations";

/** Maximum queued annotations per conversation. */
export const MAX_ANNOTATIONS = 25;

const STORAGE_PREFIX = "saarius.annotations.v1:";

/** Storage key for a conversation's queued annotations. */
export function storageKey(session: string | undefined, conversation: string | undefined): string | undefined {
	if (session === undefined || conversation === undefined) return undefined;
	return `${STORAGE_PREFIX}${session}:${conversation}`;
}

/** Loads persisted annotations from sessionStorage (fails safe to empty array). */
function readStored(key: string | undefined): LiveAnnotation[] {
	if (key === undefined || typeof sessionStorage === "undefined") return [];
	try {
		const raw = sessionStorage.getItem(key);
		if (raw === null) return [];
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		const items: LiveAnnotation[] = [];
		for (const item of parsed) {
			if (
				item !== null &&
				typeof item === "object" &&
				typeof item.id === "string" &&
				typeof item.quote === "string" &&
				typeof item.note === "string" &&
				typeof item.createdAt === "number" &&
				item.quote.trim() !== ""
			) {
				items.push({
					id: item.id,
					quote: item.quote,
					note: item.note,
					createdAt: item.createdAt,
				});
			}
		}
		return items.slice(0, MAX_ANNOTATIONS);
	} catch {
		return [];
	}
}

/** Saves serializable annotation fields to sessionStorage. */
function writeStored(key: string | undefined, items: readonly LiveAnnotation[]): void {
	if (key === undefined || typeof sessionStorage === "undefined") return;
	try {
		if (items.length === 0) {
			sessionStorage.removeItem(key);
			return;
		}
		const plain: QueuedAnnotation[] = items.map(({ id, quote, note, createdAt }) => ({
			id,
			quote,
			note,
			createdAt,
		}));
		sessionStorage.setItem(key, JSON.stringify(plain));
	} catch {
		// Ignore quota or privacy-mode storage errors.
	}
}

/** Paints all active DOM ranges across open stores using the CSS Custom Highlight API when available. */
const activeStores = new Set<AnnotationsStore>();

function syncGlobalHighlights(): void {
	if (typeof CSS === "undefined" || !("highlights" in CSS) || typeof Highlight === "undefined") return;
	const ranges: Range[] = [];
	for (const store of activeStores) {
		for (const item of store.read()) {
			if (item.range !== undefined && isLiveRange(item.range)) {
				ranges.push(item.range);
			}
		}
	}
	if (ranges.length === 0) {
		CSS.highlights.delete(HIGHLIGHT_NAME);
	} else {
		CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges));
	}
}

/** Whether `range` is still attached to a live document and non-collapsed. */
export function isLiveRange(range: Range): boolean {
	try {
		return !range.collapsed && range.startContainer.isConnected && range.endContainer.isConnected;
	} catch {
		return false;
	}
}

/** Reactive store holding queued inline annotations for one conversation pane. */
export class AnnotationsStore {
	#items: LiveAnnotation[] = [];
	#key: string | undefined;
	readonly #listeners = new Set<() => void>();

	constructor() {
		activeStores.add(this);
	}

	/** Binds this store to a session/conversation storage key and loads any persisted annotations for it. */
	bind(session: string | undefined, conversation: string | undefined): void {
		const nextKey = storageKey(session, conversation);
		if (nextKey === this.#key) return;
		this.#key = nextKey;
		const loaded = readStored(nextKey);
		// Preserve any in-memory annotations added before the bridge resolved the conversation key.
		if (this.#items.length > 0 && loaded.length === 0) {
			writeStored(nextKey, this.#items);
			return;
		}
		if (this.#items.length > 0 && loaded.length > 0) {
			const seen = new Set(this.#items.map((item) => item.id));
			this.#items = [...loaded.filter((item) => !seen.has(item.id)), ...this.#items].slice(0, MAX_ANNOTATIONS);
			writeStored(nextKey, this.#items);
		} else {
			this.#items = loaded;
		}
		this.#emit();
	}

	/** Releases this store from the global highlight registry. */
	dispose(): void {
		activeStores.delete(this);
		syncGlobalHighlights();
	}

	subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => {
			this.#listeners.delete(listener);
		};
	};

	read = (): readonly LiveAnnotation[] => this.#items;

	/** Adds a new annotation and returns it (or undefined if quote is empty or at max capacity). */
	add(quote: string, note: string, range?: Range): LiveAnnotation | undefined {
		const cleanQuote = quote.trim();
		if (cleanQuote === "" || this.#items.length >= MAX_ANNOTATIONS) return undefined;
		const item: LiveAnnotation = {
			id: crypto.randomUUID(),
			quote: cleanQuote,
			note: note.trim(),
			createdAt: Date.now(),
			range: range?.cloneRange(),
		};
		this.#items = [...this.#items, item];
		writeStored(this.#key, this.#items);
		this.#emit();
		return item;
	}

	/** Updates an annotation's inline note. */
	update(id: string, note: string): void {
		const trimmed = note.trim();
		let changed = false;
		this.#items = this.#items.map((item) => {
			if (item.id !== id) return item;
			if (item.note === trimmed) return item;
			changed = true;
			return { ...item, note: trimmed };
		});
		if (!changed) return;
		writeStored(this.#key, this.#items);
		this.#emit();
	}

	/** Removes one annotation by id. */
	remove(id: string): void {
		const next = this.#items.filter((item) => item.id !== id);
		if (next.length === this.#items.length) return;
		this.#items = next;
		writeStored(this.#key, this.#items);
		this.#emit();
	}

	/** Clears all queued annotations and returns the items that were cleared. */
	takeAll(): readonly LiveAnnotation[] {
		const taken = this.#items;
		if (taken.length === 0) return taken;
		this.#items = [];
		writeStored(this.#key, this.#items);
		this.#emit();
		return taken;
	}

	/** Restores previously taken annotations (e.g. if a send was aborted before dispatch). */
	restore(items: readonly LiveAnnotation[]): void {
		if (items.length === 0) return;
		this.#items = [...items, ...this.#items].slice(0, MAX_ANNOTATIONS);
		writeStored(this.#key, this.#items);
		this.#emit();
	}

	/** Computes viewport-clamped badge coordinates for annotations whose ranges are currently visible in `container`. */
	badgesIn(container: HTMLElement | null): HighlightBadge[] {
		if (container === null) return [];
		const bounds = container.getBoundingClientRect();
		const badges: HighlightBadge[] = [];
		this.#items.forEach((item, index) => {
			if (item.range === undefined || !isLiveRange(item.range)) return;
			if (!container.contains(item.range.commonAncestorContainer)) return;
			const rects = item.range.getClientRects();
			const first = rects[0] ?? item.range.getBoundingClientRect();
			if (first.width === 0 && first.height === 0) return;
			// Only show badges while the highlighted line is inside the visible transcript scroll container.
			if (first.bottom < bounds.top + 8 || first.top > bounds.bottom - 8) return;
			const rightEdge = Math.min(bounds.right - 14, Math.max(bounds.left + 14, first.right + 6));
			badges.push({
				id: item.id,
				number: index + 1,
				top: first.top - 8,
				left: rightEdge,
			});
		});
		return badges;
	}

	#emit(): void {
		syncGlobalHighlights();
		for (const listener of this.#listeners) listener();
	}
}
