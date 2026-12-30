// Web facet for Annotations & Side Chat:
// - Wraps every conversation (`AttachDrop`) with selection-based inline annotation + side-chat popovers and
//   seamless pre-submit annotation flushing while keeping Pi Roam's native file & mention drag-and-drop intact.
// - Enhances `TranscriptDock` to render a crisp floating Jump-to-bottom button and the queued annotation chips tray
//   right above the composer.
// - Registers a zero-DOM `ComposerParts` footer bridge so each conversation knows its session/conversation ids,
//   empty state, and Elanor `ComposerActions`.
// - Registers `SideChatPane` in `SessionParts` for forked, context-preserving side conversations.

import { type ComposerActions, Composer as ElanorComposer } from "@earendil-works/elanor-react";
import { defineFacet, type JsonValue, Translations } from "@earendil-works/pi-roam/v1";
import type { MentionPart, MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import {
	ArrowDownwardIcon,
	Components,
	componentOf,
	ForumIcon,
	LinkIcon,
	UploadFileIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { carriesMentions, droppedMentions, type MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import {
	AttachDrop,
	type AttachDropProps,
	type ComposerButtonProps,
	type ComposerHandle,
	type ComposerSegment,
	composerPart,
	SessionParts,
	sidePart,
	TranscriptColumn,
	TranscriptDock,
	type TranscriptDockProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type DragEvent,
	type KeyboardEvent,
	type MouseEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { AnnotationTray } from "./annotation-tray.tsx";
import styles from "./annotations.module.css";
import {
	AnnotationContext,
	type AnnotationHostContext,
	type ConversationBridge,
	useAnnotationHost,
} from "./annotations-context.tsx";
import { AnnotationsStore } from "./annotations-store.ts";
import { formatAnnotationsForSend } from "./format.ts";
import { messages } from "./messages.ts";
import { SelectionOverlay } from "./selection-popover.tsx";
import { SideChatPane, SideChatPaneView, SideChatTabName, sideChatRoute } from "./side-chat-pane.tsx";

type Taken = "files" | "mentions";

/** Minimum distance from the bottom (in px) before showing the floating Jump-to-bottom button. */
const JUMP_THRESHOLD_PX = 100;

/** Distance in pixels from the bottom edge of a transcript scroller (handles normal and `data-reversed` scrollers). */
function distanceFromBottom(scroller: HTMLElement): number {
	if (scroller.hasAttribute("data-reversed")) {
		return Math.abs(scroller.scrollTop);
	}
	return Math.max(0, scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight);
}

/** Enhanced `AttachDrop`: preserves native file/mention drop and hosts inline annotations & side-chat selection UI. */
function AnnotatedAttachDrop({ to, children }: AttachDropProps) {
	const { t } = useMessages(messages);
	const [over, setOver] = useState<Taken>();
	const [zoneEl, setZoneEl] = useState<HTMLDivElement | null>(null);
	const [store] = useState(() => new AnnotationsStore());
	const [bridge, setBridge] = useState<ConversationBridge>({
		session: undefined,
		conversation: undefined,
		actions: null,
		composerEmpty: true,
	});
	const [editingId, setEditingId] = useState<string>();
	const flushingRef = useRef(false);

	useEffect(() => () => store.dispose(), [store]);

	const scrollToBottom = useCallback(
		(behavior: ScrollBehavior = "smooth") => {
			if (zoneEl === null) return;
			// Prefer Pi Roam's native to-end button when active so PlainList re-engages `owner = END` auto-follow.
			const toEndBtn = zoneEl.querySelector<HTMLButtonElement>("[data-transcript-to-end][data-shown] button");
			if (toEndBtn !== null) {
				toEndBtn.click();
				return;
			}
			const scroller = zoneEl.querySelector<HTMLElement>("[data-transcript-scroller]");
			if (scroller === null) return;
			const reversed = scroller.hasAttribute("data-reversed");
			scroller.scrollTo({ top: reversed ? 0 : scroller.scrollHeight, behavior });
		},
		[zoneEl],
	);

	const registerComposer = useCallback(
		(where: MentionWhere, actions: ComposerActions<never>, composerEmpty: boolean) => {
			store.bind(where.session, where.conversation);
			setBridge((prev) =>
				prev.session === where.session &&
				prev.conversation === where.conversation &&
				prev.actions === actions &&
				prev.composerEmpty === composerEmpty
					? prev
					: { session: where.session, conversation: where.conversation, actions, composerEmpty },
			);
			return () => {
				setBridge((prev) =>
					prev.actions === actions
						? { session: undefined, conversation: undefined, actions: null, composerEmpty: true }
						: prev,
				);
			};
		},
		[store],
	);

	const flushToComposerAndSubmit = useCallback(
		(options?: { readonly submitIfEmpty?: boolean }): boolean => {
			if (flushingRef.current) return false;
			const queued = store.read();
			if (queued.length === 0) return false;
			const actions = bridge.actions;
			const formatted = formatAnnotationsForSend(queued);
			if (formatted === "") return false;

			flushingRef.current = true;
			setEditingId(undefined);

			try {
				if (actions !== null) {
					const existing = actions.getValue();
					const hasExisting = existing.length > 0;
					if (!hasExisting && options?.submitIfEmpty !== true) {
						flushingRef.current = false;
						return false;
					}
					actions.insert(hasExisting ? `${formatted}\n\n` : formatted, { at: { start: 0, end: 0 } });
					// Submit and clear the tray in the same frame to avoid multi-frame dock resize jitter, then re-pin to bottom.
					window.requestAnimationFrame(() => {
						try {
							actions.submit();
							store.takeAll();
							window.requestAnimationFrame(() => scrollToBottom("instant"));
						} finally {
							flushingRef.current = false;
						}
					});
					return true;
				}
				// Fallback when ComposerBridge isn't mounted (e.g. standalone composer without footer slot):
				const composer = to.current;
				if (composer === null) {
					flushingRef.current = false;
					return false;
				}
				store.takeAll();
				composer.insert(formatted);
				flushingRef.current = false;
				return true;
			} catch {
				flushingRef.current = false;
				return false;
			}
		},
		[store, bridge.actions, to, scrollToBottom],
	);

	// Intercept Enter in the composer prompt when annotations are queued so they prepend cleanly before submit.
	const onKeyDownCapture = useCallback(
		(event: KeyboardEvent<HTMLDivElement>) => {
			if (store.read().length === 0 || flushingRef.current) return;
			const target = event.target as HTMLElement | null;
			const prompt = target?.closest("[data-message]");
			if (prompt === null || prompt === undefined) return;
			const native = event.nativeEvent;
			if (native.isComposing || native.keyCode === 229) return;
			if (prompt.hasAttribute("data-popup-open")) return;
			if (native.key === "Enter" && !native.shiftKey && !native.altKey && !native.metaKey && !native.ctrlKey) {
				if (flushToComposerAndSubmit({ submitIfEmpty: true })) {
					event.preventDefault();
					event.stopPropagation();
				}
			}
		},
		[store, flushToComposerAndSubmit],
	);

	// Intercept clicks on the composer's Send button when annotations are queued so they prepend cleanly before submit.
	const onClickCapture = useCallback(
		(event: MouseEvent<HTMLDivElement>) => {
			if (store.read().length === 0 || flushingRef.current) return;
			const target = event.target as HTMLElement | null;
			const sendBtn = target?.closest("[data-composer-send]");
			if (sendBtn === null || sendBtn === undefined) return;
			if (flushToComposerAndSubmit({ submitIfEmpty: true })) {
				event.preventDefault();
				event.stopPropagation();
			}
		},
		[store, flushToComposerAndSubmit],
	);

	const contextValue = useMemo<AnnotationHostContext>(
		() => ({
			store,
			composer: to,
			zoneEl,
			registerComposer,
			flushToComposerAndSubmit,
			scrollToBottom,
			bridge,
			editingId,
			setEditingId,
		}),
		[store, to, zoneEl, registerComposer, flushToComposerAndSubmit, scrollToBottom, bridge, editingId],
	);

	return (
		<AnnotationContext value={contextValue}>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: drop zone + capture hooks for queued annotation submit */}
			<div
				className={styles.zone}
				data-attach-drop=""
				onClickCapture={onClickCapture}
				onDragLeave={(event) => {
					if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(undefined);
				}}
				onDragOver={(event) => {
					const taken = takes(event, to.current);
					setOver(taken);
					if (taken === undefined) return;
					event.preventDefault();
					event.dataTransfer.dropEffect = "copy";
				}}
				onDrop={(event) => {
					setOver(undefined);
					if (event.defaultPrevented || takes(event, to.current) !== "files") return;
					event.preventDefault();
					to.current?.attach?.([...event.dataTransfer.files]);
				}}
				onDropCapture={(event) => {
					const composer = to.current;
					const mentions = composer === null ? undefined : droppedMentions(event.dataTransfer)?.mentions;
					if (mentions === undefined) return;
					event.preventDefault();
					event.stopPropagation();
					setOver(undefined);
					composer?.insert(chipsOf(mentions));
				}}
				onKeyDownCapture={onKeyDownCapture}
				ref={setZoneEl}
			>
				{children}
				<SelectionOverlay container={zoneEl} />
				<div
					aria-hidden="true"
					className={styles.scrim}
					data-attach-drop-scrim={over ?? ""}
					data-shown={over === undefined ? undefined : ""}
				>
					<div className={styles.outline}>
						{over === "mentions" ? <LinkIcon /> : <UploadFileIcon />}
						<span>{t(over === "mentions" ? "dropMentions" : "dropFiles")}</span>
					</div>
				</div>
			</div>
		</AnnotationContext>
	);
}

/** Floating circular down-arrow button centered above the dock whenever the transcript is scrolled away from the bottom. */
function JumpToBottomButton() {
	const host = useAnnotationHost();
	const { t } = useMessages(messages);
	const [away, setAway] = useState(false);
	const zoneEl = host?.zoneEl ?? null;

	useEffect(() => {
		if (zoneEl === null) {
			setAway(false);
			return;
		}
		let currentScroller: HTMLElement | null = null;
		let frame = 0;

		const update = () => {
			if (currentScroller === null || !currentScroller.isConnected) {
				currentScroller = zoneEl.querySelector<HTMLElement>("[data-transcript-scroller]");
			}
			if (currentScroller === null) {
				setAway(false);
				return;
			}
			const nextAway = distanceFromBottom(currentScroller) > JUMP_THRESHOLD_PX;
			setAway((prev) => (prev === nextAway ? prev : nextAway));
		};

		const schedule = () => {
			if (frame !== 0) return;
			frame = window.requestAnimationFrame(() => {
				frame = 0;
				update();
			});
		};

		const onScroll = (event: Event) => {
			const target = event.target as HTMLElement | null;
			if (target?.hasAttribute("data-transcript-scroller")) {
				currentScroller = target;
				schedule();
			}
		};

		const observer = new MutationObserver(schedule);
		observer.observe(zoneEl, { childList: true, subtree: true });
		zoneEl.addEventListener("scroll", onScroll, true);
		window.addEventListener("resize", schedule);
		update();

		return () => {
			observer.disconnect();
			zoneEl.removeEventListener("scroll", onScroll, true);
			window.removeEventListener("resize", schedule);
			if (frame !== 0) window.cancelAnimationFrame(frame);
		};
	}, [zoneEl]);

	if (host === null || !away) return null;

	return (
		<div className={styles.jumpRow}>
			<button
				aria-label={t("scrollToBottom")}
				className={styles.jumpButton}
				data-saarius-jump-bottom=""
				onClick={() => host.scrollToBottom("smooth")}
				onMouseDown={(event) => event.preventDefault()}
				type="button"
			>
				<ArrowDownwardIcon />
			</button>
		</div>
	);
}

/** Enhanced `TranscriptDock`: renders the floating Jump-to-bottom button and queued annotation chips tray above the composer. */
function AnnotatedTranscriptDock({ children }: TranscriptDockProps) {
	return (
		<TranscriptColumn>
			<div className={styles.dock} data-main-foot="">
				<JumpToBottomButton />
				<AnnotationTray />
				{children}
			</div>
		</TranscriptColumn>
	);
}

/** Zero-DOM bridge registered inside `ComposerParts` (`footer` slot) to bind `where`, `empty`, and Elanor `ComposerActions`. */
function ComposerBridge({ where }: ComposerButtonProps) {
	const host = useAnnotationHost();
	const actions = ElanorComposer.useActions<never>();
	const { empty } = ElanorComposer.useStatus();
	const register = host?.registerComposer;
	useEffect(() => {
		if (register === undefined) return;
		return register(where, actions, empty);
	}, [register, where, actions, empty]);
	return null;
}

function takes(event: DragEvent, composer: ComposerHandle | null): Taken | undefined {
	if (composer === null) return undefined;
	if (carriesMentions(event.dataTransfer)) return "mentions";
	return event.dataTransfer.types.includes("Files") && composer.attach !== undefined ? "files" : undefined;
}

function chipsOf(mentions: readonly MentionPart[]): readonly ComposerSegment[] {
	return mentions.flatMap((mention, at) => {
		const chip: MentionChip = { ...mention, id: crypto.randomUUID(), subject: mention.subject as JsonValue };
		return at === 0 ? [chip] : [" ", chip];
	});
}

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(AttachDrop, AnnotatedAttachDrop, { replaces: true }),
		componentOf(TranscriptDock, AnnotatedTranscriptDock, { replaces: true }),
	]);
	composerPart(self, {
		slot: "footer",
		part: "saarius.annotations.bridge",
		component: ComposerBridge,
	});
	self.contribute(SessionParts, [
		sidePart({
			token: SideChatPane,
			title: messages.message("sideChatTitle"),
			tabName: SideChatTabName,
			icon: ForumIcon,
			component: SideChatPaneView,
			route: sideChatRoute,
			opens: "open",
			tabs: "each",
			keepMounted: true,
		}),
	]);
	self.contribute(Translations, messages.translations);
});
