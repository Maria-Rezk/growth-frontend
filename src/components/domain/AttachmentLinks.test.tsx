// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmProvider } from '@/components/ui/ConfirmProvider';
import type { Attachment } from '@/types/domain';
import { AttachmentList } from './AttachmentList';
import { LinkOrNoteForm } from './LinkOrNoteForm';

afterEach(cleanup);

function linkRow(id: string, url: string, label: string | null = null): Attachment {
  return {
    id, kind: 'LINK', entityType: 'TASK', entityId: 't1', label, url, text: null,
    uploadedById: 'u1', uploadedBy: { id: 'u1', fullName: 'Maria Haddad' }, createdAt: '2026-11-20T10:00:00Z', file: null,
  };
}

function renderList(data: Attachment[]) {
  render(
    <ConfirmProvider>
      <AttachmentList companyId="c1" loading={false} error={null} data={data} onRetry={() => {}} />
    </ConfirmProvider>,
  );
}

describe('LinkOrNoteForm — the Link field', () => {
  function setup(allowPaths = false) {
    const onAdd = vi.fn().mockResolvedValue(true);
    render(<LinkOrNoteForm onAdd={onAdd} allowPaths={allowPaths} />);
    const field = screen.getByLabelText('Link', { exact: true });
    return { onAdd, field, user: userEvent.setup() };
  }

  it('is a text field, so the surrounding create form never blocks it as an invalid URL', () => {
    const { field } = setup();
    expect(field).toHaveAttribute('type', 'text');
  });

  it('sends a full address as typed', async () => {
    const { onAdd, field, user } = setup();
    await user.type(field, 'https://example.com/file');
    await user.click(screen.getByRole('button', { name: 'Add link' }));
    expect(onAdd).toHaveBeenCalledWith({ url: 'https://example.com/file', label: undefined });
  });

  it('sends an address without a scheme as https://, with the label unchanged', async () => {
    const { onAdd, field, user } = setup();
    await user.type(field, 'www.example.com/file');
    await user.type(screen.getByLabelText(/^Label/), 'Brief');
    await user.click(screen.getByRole('button', { name: 'Add link' }));
    expect(onAdd).toHaveBeenCalledWith({ url: 'https://www.example.com/file', label: 'Brief' });
    await waitFor(() => expect(field).toHaveValue(''));
  });

  it('says a file path cannot be saved yet and sends nothing', async () => {
    const { onAdd, field, user } = setup();
    await user.type(field, 'Z:\\01 - New Server\\Kirby\\Moe\\Dec R');
    await user.click(screen.getByRole('button', { name: 'Add link' }));
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByText(/File paths cannot be saved yet/)).toBeInTheDocument();
    // What was typed stays, to copy into a note.
    expect(field).toHaveValue('Z:\\01 - New Server\\Kirby\\Moe\\Dec R');
  });

  it('refuses javascript: and data: links', async () => {
    const { onAdd, field, user } = setup();
    await user.type(field, 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: 'Add link' }));
    expect(screen.getByText('Only web addresses (http or https) and file paths can be added.')).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, 'data:text/html,hi');
    await user.click(screen.getByRole('button', { name: 'Add link' }));
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('refuses a bare word', async () => {
    const { onAdd, field, user } = setup();
    await user.type(field, 'moodboard');
    await user.click(screen.getByRole('button', { name: 'Add link' }));
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByText(/not a web address or a file path/)).toBeInTheDocument();
  });
});

