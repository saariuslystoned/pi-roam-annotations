// Shared React context inside each conversation view (`AnnotatedAttachDrop`) connecting the transcript selection
// listener, the composer bridge (`where` + Elanor `ComposerActions`), and the annotation tray in `TranscriptDock`.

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
	readonly registerComposer: (where: MentionWhere, actions: ComposerActions<never>, empty: boolean) => () => void;
	readonly flushToComposerAndSubmit: (options?: { readonly submitIfEmpty?: boolean }) => boolean;
	readonly bridge: ConversationBridge;
	readonly editingId: string | undefined;
	readonly setEditingId: (id: string | undefined) => void;
};

export const AnnotationContext = createContext<AnnotationHostContext | null>(null);

export function useAnnotationHost(): AnnotationHostContext | null {
	return useContext(AnnotationContext);
}
