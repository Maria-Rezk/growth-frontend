import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field, Input, Textarea } from '@/components/ui/Fields';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { PlusIcon } from '@/components/ui/icons';
import { ATTACHMENT_LABEL_MAX, ATTACHMENT_LINK_PATHS_ACCEPTED, ATTACHMENT_TEXT_MAX, type AttachmentInput } from '@/types/domain';
import { parseAttachmentLink } from '@/utils/attachmentLink';
import { noteError } from '@/utils/linkOrNote';

type Mode = 'link' | 'text';

const linkHint = (allowPaths: boolean) => allowPaths
  ? 'A Drive folder, a shared doc, or a path on the network drive. https:// is added to a web address if left out.'
  : 'A Drive folder, a reference post, a shared doc. https:// is added if left out.';

/**
 * The field beside the upload button: paste a link (a Drive folder, a
 * reference post) or write a note (a brief from WhatsApp). Both live in the
 * same list as files.
 *
 * Validation mirrors the API's limits so the common mistakes are caught before
 * a round trip; the API stays the authority and its message is shown by the
 * caller through `error`.
 */
export function LinkOrNoteForm({
  onAdd,
  busy = false,
  disabled = false,
  error,
  labelExample = 'Brief',
  allowPaths = ATTACHMENT_LINK_PATHS_ACCEPTED,
}: {
  /** Resolve `true` once added so the form clears; `false` keeps what was typed. */
  onAdd: (input: Extract<AttachmentInput, { url: string } | { text: string }>) => boolean | Promise<boolean>;
  busy?: boolean;
  disabled?: boolean;
  error?: string | null;
  labelExample?: string;
  /** Whether a drive or network path may be saved. Defaults to what this build's API accepts. */
  allowPaths?: boolean;
}) {
  const id = useId();
  const [mode, setMode] = useState<Mode>('link');
  const [value, setValue] = useState('');
  const [label, setLabel] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  const submit = async (event?: { preventDefault: () => void }) => {
    // Enter in a field must not submit the create form this sits inside.
    event?.preventDefault();
    const link = mode === 'link' ? parseAttachmentLink(value, { allowPaths }) : null;
    const message = link ? (link.ok ? null : link.error) : noteError(value);
    setInvalid(message);
    if (message) return;
    const cleanLabel = label.trim() || undefined;
    // A link is sent as parsed: `example.com` as https://example.com, a path exactly as typed.
    const added = await onAdd(link?.ok ? { url: link.value, label: cleanLabel } : { text: value.trim(), label: cleanLabel });
    if (added) {
      setValue('');
      setLabel('');
    }
  };

  // Not a nested <form>: this sits inside create forms, where that is invalid HTML.
  return (
    <div className="link-note" role="group" aria-label="Add a link or a note">
      <SegmentedControl<Mode>
        label="Attachment type"
        value={mode}
        onChange={(next) => { setMode(next); setValue(''); setInvalid(null); }}
        options={[{ label: 'Link', value: 'link' }, { label: 'Note', value: 'text' }]}
      />
      <Field
        label={mode === 'link' ? 'Link' : 'Note'}
        htmlFor={`${id}-value`}
        error={invalid ?? undefined}
        hint={mode === 'link' ? linkHint(allowPaths) : 'Paste a brief or message. Plain text.'}
      >
        {mode === 'link' ? (
          <Input
            id={`${id}-value`}
            // Not type="url": the browser would refuse example.com and file paths when the create form around this submits.
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid ? true : undefined}
            placeholder={allowPaths ? 'example.com/file or Z:\\Folder\\File' : 'example.com/file or https://…'}
            value={value}
            // No maxLength: the browser would cut a long paste to 2,048 characters and a
            // different, shorter path would be saved. Over the limit is refused with a message.
            disabled={disabled || busy}
            onChange={(event) => { setValue(event.target.value); if (invalid) setInvalid(null); }}
            onKeyDown={(event) => { if (event.key === 'Enter') void submit(event); }}
          />
        ) : (
          <Textarea
            id={`${id}-value`}
            rows={3}
            aria-invalid={invalid ? true : undefined}
            placeholder="e.g. Client wants the logo bigger"
            value={value}
            maxLength={ATTACHMENT_TEXT_MAX}
            disabled={disabled || busy}
            onChange={(event) => { setValue(event.target.value); if (invalid) setInvalid(null); }}
          />
        )}
      </Field>
      <Field label="Label" optional htmlFor={`${id}-label`}>
        <Input
          id={`${id}-label`}
          placeholder={`e.g. ${labelExample}`}
          value={label}
          maxLength={ATTACHMENT_LABEL_MAX}
          disabled={disabled || busy}
          onChange={(event) => setLabel(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') void submit(event); }}
        />
      </Field>
      {mode === 'text' ? <p className="muted">{value.length} / {ATTACHMENT_TEXT_MAX}</p> : null}
      {error ? <p className="error-box" role="alert">{error}</p> : null}
      <div className="button-row">
        <Button type="button" size="sm" variant="secondary" onClick={() => void submit()} loading={busy} disabled={disabled || !value.trim()}>
          <PlusIcon size={14} /> {mode === 'link' ? 'Add link' : 'Add note'}
        </Button>
      </div>
    </div>
  );
}
