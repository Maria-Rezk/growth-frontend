import { ATTACHMENT_TEXT_MAX } from '@/types/domain';
import { attachmentLinkError } from '@/utils/attachmentLink';

/** A web address (or, once the API takes them, a file path) that will save. Returns the message to show, or null. */
export function linkError(value: string): string | null {
  return attachmentLinkError(value);
}

/** A note with something in it, within the API's length limit. Returns the message to show, or null. */
export function noteError(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Write the note.';
  if (trimmed.length > ATTACHMENT_TEXT_MAX) return `A note can be up to ${ATTACHMENT_TEXT_MAX} characters.`;
  return null;
}
