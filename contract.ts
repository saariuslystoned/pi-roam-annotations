// The Annotations & Side Chat plugin's shared contract: side-chat metadata and the session-scoped worker remote object
// that forks context-preserving side conversations on demand.

import {
	arr,
	type EpochMs,
	int,
	method,
	obj,
	opt,
	Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { annotationsPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Maximum length of a highlighted excerpt stored with a side chat or annotation. */
export const QUOTE_MAX = 4_000;

/** Maximum length of a side-chat initial question or annotation note. */
export const NOTE_MAX = 20_000;

/** One side-chat conversation forked from a highlight in a session. */
export const SideChatInfo = obj({
	conversation: ConversationKey,
	parent: ConversationKey,
	quote: str({ min: 1, max: QUOTE_MAX }),
	createdAt: int<EpochMs>({ min: 0 }),
});

/** One side-chat conversation forked from a highlight in a session (see `SideChatInfo`). */
export type SideChatInfo = Static<typeof SideChatInfo>;

/** Arguments to start a new forked side chat from a highlighted excerpt. */
export const ForkSideChat = obj({
	parent: ConversationKey,
	quote: str({ min: 1, max: QUOTE_MAX }),
	question: opt(str({ max: NOTE_MAX })),
});

/** Arguments to start a new forked side chat (see `ForkSideChat`). */
export type ForkSideChat = Static<typeof ForkSideChat>;

/**
 * Session-scoped side chats served on the session's worker (`admitBySessionAccess` on the session's agent thing):
 * `list` gives the recorded side chats of this session (live across reloads), and `fork` (Send) forks a new
 * conversation from `parent` carrying its full prior context and optionally submits the first question right away.
 */
export const SideChats = annotationsPlugin.remote("side-chats", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { list: arr(SideChatInfo) },
	methods: {
		fork: method(ForkSideChat, SideChatInfo),
	},
	ticks: {
		read: { gives: ["list"] },
		send: { gives: ["fork"] },
	},
});
