import { ATTACHMENT_LINK_PATHS_ACCEPTED, ATTACHMENT_URL_MAX } from '@/types/domain';

/*
  What the Link field of an attachment accepts, and what is sent for it.

  - A web address: http(s), or a recognisable address typed without one
    (`example.com/file`, `www.example.com`), which is sent as `https://…`.
  - A Windows drive path (`Z:\Shared\Brief`) or network path
    (`\\server\share\file.pdf`), kept exactly as typed — never given a scheme.

  Nothing else: not a bare word, not a file name, and no other scheme
  (`javascript:`, `data:`, `file:`, `mailto:` …).

  The rules mirror the API's `@IsAttachmentLink` (backend `task-draft`
  5b962b8, `is-attachment-link.ts`) plus `@MaxLength(2048)`:
  - web: class-validator's `isURL` with `protocols: ['http', 'https']` and
    `require_protocol: true`; anything accepted here is accepted on save.
  - drive path: `Z:\` or `Z:/`; network path: `\\server\share`, the server
    not `.` or `?`. After `Z:` or the leading `\\`: no `< > " | ? *`,
    no second `:`, no control character.
  An API older than 5b962b8 refuses paths, so they are only offered where
  `ATTACHMENT_LINK_PATHS_ACCEPTED` says the API takes them; elsewhere a path is
  refused here with a message saying so rather than failing on save.
*/

export type AttachmentLinkKind = 'web' | 'drive-path' | 'network-path';

export type ParsedAttachmentLink =
  | { ok: true; kind: AttachmentLinkKind; /** What to send as `url`. */ value: string }
  | { ok: false; reason: 'empty' | 'too-long' | 'unsafe-scheme' | 'path-unsupported' | 'file-name' | 'invalid'; error: string };

export interface ParseOptions {
  /** Whether file paths may be saved. Defaults to what the API accepts today. */
  allowPaths?: boolean;
}

