/**
 * What the composer shows and allows, as a pure function of the facts about the chat (no React, so it is unit tested).
 *
 * Primary button (the round one on the right):
 *   generating  -> stop
 *   text or files, offline or uploading -> send (disabled, with the reason)
 *   text or files -> send
 *   nothing typed -> dictation microphone
 * A draft typed while an answer is generating is kept; when generation ends the primary button becomes send again.
 */

export type ComposerMode =
  | 'offline' | 'recording' | 'uploading' | 'waiting' | 'streaming' | 'error' | 'attached' | 'typing' | 'focused' | 'empty';
export type PrimaryAction = 'mic' | 'send' | 'stop';

export interface ComposerFacts {
  online: boolean;
  /** Dictation is recording. */
  listening: boolean;
  /** Attachments still being read or uploaded. */
  uploading: boolean;
  /** A request is in flight (waiting for the first token or streaming). */
  generating: boolean;
  /** The assistant message already has text, so tokens are arriving. */
  hasPartialAnswer: boolean;
  /** The last assistant message ended in an error and has not been retried. */
  lastFailed: boolean;
  hasText: boolean;
  hasAttachments: boolean;
  focused: boolean;
}

export interface ComposerView {
  mode: ComposerMode;
  primary: PrimaryAction;
  /** The primary button can be pressed. */
  primaryEnabled: boolean;
  /** Pressing Enter or send would submit a message. */
  canSubmit: boolean;
  /** Why sending is not possible right now, shown to the person. */
  blockedReason: string | null;
}

export function composerView(f: ComposerFacts): ComposerView {
  const hasContent = f.hasText || f.hasAttachments;
  let blockedReason: string | null = null;
  if (!f.online) blockedReason = 'You are offline. Reconnect to send; your draft is kept.';
  else if (f.uploading) blockedReason = 'Files are still being added.';

  // Pressing Enter while an answer is generating does not submit a second message; the draft waits.
  const canSubmit = hasContent && !f.generating && blockedReason === null && !f.listening;

  let primary: PrimaryAction;
  if (f.generating) primary = 'stop';
  else if (hasContent) primary = 'send';
  else primary = 'mic';

  const primaryEnabled = primary === 'send' ? canSubmit : true;

  let mode: ComposerMode;
  if (!f.online) mode = 'offline';
  else if (f.listening) mode = 'recording';
  else if (f.uploading) mode = 'uploading';
  else if (f.generating) mode = f.hasPartialAnswer ? 'streaming' : 'waiting';
  else if (f.lastFailed) mode = 'error';
  else if (f.hasAttachments) mode = 'attached';
  else if (f.hasText) mode = 'typing';
  else if (f.focused) mode = 'focused';
  else mode = 'empty';

  return { mode, primary, primaryEnabled, canSubmit, blockedReason };
}

/** True while the conversation has not started: the composer sits in the middle with the greeting. */
export const composerCentered = (messageCount: number) => messageCount === 0;
