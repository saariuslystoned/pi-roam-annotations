// Side Chat pane (`SideChatPane`), registered in `SessionParts`: opens beside the main transcript showing a forked
// conversation with full prior context, a banner with the highlighted excerpt, and Pi Roam's native Transcript and
// Composer wired directly to `AgentConversation` (inheriting the parent conversation's model cleanly from Durable).

import { Button } from "@earendil-works/elanor-react";
import { type Context, checkValue, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Mentions, type MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, type SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { plugin, type RouteShape, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import {
	AttachDrop,
	Composer,
	type ComposerHandle,
	type ComposerProps,
	type Quote,
	type SendHow,
	type SidePartProps,
	type SideTabNameProps,
	Transcript,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./annotations.module.css";
import { InSideChatContext } from "./annotations-context.tsx";
import { SideChats } from "./contract.ts";
import { excerptOf } from "./format.ts";
import { messages } from "./messages.ts";

const webPlugin = plugin("saarius.annotations");

/** Side-pane token for an annotation side chat (`useSessionSide().open(SideChatPane, conversation)`). */
export const SideChatPane = webPlugin.sidePart<ConversationKey>("side-chat");

/** Route shape for `~side/side-chat/<conversationKey>`. */
export const sideChatRoute: RouteShape<ConversationKey> = {
	parse: (segments) => {
		const [key, ...inner] = segments;
		if (key === undefined || checkValue(ConversationKey, key) !== undefined) return undefined;
		return { value: key as ConversationKey, inner };
	},
	format: (conversation) => [conversation],
};

const NO_READ = [] as const;
const VIEW_READ = ["view"] as const;
const LIST_READ = ["list"] as const;

/** Pending quote text to pre-fill into a newly opened empty side chat (keyed by `${session}:${conversation}`). */
const pendingInitialQuotes = new Map<string, string>();

/** Queues an initial quote to pre-fill in the side chat's composer when opened without an immediate question. */
export function queueSideChatInitialQuote(session: string, conversation: ConversationKey, quote: string): void {
	pendingInitialQuotes.set(`${session}:${conversation}`, quote);
}

/** Dynamic tab title derived from the highlighted excerpt for this side chat. */
export function SideChatTabName({ session, value, onName }: SideTabNameProps<ConversationKey>) {
	const sideChats = useHeld(SideChats, { session }, LIST_READ);
	const title = useMemo(() => {
		if (sideChats.kind !== "ready") return undefined;
		const match = sideChats.held.data.list.find((item) => item.conversation === value);
		if (match === undefined) return undefined;
		return excerptOf(match.quote, 28);
	}, [sideChats, value]);
	useEffect(() => onName(title), [title, onName]);
	return null;
}

type DurableViewSlice = {
	readonly docs?: {
		readonly "pi.agent"?: {
			readonly model?: { readonly provider?: string; readonly modelId?: string };
			readonly thinkingLevel?: string;
		};
		readonly "pi.live"?: {
			readonly run?: unknown;
		};
	};
};

/** Full side-chat pane view: highlight context banner + native Transcript + Composer wired to the forked conversation. */
export function SideChatPaneView({ session, route }: SidePartProps<ConversationKey>) {
	const { t } = useMessages(messages);
	const conversation = route.value;
	const feed = useHeld(AgentConversation, { session, conversation }, VIEW_READ);
	const sideChats = useHeld(SideChats, { session }, LIST_READ);
	const offered = useSessionModels(session, "own");
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	const stopFn = feed.kind === "ready" ? feed.held.can.stop?.abort : undefined;
	const writes = sender !== undefined;
	const composer = useRef<ComposerHandle>(null);
	const [copied, setCopied] = useState(false);

	const mentions = useHeld(Mentions, writes ? { session, conversation } : undefined, NO_READ);
	const checker = mentions.kind === "ready" ? mentions.held.can.send?.check : undefined;
	const check = useMemo<ComposerProps["check"]>(
		() => checker && ((asked, ctx) => checker({ mentions: [...asked] }, ctx)),
		[checker],
	);

	const info = useMemo(() => {
		if (sideChats.kind !== "ready") return undefined;
		return sideChats.held.data.list.find((item) => item.conversation === conversation);
	}, [sideChats, conversation]);

	const viewSlice = feed.kind === "ready" ? (feed.held.data.view as DurableViewSlice | null) : null;
	const busy = viewSlice?.docs?.["pi.live"]?.run !== undefined;

	// Resolve a human-readable label for the inherited model from Durable's `pi.agent` doc + session model catalog.
	const modelLabel = useMemo(() => {
		const agent = viewSlice?.docs?.["pi.agent"];
		const modelId = agent?.model?.modelId;
		if (modelId === undefined) return undefined;
		const providerId = agent?.model?.provider;
		let display = modelId;
		if (offered.kind === "ready") {
			for (const group of offered.rows) {
				if (providerId !== undefined && group.provider !== providerId) continue;
				const match = group.models.find((m) => m.model === modelId);
				if (match !== undefined) {
					display = match.name;
					break;
				}
			}
		}
		const thinking = agent?.thinkingLevel;
		return thinking !== undefined && thinking !== "off" ? `${display} · ${thinking}` : display;
	}, [viewSlice, offered]);

	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);

	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation }), [session, conversation]);
	const draft = `saarius.annotations.side:${session}:${conversation}`;

	const paneRef = useRef<HTMLDivElement>(null);

	const scrollPaneToBottom = useCallback(() => {
		const root = paneRef.current;
		if (root === null) return;
		const toEndBtn = root.querySelector<HTMLButtonElement>("[data-transcript-to-end][data-shown] button");
		if (toEndBtn !== null) {
			toEndBtn.click();
			return;
		}
		const scroller = root.querySelector<HTMLElement>("[data-transcript-scroller]");
		if (scroller === null) return;
		const reversed = scroller.hasAttribute("data-reversed");
		scroller.scrollTo({ top: reversed ? 0 : scroller.scrollHeight, behavior: "instant" });
	}, []);

	const send = useCallback(
		async (parts: readonly SendPart[], { whenBusy, to }: SendHow, ctx: Context) => {
			if (sender === undefined) throw new Error(t("sideChatUnavailable"));
			const res = await sender.submit({ parts: [...parts], whenBusy, to, requestId: uuidv7() }, ctx);
			window.requestAnimationFrame(() => {
				scrollPaneToBottom();
				window.requestAnimationFrame(scrollPaneToBottom);
			});
			return res;
		},
		[sender, t, scrollPaneToBottom],
	);

	const footer = useMemo(
		() => (modelLabel === undefined ? undefined : <span className={styles.sideModelLabel}>{modelLabel}</span>),
		[modelLabel],
	);

	// If opened with "Open side chat" (no immediate question), pre-quote the excerpt into the side composer once ready.
	useEffect(() => {
		if (!writes) return;
		const key = `${session}:${conversation}`;
		const pending = pendingInitialQuotes.get(key);
		if (pending === undefined) return;
		const timer = window.setTimeout(() => {
			if (composer.current === null) return;
			pendingInitialQuotes.delete(key);
			composer.current.quote({ kind: "text", markdown: pending });
		}, 60);
		return () => window.clearTimeout(timer);
	}, [writes, session, conversation]);

	const copyQuote = useCallback(() => {
		if (info === undefined) return;
		void navigator.clipboard?.writeText(info.quote).then(() => {
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1500);
		});
	}, [info]);

	return (
		<InSideChatContext value={true}>
			<AttachDrop to={composer}>
				<div className={styles.sidePane} data-saarius-side-chat={conversation} ref={paneRef}>
					{info === undefined ? null : (
						<div className={styles.sideBanner} data-saarius-side-chat-banner="">
							<div className={styles.sideBannerBody}>
								<span className={styles.sideBannerLabel}>{t("sideChatContext")}</span>
								<span className={styles.sideBannerQuote}>{excerptOf(info.quote, 220)}</span>
							</div>
							<Button density="compact" hierarchy="tertiary" onClick={copyQuote} type="button">
								{t(copied ? "copied" : "quoteToMain")}
							</Button>
						</div>
					)}
					<Transcript
						conversation={conversation}
						onQuote={writes ? quote : undefined}
						revealPlacement="side"
						session={session}
					/>
					{writes ? (
						<TranscriptDock>
							<Composer
								check={check}
								draft={draft}
								footer={footer}
								key={conversation}
								placeholder={t("sideChatPlaceholder")}
								ref={composer}
								send={send}
								stop={busy ? stopFn : undefined}
								where={where}
							/>
						</TranscriptDock>
					) : null}
				</div>
			</AttachDrop>
		</InSideChatContext>
	);
}