describe('LinkOrNoteForm — paths, once the API accepts them (5b962b8)', () => {
  function setup() {
    const onAdd = vi.fn().mockResolvedValue(true);
    render(<LinkOrNoteForm onAdd={onAdd} allowPaths />);
    const field = screen.getByLabelText('Link', { exact: true });
    return { onAdd, field, user: userEvent.setup() };
  }
  const add = () => screen.getByRole('button', { name: 'Add link' });

  it('says paths are welcome, in the hint and the placeholder', () => {
    const { field } = setup();
    expect(field).toHaveAttribute('placeholder', 'example.com/file or Z:\\Folder\\File');
    expect(screen.getByText(/a path on the network drive/)).toBeInTheDocument();
  });

  it.each([
    ['a drive path', 'Z:\\01 - New Server\\Kirby\\Moe\\Dec R'],
    ['a drive path with forward slashes', 'z:/projects/brief.pdf'],
    ['a network path', '\\\\server\\shared\\folder\\file.pdf'],
    ['an Arabic path', 'Z:\\عملاء\\تصميم\\شعار.png'],
    ['an accented network path', '\\\\serveur\\partagé\\été 2026\\café.pdf'],
  ])('sends %s exactly as typed, never with a scheme', async (_name, path) => {
    const { onAdd, field, user } = setup();
    // paste, not type: user-event reads `\` and `{` as key syntax.
    await user.click(field);
    await user.paste(`  ${path}  `);
    await user.type(screen.getByLabelText(/^Label/), 'Raw footage');
    await user.click(add());
    expect(onAdd).toHaveBeenCalledWith({ url: path, label: 'Raw footage' });
    await waitFor(() => expect(field).toHaveValue(''));
  });

  it('refuses a malformed path with the reason and keeps what was typed', async () => {
    const { onAdd, field, user } = setup();
    await user.click(field);
    await user.paste('Z:\\bad|name');
    await user.click(add());
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByText('A file path cannot contain < > " | ? * or a second colon.')).toBeInTheDocument();
    expect(field).toHaveValue('Z:\\bad|name');
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('never cuts a long paste short: a 2,049-character path is refused whole, not saved truncated', async () => {
    const { onAdd, field, user } = setup();
    expect(field).not.toHaveAttribute('maxlength');
    const tooLong = `Z:\\${'a'.repeat(2046)}`;
    expect(tooLong).toHaveLength(2049);
    await user.click(field);
    await user.paste(tooLong);
    expect(field).toHaveValue(tooLong);
    await user.click(add());
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByText('A link or path can be up to 2,048 characters.')).toBeInTheDocument();
  });

  it('still refuses javascript:, data: and file: links', async () => {
    const { onAdd, field, user } = setup();
    for (const value of ['javascript:alert(1)', 'data:text/html,x', 'file:///C:/x']) {
      await user.clear(field);
      await user.click(field);
      await user.paste(value);
      await user.click(add());
    }
    expect(onAdd).not.toHaveBeenCalled();
  });
});

describe('AttachmentList — links and paths', () => {
  it('keeps web links clickable, opening in a new tab', () => {
    renderList([linkRow('a1', 'https://drive.example.com/folder', 'Drive folder')]);
    const link = screen.getByRole('link', { name: 'Drive folder' });
    expect(link).toHaveAttribute('href', 'https://drive.example.com/folder');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: 'Open Drive folder in a new tab' })).toBeInTheDocument();
    expect(screen.getByText(/drive\.example\.com · by Maria Haddad/)).toBeInTheDocument();
  });

  it('shows a drive path whole, not as a link, with Copy path', async () => {
    const path = 'Z:\\01 - New Server\\Kirby\\Moe\\Dec R';
    renderList([linkRow('a2', path)]);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(path)).toHaveClass('attachment-row__path');
    expect(screen.getByText(/^File path · by Maria Haddad/)).toBeInTheDocument();

    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.click(screen.getByRole('button', { name: `Copy path of ${path}` }));
    expect(writeText).toHaveBeenCalledWith(path);
  });

  it('shows a labelled network path with its label above the path', async () => {
    const path = '\\\\server\\shared\\folder\\file.pdf';
    renderList([linkRow('a3', path, 'Shared brief')]);
    expect(screen.getByText('Shared brief')).toHaveClass('attachment-row__title');
    expect(screen.getByText(path)).toBeInTheDocument();
    expect(screen.getByText(/^Network path/)).toBeInTheDocument();

    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.click(screen.getByRole('button', { name: 'Copy path of Shared brief' }));
    expect(writeText).toHaveBeenCalledWith(path);
  });

  it('never makes another scheme clickable, whatever the server sent', () => {
    renderList([linkRow('a4', 'javascript:alert(1)', 'Bad'), linkRow('a5', 'data:text/html,x', 'Worse')]);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy path/ })).not.toBeInTheDocument();
  });
});
