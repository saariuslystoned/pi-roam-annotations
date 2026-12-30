// Selection-driven floating pill ("Add to chat" | "Ask in side chat") and inline composer popover for a conversation.

import {
	ArrowUpwardIcon,
	ChatBubbleIcon,
	createPortal,
	ForumIcon,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type KeyboardEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import styles from "./annotations.module.css";
import { useAnnotationHost, useInSideChat } from "./annotations-context.tsx";
import type { HighlightBadge } from "./annotations-store.ts";
import { NOTE_MAX, QUOTE_MAX, SideChats } from "./contract.ts";
import { clampPopoverPosition, excerptOf, normalizeQuote, type RectLike } from "./format.ts";
import { messages } from "./messages.ts";
import { queueSideChatInitialQuote, SideChatPane } from "./side-chat-pane.tsx";

/** Snapshot of an active text selection inside the conversation's transcript. */
type SelectionSnap = {
	readonly text: string;
	readonly rect: RectLike;
	readonly range: Range;
};

type Mode = "pill" | "annotate" | "side-chat";

const NO_READ = [] as const;

/** Checks whether a DOM node is inside an interactive composer/input/popover region where selection popovers should not appear. */
function isIgnoredNode(node: Node | null): boolean {
	if (node === null) return true;
	const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
	if (el === null) return true;
	return (
		el.closest(
			'[data-composer], [data-saarius-popover], [data-saarius-tray], [data-saarius-side-chat-banner], input, textarea, button, [contenteditable="true"]',
		) !== null
	);
}

/** Extracts clean text from a selection Range, collapsing inline flex-chip line breaks and hidden `@` copy spans. */
function cleanSelectionText(sel: Selection, range: Range): string {
	const raw = sel.toString() || range.toString();
	const fragment = range.cloneContents();
	const chips = fragment.querySelectorAll("[data-mention-copy]");
	if (chips.length > 0) {
		for (const chip of chips) {
			// Strip hidden copy/screen-reader spans (e.g. `@worker.ts` inside PathChip / GenericChip).
			for (const hidden of chip.querySelectorAll(
				'[aria-hidden="true"], [class*="at"], [class*="copy"], [class*="said"]',
			)) {
				hidden.remove();
			}
			let visible = (chip.textContent ?? "").replace(/\s+/g, " ").trim();
			// Deduplicate any remaining `label@label` or `@label` pattern.
			const atSplit = visible.indexOf("@");
			if (atSplit > 0) {
				const before = visible.slice(0, atSplit).trim();
				const after = visible.slice(atSplit + 1).trim();
				if (before !== "" && (after === before || after.endsWith(`/${before}`))) {
					visible = before;
				}
			} else if (visible.startsWith("@")) {
				visible = visible.slice(1).trim();
			}
			chip.replaceWith(fragment.ownerDocument.createTextNode(visible));
		}
		const fromFragment = normalizeQuote(fragment.textContent ?? "");
		if (fromFragment !== "") return fromFragment;
	}
	return normalizeQuote(raw);
}

/** Reads the current non-collapsed text selection inside `container`, or `undefined` if outside/ignored. */
function readSelectionIn(container: HTMLElement): SelectionSnap | undefined {
	const sel = container.ownerDocument.getSelection();
	if (sel === null || sel.isCollapsed || sel.rangeCount === 0) return undefined;
	const range = sel.getRangeAt(0);
	const text = cleanSelectionText(sel, range);
	if (text === "") return undefined;
	if (!container.contains(range.commonAncestorContainer)) return undefined;
	if (isIgnoredNode(range.startContainer) || isIgnoredNode(range.endContainer)) return undefined;
	const rect = range.getBoundingClientRect();
	if (rect.width === 0 && rect.height === 0) return undefined;
	return {
		text: text.slice(0, QUOTE_MAX),
		rect: {
			left: rect.left,
			top: rect.top,
			right: rect.right,
			bottom: rect.bottom,
			width: rect.width,
			height: rect.height,
		},
		range: range.cloneRange(),
	};
}

/**
 * Watches selections inside `container`, draws the floating pill & inline popover, and renders numbered badges over
 * live queued highlights.
 */
export function SelectionOverlay({ container }: { readonly container: HTMLDivElement | null }) {
	const host = useAnnotationHost();
	const inSideChat = useInSideChat();
	const side = useSessionSide();
	const { t } = useMessages(messages);

	const session = host?.bridge.session;
	const conversation = host?.bridge.conversation;
	const sideChats = useHeld(SideChats, session === undefined || inSideChat ? undefined : { session }, NO_READ);
	const forker = sideChats.kind === "ready" ? sideChats.held.can.send : undefined;
	const { run: runFork, pending: forking } = useAction(forker);
	const canSideChat =
		!inSideChat && side !== undefined && session !== undefined && conversation !== undefined && forker !== undefined;

	const [snap, setSnap] = useState<SelectionSnap>();
	const [mode, setMode] = useState<Mode>("pill");
	const [draft, setDraft] = useState("");
	const [error, setError] = useState<string>();
	const popoverRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const [popoverSize, setPopoverSize] = useState({ width: 250, height: 42 });

	// Track live badges over highlighted transcript passages.
	const items = useSyncExternalStore(host?.store.subscribe ?? emptySubscribe, host?.store.read ?? emptyList);
	const [badges, setBadges] = useState<HighlightBadge[]>([]);

	const recomputeBadges = useCallback(() => {
		if (host === null) {
			setBadges([]);
			return;
		}
		setBadges(host.store.badgesIn(container));
	}, [host, container]);

	useEffect(() => {
		recomputeBadges();
		if (items.length === 0) return;
		let frame = 0;
		const schedule = () => {
			if (frame !== 0) return;
			frame = window.requestAnimationFrame(() => {
				frame = 0;
				recomputeBadges();
			});
		};
		window.addEventListener("scroll", schedule, true);
		window.addEventListener("resize", schedule);
		return () => {
			window.removeEventListener("scroll", schedule, true);
			window.removeEventListener("resize", schedule);
			if (frame !== 0) window.cancelAnimationFrame(frame);
		};
	}, [items, recomputeBadges]);

	const dismiss = useCallback(() => {
		setSnap(undefined);
		setMode("pill");
		setDraft("");
		setError(undefined);
	}, []);

	// Listen for selection changes inside this conversation container while not typing in the inline popover.
	useEffect(() => {
		if (container === null) return;
		const doc = container.ownerDocument;
		let timer = 0;

		const check = () => {
			const next = readSelectionIn(container);
			setSnap((prev) => {
				if (next === undefined) return undefined;
				if (
					prev !== undefined &&
					prev.text === next.text &&
					Math.abs(prev.rect.top - next.rect.top) < 1 &&
					Math.abs(prev.rect.left - next.rect.left) < 1
				) {
					return prev;
				}
				return next;
			});
		};

		const onSelectionChange = () => {
			// Keep the open inline form stable while the person is typing in it.
			if (mode !== "pill") return;
			window.clearTimeout(timer);
			timer = window.setTimeout(check, 60);
		};

		const onPointerUp = () => {
			if (mode !== "pill") return;
			window.clearTimeout(timer);
			timer = window.setTimeout(check, 10);
		};

		const onPointerDown = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (popoverRef.current?.contains(target)) return;
			if (mode !== "pill") dismiss();
		};

		const onKeyDown = (event: globalThis.KeyboardEvent) => {
			if (event.key === "Escape" && snap !== undefined) {
				dismiss();
			}
		};

		doc.addEventListener("selectionchange", onSelectionChange);
		container.addEventListener("pointerup", onPointerUp);
		doc.addEventListener("pointerdown", onPointerDown, true);
		doc.addEventListener("keydown", onKeyDown);
		// Check any selection already active when the effect attaches.
		if (mode === "pill") check();
		return () => {
			window.clearTimeout(timer);
			doc.removeEventListener("selectionchange", onSelectionChange);
			container.removeEventListener("pointerup", onPointerUp);
			doc.removeEventListener("pointerdown", onPointerDown, true);
			doc.removeEventListener("keydown", onKeyDown);
		};
	}, [container, mode, snap, dismiss]);

	// Measure the rendered popover so clamping stays pixel-accurate across pill <-> inline card transitions.
	const layoutKey = `${snap?.text ?? ""}:${mode}:${error ?? ""}`;
	useLayoutEffect(() => {
		const el = popoverRef.current;
		if (el === null || layoutKey === "::") return;
		const rect = el.getBoundingClientRect();
		if (rect.width > 0 && rect.height > 0) {
			setPopoverSize((prev) =>
				Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
					? prev
					: { width: rect.width, height: rect.height },
			);
		}
	}, [layoutKey]);

	useEffect(() => {
		if (mode !== "pill") inputRef.current?.focus();
	}, [mode]);

	const openAnnotate = useCallback(() => {
		setMode("annotate");
		setDraft("");
		setError(undefined);
	}, []);

	const openSideChatMode = useCallback(() => {
		setMode("side-chat");
		setDraft("");
		setError(undefined);
	}, []);

	const submitAnnotation = useCallback(() => {
		if (host === null || snap === undefined) return;
		host.store.add(snap.text, draft, snap.range);
		container?.ownerDocument.getSelection()?.removeAllRanges();
		dismiss();
		// Return focus to the main composer on the next frame so the person can keep typing or hit Enter again to send.
		const actions = host.bridge.actions;
		if (actions !== null) {
			window.requestAnimationFrame(() => {
				actions.focus({ at: "end" });
			});
		}
	}, [host, snap, draft, container, dismiss]);

	const submitSideChat = useCallback(async () => {
		if (!canSideChat || snap === undefined || forker === undefined || side === undefined) return;
		setError(undefined);
		const question = draft.trim();
		const result = await runFork((ctx) =>
			forker.fork(
				{
					parent: conversation,
					quote: snap.text,
					...(question === "" ? {} : { question }),
				},
				ctx,
			),
		);
		if (result.kind === "failed") {
			setError(result.error);
			return;
		}
		if (result.kind !== "done") return;
		if (question === "") {
			queueSideChatInitialQuote(session, result.value.conversation, snap.text);
		}
		container?.ownerDocument.getSelection()?.removeAllRanges();
		dismiss();
		side.open(SideChatPane, result.value.conversation);
	}, [canSideChat, snap, forker, side, draft, runFork, conversation, session, container, dismiss]);

	const onInputKeyDown = useCallback(
		(event: KeyboardEvent<HTMLTextAreaElement>) => {
			if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				dismiss();
				return;
			}
			if (event.key === "Enter" && !event.shiftKey) {
				event.preventDefault();
				event.stopPropagation();
				if (mode === "annotate") submitAnnotation();
				else if (mode === "side-chat") void submitSideChat();
			}
		},
		[mode, dismiss, submitAnnotation, submitSideChat],
	);

	if (typeof document === "undefined") return null;

	const position =
		snap === undefined
			? undefined
			: clampPopoverPosition(snap.rect, popoverSize, {
					width: window.innerWidth,
					height: window.innerHeight,
				});

	return createPortal(
		<>
			{badges.length === 0 ? null : (
				<div className={styles.badgeLayer} data-saarius-badges="">
					{badges.map((badge) => (
						<button
							aria-label={t("editAnnotation")}
							className={styles.highlightBadge}
							data-saarius-badge={badge.number}
							key={badge.id}
							onClick={() => host?.setEditingId(badge.id)}
							style={{ top: `${badge.top}px`, left: `${badge.left}px` }}
							type="button"
						>
							{badge.number}
						</button>
					))}
				</div>
			)}

			{snap === undefined || position === undefined ? null : (
				<div
					className={`${styles.popover} ${mode === "pill" ? styles.pill : styles.inlineCard}`}
					data-placement={position.placement}
					data-saarius-popover={mode}
					ref={popoverRef}
					style={{ top: `${position.top}px`, left: `${position.left}px` }}
				>
					{mode === "pill" ? (
						<>
							<button
								className={styles.pillButton}
								data-saarius-add-to-chat=""
								onClick={openAnnotate}
								onMouseDown={keepSelection}
								type="button"
							>
								<ChatBubbleIcon />
								<span>{t("addToChat")}</span>
							</button>
							{canSideChat ? (
								<>
									<span aria-hidden="true" className={styles.pillDivider} />
									<button
										className={styles.pillButton}
										data-saarius-ask-side-chat=""
										onClick={openSideChatMode}
										onMouseDown={keepSelection}
										type="button"
									>
										<ForumIcon />
										<span>{t("askInSideChat")}</span>
									</button>
								</>
							) : null}
						</>
					) : (
						<>
							<div className={styles.quotePreview} data-saarius-popover-quote="">
								{excerptOf(snap.text, 180)}
							</div>
							<textarea
								aria-label={t(mode === "annotate" ? "addToChat" : "askInSideChat")}
								className={styles.inlineInput}
								data-saarius-popover-input=""
								disabled={forking}
								maxLength={NOTE_MAX}
								onChange={(event) => setDraft(event.target.value)}
								onKeyDown={onInputKeyDown}
								placeholder={t(mode === "annotate" ? "annotationPlaceholder" : "sideChatPlaceholder")}
								ref={inputRef}
								rows={2}
								value={draft}
							/>
							{error === undefined ? null : (
								<div className={styles.inlineError} data-saarius-popover-error="" role="alert">
									{error}
								</div>
							)}
							<div className={styles.inlineFooter}>
								<span className={styles.inlineHint}>
									{forking
										? t("startingSideChat")
										: t(mode === "annotate" ? "annotationHint" : "sideChatHint")}
								</span>
								<div className={styles.inlineActions}>
									<button className={styles.ghostButton} disabled={forking} onClick={dismiss} type="button">
										{t("cancel")}
									</button>
									<button
										aria-label={t(
											mode === "annotate"
												? "addAnnotation"
												: draft.trim() === ""
													? "openSideChat"
													: "sendSideChat",
										)}
										className={styles.submitCircle}
										data-saarius-popover-submit=""
										disabled={forking}
										onClick={() => {
											if (mode === "annotate") submitAnnotation();
											else void submitSideChat();
										}}
										type="button"
									>
										<ArrowUpwardIcon />
									</button>
								</div>
							</div>
						</>
					)}
				</div>
			)}
		</>,
		document.body,
	);
}

/** Prevents clicking the pill from clearing the highlighted DOM selection before the click fires. */
function keepSelection(event: { preventDefault(): void }): void {
	event.preventDefault();
}

function emptySubscribe(): () => void {
	return () => {};
}

const EMPTY: readonly never[] = [];
function emptyList(): readonly never[] {
	return EMPTY;
}
