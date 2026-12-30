// Queued inline annotations chip tray rendered above the composer inside `AnnotatedTranscriptDock`.

import { Button } from "@earendil-works/elanor-react";
import { CloseIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import styles from "./annotations.module.css";
import { useAnnotationHost } from "./annotations-context.tsx";
import { isLiveRange, type LiveAnnotation } from "./annotations-store.ts";
import { NOTE_MAX } from "./contract.ts";
import { excerptOf } from "./format.ts";
import { messages } from "./messages.ts";

/** Renders queued annotation chips above the composer, with inline note editing, highlight jump, clear, and send. */
export function AnnotationTray() {
	const host = useAnnotationHost();
	const { t } = useMessages(messages);
	const items = useSyncExternalStore(host?.store.subscribe ?? emptySubscribe, host?.store.read ?? emptyList);
	const [editDraft, setEditDraft] = useState("");
	const editInputRef = useRef<HTMLTextAreaElement>(null);

	const editingId = host?.editingId;
	const editingItem = editingId === undefined ? undefined : items.find((item) => item.id === editingId);

	useEffect(() => {
		setEditDraft(editingItem?.note ?? "");
		if (editingItem !== undefined) {
			editInputRef.current?.focus();
		}
	}, [editingItem]);

	if (host === null || items.length === 0) return null;

	const onChipClick = (item: LiveAnnotation) => {
		// Jump back to the highlighted text in the transcript if still connected, and open inline note editing.
		if (item.range !== undefined && isLiveRange(item.range)) {
			const target =
				item.range.startContainer.nodeType === Node.ELEMENT_NODE
					? (item.range.startContainer as Element)
					: item.range.startContainer.parentElement;
			target?.scrollIntoView({ behavior: "smooth", block: "center" });
		}
		host.setEditingId(editingId === item.id ? undefined : item.id);
	};

	const commitEdit = () => {
		if (editingItem === undefined) return;
		host.store.update(editingItem.id, editDraft);
		host.setEditingId(undefined);
	};

	const onEditKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
		if (event.key === "Escape") {
			event.preventDefault();
			host.setEditingId(undefined);
			return;
		}
		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			commitEdit();
		}
	};

	const showSend = host.bridge.composerEmpty;

	return (
		<div className={styles.tray} data-saarius-tray="">
			<div className={styles.trayRow}>
				<div className={styles.trayTop}>
					{items.map((item, index) => {
						const hasReply = item.note.trim() !== "";
						return (
							<div className={styles.chip} data-saarius-chip={index + 1} key={item.id}>
								<button className={styles.chipBody} onClick={() => onChipClick(item)} type="button">
									<span className={styles.chipTitleRow}>
										<span className={styles.chipNumber}>{index + 1}</span>
										<span className={styles.chipPrimary}>
											{hasReply ? excerptOf(item.note, 48) : `“${excerptOf(item.quote, 48)}”`}
										</span>
										{hasReply ? <span className={styles.chipReplyTag}>{t("withReply")}</span> : null}
									</span>
									{hasReply ? <span className={styles.chipQuote}>“{excerptOf(item.quote, 64)}”</span> : null}
								</button>
								<button
									aria-label={t("removeAnnotation")}
									className={styles.chipRemove}
									data-saarius-chip-remove={index + 1}
									onClick={() => {
										if (editingId === item.id) host.setEditingId(undefined);
										host.store.remove(item.id);
									}}
									type="button"
								>
									<CloseIcon />
								</button>
							</div>
						);
					})}
				</div>

				<div className={styles.trayControls}>
					<button
						className={styles.trayClear}
						onClick={() => {
							host.setEditingId(undefined);
							host.store.takeAll();
						}}
						type="button"
					>
						{t("clearAll")}
					</button>
					{showSend ? (
						<Button
							data-saarius-tray-send=""
							density="compact"
							onClick={() => {
								host.flushToComposerAndSubmit({ submitIfEmpty: true });
							}}
							type="button"
						>
							{t("sendAnnotations")}
						</Button>
					) : null}
				</div>
			</div>

			{editingItem === undefined ? null : (
				<div className={styles.editRow} data-saarius-chip-editor="">
					<textarea
						aria-label={t("editAnnotation")}
						className={styles.editInput}
						maxLength={NOTE_MAX}
						onChange={(event) => setEditDraft(event.target.value)}
						onKeyDown={onEditKeyDown}
						placeholder={t("annotationPlaceholder")}
						ref={editInputRef}
						rows={2}
						value={editDraft}
					/>
					<div className={styles.trayActions}>
						<Button
							density="compact"
							hierarchy="tertiary"
							onClick={() => host.setEditingId(undefined)}
							type="button"
						>
							{t("cancel")}
						</Button>
						<Button density="compact" onClick={commitEdit} type="button">
							{t("saveAnnotation")}
						</Button>
					</div>
				</div>
			)}
		</div>
	);
}

function emptySubscribe(): () => void {
	return () => {};
}

const EMPTY: readonly LiveAnnotation[] = [];
function emptyList(): readonly LiveAnnotation[] {
	return EMPTY;
}
