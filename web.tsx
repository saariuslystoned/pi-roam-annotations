// Web facet for Annotations & Side Chat:
// - Wraps every conversation (`AttachDrop`) with selection-based inline annotation + side-chat popovers and
//   seamless pre-submit annotation flushing while keeping Pi Roam's native file & mention drag-and-drop intact.
// - Enhances `TranscriptDock` to render the queued annotation chips tray right above the composer.
// - Registers a zero-DOM `ComposerParts` footer bridge so each conversation knows its session/conversation ids and
//   Elanor `ComposerActions`.
// - Registers `SideChatPane` in `SessionParts` for forked, context-preserving side conversations.

import { type ComposerActions, Composer as ElanorComposer } from "@earendil-works/elanor-react";
import { defineFacet, type JsonValue, Translations } from "@earendil-works/pi-roam/v1";
import type { MentionPart, MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import {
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
			const taken = store.takeAll();
			setEditingId(undefined);

			try {
				if (actions !== null) {
					const existing = actions.getValue();
					const hasExisting = existing.length > 0;
					if (!hasExisting && options?.submitIfEmpty !== true) {
						store.restore(taken);
						flushingRef.current = false;
						return false;
					}
					actions.insert(hasExisting ? `${formatted}\n\n` : formatted, { at: { start: 0, end: 0 } });
					window.requestAnimationFrame(() => {
						try {
							actions.submit();
						} finally {
							flushingRef.current = false;
						}
					});
					return true;
				}
				// Fallback when ComposerBridge isn't mounted (e.g. standalone composer without footer slot):
				const composer = to.current;
				if (composer === null) {
					store.restore(taken);
					flushingRef.current = false;
					return false;
				}
				composer.insert(formatted);
				flushingRef.current = false;
				return true;
			} catch {
				store.restore(taken);
				flushingRef.current = false;
				return false;
			}
		},
		[store, bridge.actions, to],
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
			registerComposer,
			flushToComposerAndSubmit,
			bridge,
			editingId,
			setEditingId,
		}),
		[store, to, registerComposer, flushToComposerAndSubmit, bridge, editingId],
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

/** Enhanced `TranscriptDock`: renders the queued annotation chips tray right above the composer. */
function AnnotatedTranscriptDock({ children }: TranscriptDockProps) {
	return (
		<TranscriptColumn>
			<div className={styles.dock} data-main-foot="">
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
