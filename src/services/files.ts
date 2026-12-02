import { env } from '@/config/env';
import { apiRoutes } from '@/config/apiRoutes';
import { http, isRouteMissing, unwrap } from '@/lib/http';
import { demoDelay, demoFiles, makeId } from '@/services/demoStore';
import { ATTACHMENT_MAX_BYTES, AttachmentErrorCode, type ApiErrorShape, type StoredFile } from '@/types/domain';
import { formatBytes } from '@/utils/format';

export type FileDisposition = 'inline' | 'attachment';

/** Same answer the API would give (422 FILE_TOO_LARGE), without spending the upload to hear it. */
export function fileTooLargeError(file: File): (Error & ApiErrorShape) | null {
  if (file.size <= ATTACHMENT_MAX_BYTES) return null;
  return Object.assign(
    new Error(`${file.name} is ${formatBytes(file.size)}. Files can be up to ${formatBytes(ATTACHMENT_MAX_BYTES)}.`),
    { statusCode: 422, code: AttachmentErrorCode.FILE_TOO_LARGE },
  );
}

export const FILE_NOT_AVAILABLE = 'File not available.';

/**
 * A file the API will not hand over reads as "File not available".
 *
 * From backend 144564a a Client Owner or Reviewer gets `404 File not found`
 * for any file that is not on a post shown to them — the same answer as a
 * file that does not exist, so ids cannot be probed. Staff get it only for a
 * file that is gone. Either way the person can do nothing about it, and the
 * request is not retried: a second try, or one through another account,
 * would be working around the API's decision. A 404 for a route the API
 * does not have is a deployment problem, not a file, and keeps its message.
 */
export function fileNotAvailable(error: unknown): unknown {
  const apiError = error as ApiErrorShape | undefined;
  if (apiError?.statusCode !== 404 || !apiError.isApiResponse || isRouteMissing(error)) return error;
  return Object.assign(new Error(FILE_NOT_AVAILABLE), { ...apiError, message: FILE_NOT_AVAILABLE });
}

export const filesService = {
  /** `onProgress` receives 0–1 as the bytes leave the browser. The file goes to the upload route, which stores it; nothing is streamed back. */
  async upload(companyId: string, file: File, onProgress?: (fraction: number) => void): Promise<StoredFile> {
    const tooLarge = fileTooLargeError(file);
    if (tooLarge) throw tooLarge;

    if (env.demoMode) {
      const stored: StoredFile = {
        id: makeId('file'),
        companyId,
        originalName: file.name,
        filename: file.name,
        mimeType: file.type,
        size: file.size,
        createdAt: new Date().toISOString(),
      };
      demoFiles.unshift(stored);
      onProgress?.(1);
      return demoDelay(stored);
    }
    const formData = new FormData();
    formData.append('file', file);
    const response = await http.post(apiRoutes.files.upload(companyId), formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (event) => {
        if (event.total) onProgress?.(event.loaded / event.total);
      },
    });
    return unwrap<StoredFile>(response.data);
  },
  async get(companyId: string, fileId: string): Promise<StoredFile> {
    if (env.demoMode) {
      const file = demoFiles.find((item) => item.companyId === companyId && item.id === fileId);
      if (!file) throw new Error('File not found.');
      return demoDelay(file);
    }
    try {
      const response = await http.get(apiRoutes.files.detail(companyId, fileId));
      return unwrap<StoredFile>(response.data);
    } catch (error) {
      throw fileNotAvailable(error);
    }
  },
  /**
   * A signed URL, valid 15 minutes. `inline` makes images and PDFs open in the
   * tab; omitted, the browser downloads.
   */
  async downloadUrl(companyId: string, fileId: string, disposition?: FileDisposition): Promise<string> {
    if (env.demoMode) return demoDelay('#');
    try {
      const response = await http.get(apiRoutes.files.downloadUrl(companyId, fileId), {
        params: disposition === 'inline' ? { disposition } : undefined,
      });
      const data = unwrap<{ url: string } | string>(response.data);
      return typeof data === 'string' ? data : data.url;
    } catch (error) {
      throw fileNotAvailable(error);
    }
  },
};