/** A C0 control character or DEL anywhere in the value. */
function hasControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
/** Characters the API's validator refuses in a URL; the parsed (encoded) form is sent instead. */
const NEEDS_ENCODING = /[\s<>"`{}|\\^]/;
/** Not allowed anywhere in a Windows path after the drive or server (control characters are refused before this). */
const PATH_FORBIDDEN = /[<>"|?*]/;

const HTTP = /^https?:/i;
const DRIVE_PATH = /^[a-z]:[\\/]/i;
const NETWORK_PATH = /^\\\\([^\\/]+)\\([^\\/]+)/;
/** `name.tld`, optionally a port, then a path, query or fragment. Letters in any script. */
const BARE_HOST = /^((?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+(?:\p{L}{2,}|xn--[a-z0-9-]{2,}))(?::\d{1,5})?(?:[/?#].*)?$/iu;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;

/** What a bare `brief.pdf` most likely is: a file name, not a site. Some of these are also TLDs; a scheme or `www.` settles it. */
const FILE_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'txt', 'rtf', 'odt',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'heic', 'psd', 'ai', 'eps', 'indd',
  'mp4', 'mov', 'avi', 'mkv', 'mp3', 'wav', 'zip', 'rar', '7z', 'exe', 'json', 'xml',
]);

const MESSAGES = {
  empty: 'Paste a link or a file path.',
  tooLong: `A link or path can be up to ${ATTACHMENT_URL_MAX.toLocaleString('en-US')} characters.`,
  unsafe: 'Only web addresses (http or https) and file paths can be added.',
  pathUnsupported: 'File paths cannot be saved yet — the server only accepts web addresses for now. Add the path as a note instead.',
  fileName: 'That looks like a file name. Upload the file, or paste its full link or path.',
  invalid: 'That is not a web address or a file path. Try https://example.com/file or Z:\\Folder\\File.',
  host: 'That web address is missing a domain, like example.com.',
  path: 'A file path cannot contain < > " | ? * or a second colon.',
} as const;

const fail = (reason: Extract<ParsedAttachmentLink, { ok: false }>['reason'], error: string): ParsedAttachmentLink => ({ ok: false, reason, error });

/**
 * A host the API's validator takes: an IPv4/IPv6 address, or dotted labels
 * ending in a letters-only TLD (or punycode). `localhost` and `intranet` are not.
 * Reads `URL.hostname`, which is already lower-case punycode.
 */
function hostAccepted(hostname: string): boolean {
  if (hostname.startsWith('[')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  const labels = hostname.split('.');
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1];
  if (!/^(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/.test(tld)) return false;
  return labels.every((label) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
}

/** A web address to send, or why not. `candidate` already carries http(s). */
function webLink(candidate: string): ParsedAttachmentLink {
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return fail('invalid', MESSAGES.invalid);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fail('unsafe-scheme', MESSAGES.unsafe);
  if (!hostAccepted(parsed.hostname)) return fail('invalid', MESSAGES.host);
  // Kept as typed where the API takes it as is; spaces, backslashes and a missing `//` are sent encoded.
  const value = NEEDS_ENCODING.test(candidate) || !/^https?:\/\//i.test(candidate) ? parsed.href : candidate;
  if (value.length > ATTACHMENT_URL_MAX) return fail('too-long', MESSAGES.tooLong);
  return { ok: true, kind: 'web', value };
}

function pathLink(kind: 'drive-path' | 'network-path', value: string, allowPaths: boolean): ParsedAttachmentLink {
  // After `Z:` or `\\`, which carry the only colon and leading backslashes a path may have.
  const rest = value.slice(2);
  if (PATH_FORBIDDEN.test(rest) || rest.includes(':')) return fail('invalid', MESSAGES.path);
  if (value.length > ATTACHMENT_URL_MAX) return fail('too-long', MESSAGES.tooLong);
  if (!allowPaths) return fail('path-unsupported', MESSAGES.pathUnsupported);
  return { ok: true, kind, value };
}

/** Read what was typed into the Link field. See the notes at the top of this file. */
export function parseAttachmentLink(input: string, { allowPaths = ATTACHMENT_LINK_PATHS_ACCEPTED }: ParseOptions = {}): ParsedAttachmentLink {
  const value = input.trim();
  if (!value) return fail('empty', MESSAGES.empty);
  if (value.length > ATTACHMENT_URL_MAX) return fail('too-long', MESSAGES.tooLong);
  // Tabs and newlines are dropped by the URL parser, so `java\nscript:` would read as `javascript:`.
  if (hasControl(value)) return fail('invalid', MESSAGES.invalid);

  if (HTTP.test(value)) return webLink(value);
  if (DRIVE_PATH.test(value)) return pathLink('drive-path', value, allowPaths);
  if (value.startsWith('\\\\')) {
    const match = NETWORK_PATH.exec(value);
    if (!match || match[1] === '.' || match[1] === '?') return fail('invalid', MESSAGES.invalid);
    return pathLink('network-path', value, allowPaths);
  }

  const bare = BARE_HOST.exec(value);
  if (bare) {
    const host = bare[1].toLowerCase();
    const tld = host.slice(host.lastIndexOf('.') + 1);
    if (!host.startsWith('www.') && bare[0] === bare[1] && FILE_EXTENSIONS.has(tld)) return fail('file-name', MESSAGES.fileName);
    return webLink(`https://${value}`);
  }

  if (SCHEME.test(value)) return fail('unsafe-scheme', MESSAGES.unsafe);
  return fail('invalid', MESSAGES.invalid);
}

/** The Link field's error message, or null when it can be sent. */
export function attachmentLinkError(input: string, options?: ParseOptions): string | null {
  const parsed = parseAttachmentLink(input, options);
  return parsed.ok ? null : parsed.error;
}

export type StoredLink =
  | { kind: 'web'; href: string; host: string }
  | { kind: 'drive-path' | 'network-path'; path: string }
  | { kind: 'other' };

/**
 * How to show a saved link, whatever the server sent: only http(s) is ever
 * made clickable; a Windows path is shown as a path to copy (a browser cannot
 * reliably open one); anything else is plain text.
 */
export function classifyStoredLink(url: string | null | undefined): StoredLink {
  if (!url) return { kind: 'other' };
  if (DRIVE_PATH.test(url)) return { kind: 'drive-path', path: url };
  if (NETWORK_PATH.test(url)) return { kind: 'network-path', path: url };
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return { kind: 'web', href: parsed.href, host: parsed.host };
  } catch {
    // Not a URL: falls through.
  }
  return { kind: 'other' };
}
