// Shared React context inside each conversation view (`AnnotatedAttachDrop`) connecting the transcript selection
// listener, the composer bridge (`where` + Elanor `ComposerActions`), the annotation tray in `TranscriptDock`, and
// side-chat nesting protection.

import type { ComposerActions } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import type { ComposerHandle } from "@earendil-works/pi-roam/v1/web/transcript";
import { createContext, type RefObject, useContext } from "react";
import type { AnnotationsStore } from "./annotations-store.ts";

/** Where this conversation writes and how to interact with its composer. */
export type ConversationBridge = {
	readonly session: SessionId | undefined;
	readonly conversation: ConversationKey | undefined;
	readonly actions: ComposerActions<never> | null;
	readonly composerEmpty: boolean;
};

/** Context shared between `AnnotatedAttachDrop`, `AnnotatedTranscriptDock`, and `ComposerBridge`. */
export type AnnotationHostContext = {
	readonly store: AnnotationsStore;
	readonly composer: RefObject<ComposerHandle | null>;
	readonly zoneEl: HTMLDivElement | null;
	readonly registerComposer: (where: MentionWhere, actions: ComposerActions<never>, empty: boolean) => () => void;
	readonly flushToComposerAndSubmit: (options?: { readonly submitIfEmpty?: boolean }) => boolean;
	readonly scrollToBottom: (behavior?: ScrollBehavior) => void;
	readonly bridge: ConversationBridge;
	readonly editingId: string | undefined;
	readonly setEditingId: (id: string | undefined) => void;
};

export const AnnotationContext = createContext<AnnotationHostContext | null>(null);

export function useAnnotationHost(): AnnotationHostContext | null {
	return useContext(AnnotationContext);
}

/** True when rendered inside a Side Chat pane, preventing recursive "Ask in side chat" inside a side chat. */
export const InSideChatContext = createContext(false);

export function useInSideChat(): boolean {
	return useContext(InSideChatContext);
}
