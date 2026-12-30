// Worker facet for Annotations & Side Chat: registers a background anchor task for forked side-chat conversations and
// serves `SideChats` on each session's worker (admitted by the session's agent thing via `admitBySessionAccess`).

import { type Context, defineFacet, epochNow, invalid, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	admitBySessionAccess,
	type ConversationId,
	chord,
	defineDoc,
	defineExtension,
	defineTask,
	type EntryId,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type ForkSideChat, type SideChatInfo, SideChats } from "./contract.ts";
import { formatSideChatPrompt } from "./format.ts";
import { annotationsPlugin } from "./plugin.ts";

/**
 * Background anchor task that owns a side-chat conversation so it outlives the turn that forked it, stays off the
 * top-level read-mark timeline (`owner !== undefined`), and never clutters the Subagents registry.
 */
export const SideChatAnchor = defineTask<null, { phase: "done" }, null>({
	name: annotationsPlugin.id("side-chat-anchor"),
	version: 1,
	initial: () => ({ phase: "done" }),
	phases: {
		done: (_anchor, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context),
	},
	abort: (_anchor, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** Stored list of side chats created in this session, kept on Durable's root conversation. */
export const SideChatsDoc = defineDoc<{ items: SideChatInfo[] }>({
	kind: annotationsPlugin.id("side-chats-doc"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ items: [] }),
	checkpointWhen: () => true,
});

/** Maximum side-chat metadata rows kept in `SideChatsDoc`. */
const SIDE_CHATS_MAX = 200;

/** Durable's root conversation id (`"1"`), where session-wide side-chat metadata lives. */
const ROOT_ID = conversationId(ROOT_MAIN);

export default defineFacet((host, self) => {
	self.contribute(HarnessPlugins, [
		defineExtension({ name: annotationsPlugin.id("side-chat"), tasks: [SideChatAnchor] }),
	]);

	host.serve(
		SideChats,
		(_params, _principal, _admitted, objSelf) => {
			const harness = objSelf.registry(SessionHarness);
			const settings = objSelf.registry(SessionSettings);
			objSelf.retryOn(harness);

			const doc = objSelf.follow(harness, async (open: OpenHarness, observer, ctx) => {
				if ((await open.durable.conversation(ROOT_ID, ctx)) === undefined) {
					return { value: { items: [] as SideChatInfo[] }, detach: () => {} };
				}
				const observed = await open.durable.observeDoc(SideChatsDoc, ROOT_ID, observer, ctx);
				if (observed !== undefined) return observed;
				await open.durable.commit(async (tx) => {
					await tx.doc(SideChatsDoc, ROOT_ID);
				}, ctx);
				return (
					(await open.durable.observeDoc(SideChatsDoc, ROOT_ID, observer, ctx)) ?? {
						value: { items: [] as SideChatInfo[] },
						detach: () => {},
					}
				);
			});

			const list = objSelf.derive([doc], ([value]) => (value?.items ?? []) as SideChatInfo[]);

			const openHarness = async (ctx: Context): Promise<OpenHarness> => {
				const value = await until(harness, (found) => found !== undefined, ctx);
				if (value === undefined) throw invalid("args", "annotations: session harness is unavailable");
				await value.ready(ctx);
				return value;
			};

			return {
				list: () => list,
				fork: async (args: ForkSideChat, ctx): Promise<SideChatInfo> => {
					const quote = args.quote.trim();
					if (quote === "") throw invalid("args", "annotations: quote must not be empty");
					const open = await openHarness(ctx);
					const parentId = conversationId(args.parent);
					const createdAt = epochNow();

					const created = await open.durable.commit(async (tx) => {
						// Durable requires all table/doc reads before the first write in a transaction.
						const parentRecord = await tx.conversation(parentId);
						if (parentRecord === undefined) {
							throw invalid("args", `annotations: conversation ${args.parent} does not exist`);
						}
						const at = await latestEntryId(tx, parentId);
						const rootExists = (await tx.conversation(ROOT_ID)) !== undefined;
						const current = rootExists ? await tx.doc(SideChatsDoc, ROOT_ID) : undefined;

						const anchor = await tx.createTask(SideChatAnchor, null, {
							ownership: { kind: "conversation" },
							conversationId: parentId,
							background: true,
						});
						const ownership = { ownership: { kind: "task", taskId: anchor } } as const;
						const child =
							at === undefined
								? await tx.createConversation(ownership)
								: await tx.forkConversation(parentId, at, ownership);
						const info: SideChatInfo = {
							conversation: conversationKey(child.id),
							parent: args.parent,
							quote,
							createdAt,
						};
						if (current !== undefined) {
							current.items = [
								info,
								...current.items.filter((row) => row.conversation !== info.conversation),
							].slice(0, SIDE_CHATS_MAX);
						}
						return info;
					}, ctx);

					// Copy the parent conversation's model (or session default) onto the side chat so its composer shows
					// the same model immediately instead of "No model is chosen".
					const known = settings.value;
					const inheritedModel =
						known?.known === true ? (known.conversations.get(args.parent)?.model ?? known.model) : null;
					const configure = open.objects === undefined ? undefined : withTicks(open.objects.agent, "configure");
					if (inheritedModel !== null && configure !== undefined) {
						await chord(
							(c) => configure.setModel({ conversation: created.conversation, model: inheritedModel }, c),
							ctx,
						);
					}

					const question = args.question?.trim() ?? "";
					if (question !== "") {
						const caller = ctx.principal;
						const author = (caller?.kind === "person" ? inputAuthor(caller) : undefined) ?? {
							kind: "plugin" as const,
							plugin: annotationsPlugin.name,
							name: "Side chat",
						};
						await open.submit(
							created.conversation,
							{
								text: formatSideChatPrompt(quote, question),
								requestId: uuidv7(),
								author,
								whenBusy: "followUp",
							},
							ctx,
						);
					}

					return created;
				},
			};
		},
		{ admit: admitBySessionAccess(SideChats) },
	);
});

/** Finds the latest entry id in `conversationId` to fork from, or `undefined` if empty. */
async function latestEntryId(tx: Tx, id: ConversationId): Promise<EntryId | undefined> {
	const page = await tx.scanEntries({ conversationId: id }, 1);
	return page.items[0]?.id;
}
