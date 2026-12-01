import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
  Client file access (backend 144564a): a Client Owner or Reviewer gets
  `404 File not found` for any file that is not on a post shown to them. The
  frontend says "File not available", asks once, and never works around it.
  Only `http.get` is stubbed, so the real error normalisation runs.
*/
vi.mock('@/lib/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/http')>();
  return { ...actual, http: { get: vi.fn() } };
});

const { http, normalizeApiError } = await import('@/lib/http');
const { FILE_NOT_AVAILABLE, fileNotAvailable, filesService } = await import('@/services/files');

const get = http.get as ReturnType<typeof vi.fn>;

/** What the axios interceptor rejects with: the normalised shape of an axios error. */
function apiError(status: number, data: unknown) {
  return normalizeApiError({ isAxiosError: true, message: `Request failed with status code ${status}`, response: { status, data } });
}

const NOT_FOUND = apiError(404, { statusCode: 404, message: 'File not found', error: 'Not Found' });

beforeEach(() => {
  get.mockReset();
});

describe('downloadUrl', () => {
  it('returns the signed URL for a file the caller may open', async () => {
    get.mockResolvedValue({ data: { url: 'https://files.example.com/signed?x=1' } });
    await expect(filesService.downloadUrl('c1', 'f1', 'inline')).resolves.toBe('https://files.example.com/signed?x=1');
    expect(get).toHaveBeenCalledWith('/companies/c1/files/f1/download-url', { params: { disposition: 'inline' } });
  });

  it('answers a 404 with "File not available", keeping the status for callers', async () => {
    get.mockRejectedValue(NOT_FOUND);
    const failure = await filesService.downloadUrl('c1', 'internal-file').catch((error: unknown) => error);
    expect(failure).toMatchObject({ message: FILE_NOT_AVAILABLE, statusCode: 404 });
    expect(failure).toBeInstanceOf(Error);
  });

  it('asks exactly once: no retry, no other route, no other identity', async () => {
    get.mockRejectedValue(NOT_FOUND);
    await filesService.downloadUrl('c1', 'internal-file').catch(() => undefined);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe('/companies/c1/files/internal-file/download-url');
  });
});

describe('get', () => {
  it('answers a 404 with "File not available" too', async () => {
    get.mockRejectedValue(NOT_FOUND);
    await expect(filesService.get('c1', 'internal-file')).rejects.toMatchObject({ message: FILE_NOT_AVAILABLE, statusCode: 404 });
    expect(get).toHaveBeenCalledTimes(1);
  });
});

describe('fileNotAvailable', () => {
  it('leaves every other failure as it was', () => {
    const forbidden = apiError(403, { statusCode: 403, message: 'Forbidden resource' });
    const serverError = apiError(500, { statusCode: 500, message: 'Internal server error' });
    expect(fileNotAvailable(forbidden)).toBe(forbidden);
    expect(fileNotAvailable(serverError)).toBe(serverError);
  });

  it('keeps a missing route a deployment problem, not a missing file', () => {
    const routeMissing = apiError(404, { statusCode: 404, message: 'Cannot GET /api/companies/c1/files/f1/download-url', error: 'Not Found' });
    expect(fileNotAvailable(routeMissing)).toBe(routeMissing);
  });

  it('does not read a 404 from something in front of the API (an HTML page) as a file answer', () => {
    const proxy404 = apiError(404, '<html>Not Found</html>');
    expect(fileNotAvailable(proxy404)).toBe(proxy404);
  });
});
