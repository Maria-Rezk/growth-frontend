// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmProvider } from '@/components/ui/ConfirmProvider';
import type { Attachment } from '@/types/domain';

/*
  Opening a file from an attachment list when the API says 404 (backend
  144564a: a client account asking for a file that is not on a post shown to
  it). The person reads "File not available", the blank tab opened for the
  file is closed again, and the file is asked for once.
*/

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toast }));

const downloadUrl = vi.hoisted(() => vi.fn());
vi.mock('@/services/files', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/files')>();
  return { ...actual, filesService: { ...actual.filesService, downloadUrl } };
});

const { FILE_NOT_AVAILABLE } = await import('@/services/files');
const { AttachmentList } = await import('./AttachmentList');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  downloadUrl.mockReset();
  toast.error.mockReset();
});

const fileRow: Attachment = {
  id: 'a1', kind: 'FILE', entityType: 'POST', entityId: 'p1', label: null, url: null, text: null,
  uploadedById: 'u1', uploadedBy: { id: 'u1', fullName: 'Maria Haddad' }, createdAt: '2026-11-30T10:00:00Z',
  file: { id: 'f1', originalName: 'Final caption.pdf', mimeType: 'application/pdf', size: 1024 },
} as Attachment;

function renderList() {
  render(
    <ConfirmProvider>
      <AttachmentList companyId="c1" loading={false} error={null} data={[fileRow]} onRetry={() => {}} />
    </ConfirmProvider>,
  );
}

describe('AttachmentList — a file the API will not hand over', () => {
  it('says "File not available", closes the tab it opened, and asks only once', async () => {
    const tab = { closed: false, close: vi.fn(), opener: {}, location: { href: '' } };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    downloadUrl.mockRejectedValue(Object.assign(new Error(FILE_NOT_AVAILABLE), { statusCode: 404, isApiResponse: true }));

    renderList();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Final caption.pdf' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('File not available.'));
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.href).toBe('');
    expect(downloadUrl).toHaveBeenCalledTimes(1);
    expect(downloadUrl).toHaveBeenCalledWith('c1', 'f1', 'inline');
  });

  it('opens a file it may see in the tab, as before', async () => {
    const tab = { closed: false, close: vi.fn(), opener: {}, location: { href: '' } };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    downloadUrl.mockResolvedValue('https://files.example.com/signed');

    renderList();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Final caption.pdf' }));

    await waitFor(() => expect(tab.location.href).toBe('https://files.example.com/signed'));
    expect(tab.opener).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
