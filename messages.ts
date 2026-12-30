// The texts people read in the Annotations & Side Chat plugin, by language.

import { annotationsPlugin } from "./plugin.ts";

export const messages = annotationsPlugin.messages({
	en: {
		addToChat: "Add to chat",
		askInSideChat: "Ask in side chat",
		annotationPlaceholder: "Add a note or reply (optional)…",
		sideChatPlaceholder: "Ask a question about this excerpt…",
		addAnnotation: "Add",
		saveAnnotation: "Save",
		openSideChat: "Open side chat",
		sendSideChat: "Ask",
		withReply: "With reply",
		sendAnnotations: "Send",
		clearAll: "Clear",
		cancel: "Cancel",
		removeAnnotation: "Remove annotation",
		editAnnotation: "Edit annotation",
		annotationHint: "Enter to add · Shift+Enter for newline",
		sideChatHint: "Enter to ask · leave blank to open empty",
		sideChatTitle: "Side chat",
		sideChatContext: "From highlight",
		quoteToMain: "Copy excerpt",
		copied: "Copied",
		startingSideChat: "Starting side chat…",
		sideChatUnavailable: "Side chat requires Send permission in this session.",
		scrollToBottom: "Scroll to bottom",
		dropFiles: "Drop files to attach",
		dropMentions: "Drop to mention",
		tickRead: "Read side chats",
		tickSend: "Start side chats",
	},
});
