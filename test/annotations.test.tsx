// Real-browser component tests for highlight -> Add to chat -> queued chips -> edit/remove/send flow.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AttachDrop, type ComposerHandle, TranscriptDock } from "@earendil-works/pi-roam/v1/web/transcript";
import { fireEvent, waitFor } from "@testing-library/dom";
import { createRef } from "react";
import { InSideChatContext } from "../annotations-context.tsx";

function selectText(element: HTMLElement, start: number, end: number): void {
	const textNode = element.firstChild;
	assert.ok(textNode !== null, "expected text node");
	const range = document.createRange();
	range.setStart(textNode, start);
	range.setEnd(textNode, end);
	const selection = window.getSelection();
	assert.ok(selection !== null, "expected window selection");
	selection.removeAllRanges();
	selection.addRange(range);
	fireEvent(document, new Event("selectionchange"));
}

it("queues inline annotations from highlighted transcript text, edits, removes, and sends them", async () => {
	const page = await componentPage({ as: "participant" });
	const inserted: string[] = [];
	const composerRef = createRef<ComposerHandle>();
	composerRef.current = {
		quote: () => {},
		insert: (value) => {
			inserted.push(
				typeof value === "string" ? value : value.map((s) => (typeof s === "string" ? s : s.label)).join(""),
			);
		},
		fill: () => {},
	};

	page.render(
		<AttachDrop to={composerRef}>
			<div style={{ padding: "80px 40px", userSelect: "text" }}>
				<article data-transcript-answer="final">
					<p data-testid="answer-text">
						We also caught and fixed a budget integration issue in #23 before merging. All 135 plugin tests
						passed.
					</p>
				</article>
				<TranscriptDock>
					<div data-composer="">
						<div data-message="" />
					</div>
				</TranscriptDock>
			</div>
		</AttachDrop>,
	);

	// 1. Highlight text inside the transcript answer.
	const paragraph = await page.screen.findByTestId("answer-text");
	selectText(paragraph, 0, 62);

	// 2. Floating pill shows "Add to chat"; clicking it opens the inline annotation composer.
	const addToChatBtn = await page.screen.findByRole("button", { name: "Add to chat" }, { timeout: 5000 });
	await page.user.click(addToChatBtn);

	const noteInput = await page.screen.findByRole("textbox", { name: "Add to chat" });
	await page.user.type(noteInput, "annotations in chat from highlighting");
	await page.user.keyboard("{Enter}");

	// 3. Queued chip appears in the tray with number badge 1, note, With reply tag, and excerpt preview.
	await waitFor(() => {
		const tray = document.querySelector("[data-saarius-tray]");
		assert.ok(tray !== null, "annotation tray should appear");
		assert.match(tray.textContent ?? "", /annotations in chat from highlighting/);
		assert.match(tray.textContent ?? "", /With reply/);
		assert.match(tray.textContent ?? "", /We also caught and fixed/);
	});

	// 4. Numbered badge appears over the highlighted text.
	await waitFor(() => {
		const badge = document.querySelector('[data-saarius-badge="1"]');
		assert.ok(badge !== null, "numbered highlight badge should render");
	});

	// 5. Queue a second highlight without a note, then edit its note, then remove the second chip.
	selectText(paragraph, 75, 102);
	const addSecondBtn = await page.screen.findByRole("button", { name: "Add to chat" }, { timeout: 5000 });
	await page.user.click(addSecondBtn);
	const secondInput = await page.screen.findByRole("textbox", { name: "Add to chat" });
	await page.user.click(secondInput);
	await page.user.keyboard("{Enter}");

	await waitFor(() => {
		assert.ok(document.querySelector('[data-saarius-chip="2"]') !== null, "second chip should appear");
	});

	const removeSecond = document.querySelector('[data-saarius-chip-remove="2"]') as HTMLButtonElement;
	assert.ok(removeSecond !== null);
	await page.user.click(removeSecond);
	await waitFor(() => {
		assert.equal(document.querySelector('[data-saarius-chip="2"]'), null, "second chip should be removed");
	});

	// 6. Clicking Send on the tray flushes the formatted annotation into the composer and empties the tray.
	const sendBtn = document.querySelector("[data-saarius-tray-send]") as HTMLButtonElement;
	assert.ok(sendBtn !== null);
	await page.user.click(sendBtn);

	await waitFor(() => {
		assert.equal(document.querySelector("[data-saarius-tray]"), null, "tray should clear after send");
		assert.equal(inserted.length, 1);
		assert.match(inserted[0]!, /> We also caught and fixed/);
		assert.match(inserted[0]!, /annotations in chat from highlighting/);
	});
});

it("hides Ask in side chat inside a side chat and shows the jump-to-bottom button when scrolled up", async () => {
	const page = await componentPage({ as: "participant" });
	const composerRef = createRef<ComposerHandle>();
	composerRef.current = { quote: () => {}, insert: () => {}, fill: () => {} };

	page.render(
		<InSideChatContext value={true}>
			<div style={{ height: "320px", display: "flex", flexDirection: "column" }}>
				<AttachDrop to={composerRef}>
					<div
						data-testid="scroller"
						data-transcript-scroller=""
						style={{ flex: 1, minHeight: 0, overflowY: "auto", userSelect: "text" }}
					>
						<div style={{ height: "1200px", padding: "40px" }}>
							<p data-testid="side-text">Side chat text that should allow Add to chat only.</p>
						</div>
					</div>
					<TranscriptDock>
						<div data-composer="">
							<div data-message="" />
						</div>
					</TranscriptDock>
				</AttachDrop>
			</div>
		</InSideChatContext>,
	);

	// 1. Inside Side Chat, highlighting offers "Add to chat" but prohibits nested "Ask in side chat".
	const sideText = await page.screen.findByTestId("side-text");
	selectText(sideText, 0, 20);
	await page.screen.findByRole("button", { name: "Add to chat" }, { timeout: 5000 });
	assert.equal(
		page.screen.queryByRole("button", { name: "Ask in side chat" }),
		null,
		"nested Ask in side chat must be hidden inside a side chat",
	);

	// 2. Scroller starts at top (far from bottom), so the circular Jump-to-bottom button appears.
	const jumpBtn = await page.screen.findByRole("button", { name: "Scroll to bottom" }, { timeout: 5000 });
	await page.user.click(jumpBtn);

	// 3. Clicking it scrolls to the bottom and hides the button.
	const scroller = await page.screen.findByTestId("scroller");
	await waitFor(() => {
		const remaining = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
		assert.ok(remaining <= 20, `expected scroller near bottom, got ${remaining}px remaining`);
		assert.equal(document.querySelector("[data-saarius-jump-bottom]"), null, "jump button should hide at bottom");
	});
});
