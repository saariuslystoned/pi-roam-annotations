// Unit tests for pure annotation formatting, popover viewport clamping, and reactive store operations.

import assert from "node:assert/strict";
import { it } from "node:test";
import { AnnotationsStore, MAX_ANNOTATIONS, storageKey } from "../annotations-store.ts";
import {
	clampPopoverPosition,
	excerptOf,
	formatAnnotationsForSend,
	formatSideChatPrompt,
	normalizeQuote,
} from "../format.ts";

it("normalizes inline flex-chip newlines while preserving paragraph breaks", () => {
	assert.equal(normalizeQuote("added to \npackage.json), and/or"), "added to package.json), and/or");
	assert.equal(normalizeQuote("First paragraph.\n\nSecond paragraph."), "First paragraph.\n\nSecond paragraph.");
});

it("formats single and multiple queued annotations cleanly", () => {
	assert.equal(formatAnnotationsForSend([]), "");

	assert.equal(
		formatAnnotationsForSend([{ id: "1", quote: "First line\nSecond line", note: "", createdAt: 1 }]),
		"> First line Second line",
	);

	assert.equal(
		formatAnnotationsForSend([
			{ id: "1", quote: "All 135 plugin tests passed.", note: "Check browser test too", createdAt: 1 },
		]),
		"> All 135 plugin tests passed.\n\nCheck browser test too",
	);

	assert.equal(
		formatAnnotationsForSend([
			{ id: "1", quote: "First excerpt", note: "Note one", createdAt: 1 },
			{ id: "2", quote: "Second excerpt", note: "", createdAt: 2 },
		]),
		"> First excerpt\n\nNote one\n\n> Second excerpt",
	);
});

it("formats side-chat prompts with blockquote and optional question", () => {
	assert.equal(formatSideChatPrompt("Hello world"), "> Hello world");
	assert.equal(formatSideChatPrompt("Hello world", "Why did this happen?"), "> Hello world\n\nWhy did this happen?");
});

it("truncates excerpts cleanly without splitting surrogate pairs", () => {
	assert.equal(excerptOf("  hello   world  ", 40), "hello world");
	assert.equal(excerptOf("abcdefghij", 6), "abcde…");
	const withEmoji = "hello 😀 world";
	const cut = excerptOf(withEmoji, 8);
	assert.ok(cut.endsWith("…"));
	// No lone leading surrogate at the cut boundary.
	const beforeEllipsis = cut.charCodeAt(cut.length - 2);
	assert.ok(!(beforeEllipsis >= 0xd800 && beforeEllipsis <= 0xdbff));
});

it("clamps floating popover position inside viewport and flips below near top edge", () => {
	const above = clampPopoverPosition(
		{ left: 400, top: 200, right: 600, bottom: 224, width: 200, height: 24 },
		{ width: 240, height: 40 },
		{ width: 1200, height: 800 },
	);
	assert.equal(above.placement, "above");
	assert.equal(above.left, 380);
	assert.equal(above.top, 150);

	const flipped = clampPopoverPosition(
		{ left: 10, top: 16, right: 80, bottom: 36, width: 70, height: 20 },
		{ width: 240, height: 40 },
		{ width: 1200, height: 800 },
	);
	assert.equal(flipped.placement, "below");
	assert.equal(flipped.left, 12);
	assert.equal(flipped.top, 46);
});

it("manages add, update, remove, takeAll, restore, and capacity in AnnotationsStore", () => {
	const store = new AnnotationsStore();
	try {
		assert.equal(storageKey(undefined, "1"), undefined);
		assert.equal(storageKey("s1", "1"), "saarius.annotations.v1:s1:1");

		assert.equal(store.add("   ", "ignored"), undefined);
		const first = store.add("Budget check passed", "Verify edge case");
		assert.ok(first !== undefined);
		assert.equal(store.read().length, 1);

		store.update(first.id, "Updated note");
		assert.equal(store.read()[0]?.note, "Updated note");

		const taken = store.takeAll();
		assert.equal(taken.length, 1);
		assert.equal(store.read().length, 0);

		store.restore(taken);
		assert.equal(store.read().length, 1);

		store.remove(first.id);
		assert.equal(store.read().length, 0);

		for (let i = 0; i < MAX_ANNOTATIONS + 5; i += 1) {
			store.add(`Quote ${i}`, "");
		}
		assert.equal(store.read().length, MAX_ANNOTATIONS);
	} finally {
		store.dispose();
	}
});
