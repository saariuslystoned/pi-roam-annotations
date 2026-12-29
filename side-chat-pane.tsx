// Side Chat pane (`SideChatPane`), registered in `SessionParts`: opens beside the main transcript showing a forked
// conversation with full prior context, a banner with the highlighted excerpt, and Pi Roam's native Transcript and
// SessionComposer.

import { Button } from "@earendil-works/elanor-react";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { plugin, type RouteShape, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	AttachDrop,
	type Quote,
	SessionComposer,
	type SessionComposerHandle,
	type SidePartProps,
	type SideTabNameProps,
	Transcript,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./annotations.module.css";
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

/** Full side-chat pane view: highlight context banner + native Transcript + SessionComposer. */
export function SideChatPaneView({ session, route }: SidePartProps<ConversationKey>) {
	const { t } = useMessages(messages);
	const conversation = route.value;
	const feed = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const sideChats = useHeld(SideChats, { session }, LIST_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const composer = useRef<SessionComposerHandle>(null);
	const [copied, setCopied] = useState(false);

	const info = useMemo(() => {
		if (sideChats.kind !== "ready") return undefined;
		return sideChats.held.data.list.find((item) => item.conversation === conversation);
	}, [sideChats, conversation]);

	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);
	const pickModel = useCallback(() => composer.current?.pickModel(), []);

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
		<AttachDrop to={composer}>
			<div className={styles.sidePane} data-saarius-side-chat={conversation}>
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
					onPickModel={writes ? pickModel : undefined}
					onQuote={writes ? quote : undefined}
					revealPlacement="side"
					session={session}
				/>
				{writes ? (
					<TranscriptDock>
						<SessionComposer conversation={conversation} key={conversation} ref={composer} session={session} />
					</TranscriptDock>
				) : null}
			</div>
		</AttachDrop>
	);
}
