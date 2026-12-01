import { afterEach, describe, expect, it, vi } from 'vitest';
import { ATTACHMENT_LINK_PATHS_ACCEPTED, ATTACHMENT_URL_MAX } from '@/types/domain';
import { attachmentLinkError, classifyStoredLink, parseAttachmentLink } from './attachmentLink';
import { linkError } from './linkOrNote';

const withPaths = { allowPaths: true };
const sent = (input: string, options = withPaths) => {
  const parsed = parseAttachmentLink(input, options);
  if (!parsed.ok) throw new Error(`expected "${input}" to be accepted, got: ${parsed.error}`);
  return parsed;
};
const reason = (input: string, options = withPaths) => {
  const parsed = parseAttachmentLink(input, options);
  return parsed.ok ? 'accepted' : parsed.reason;
};

describe('parseAttachmentLink — web addresses', () => {
  it('keeps a full http(s) address exactly as typed', () => {
    expect(sent('https://example.com/file')).toEqual({ ok: true, kind: 'web', value: 'https://example.com/file' });
    expect(sent('http://example.com/file')).toEqual({ ok: true, kind: 'web', value: 'http://example.com/file' });
    expect(sent('https://drive.google.com/drive/folders/1AbC?usp=sharing#x').value).toBe('https://drive.google.com/drive/folders/1AbC?usp=sharing#x');
    expect(sent('HTTPS://Example.com/Path').value).toBe('HTTPS://Example.com/Path');
    expect(sent('https://10.0.0.5:8080/share').value).toBe('https://10.0.0.5:8080/share');
  });

  it('adds https:// to a recognisable address typed without one', () => {
    expect(sent('example.com/file')).toEqual({ ok: true, kind: 'web', value: 'https://example.com/file' });
    expect(sent('www.example.com/file').value).toBe('https://www.example.com/file');
    expect(sent('www.example.com').value).toBe('https://www.example.com');
    expect(sent('docs.google.com/document/d/abc/edit').value).toBe('https://docs.google.com/document/d/abc/edit');
    expect(sent('example.co.uk:8443/a?b=c').value).toBe('https://example.co.uk:8443/a?b=c');
  });

  it('trims the edges only', () => {
    expect(sent('   example.com/file  ').value).toBe('https://example.com/file');
  });

  it('encodes what the API refuses raw (spaces, backslashes) rather than failing on save', () => {
    expect(sent('https://example.com/My File.pdf').value).toBe('https://example.com/My%20File.pdf');
    expect(sent('example.com/My Folder').value).toBe('https://example.com/My%20Folder');
    expect(sent('https://example.com\\folder').value).toBe('https://example.com/folder');
  });

  it('accepts international domains and paths', () => {
    expect(sent('https://مثال.com/ملف').kind).toBe('web');
    expect(sent('bücher.de/katalog').kind).toBe('web');
  });

  it('refuses hosts the API refuses: no domain, no TLD, underscores', () => {
    expect(reason('https://localhost/file')).toBe('invalid');
    expect(reason('http://intranet/file')).toBe('invalid');
    expect(reason('https://my_site.example.com')).toBe('invalid');
    expect(reason('https://')).toBe('invalid');
  });

  it('refuses arbitrary strings', () => {
    for (const input of ['hello', 'just some words', 'example', '1.5', 'example.com is great', 'name@example.com', '//example.com/x', 'ftp.', '.com', 'C:', '\\\\server']) {
      expect(reason(input), input).not.toBe('accepted');
    }
  });

  it('reads a bare file name as a file name, not a site', () => {
    expect(reason('brief.pdf')).toBe('file-name');
    expect(reason('Logo Final.png')).not.toBe('accepted');
    expect(reason('archive.zip')).toBe('file-name');
    // A scheme, www. or a path says it is a site.
    expect(reason('https://archive.zip')).toBe('accepted');
    expect(reason('www.example.pdf')).toBe('accepted');
  });

  it('enforces the 2,048 limit on what is sent', () => {
    const long = `https://example.com/${'a'.repeat(ATTACHMENT_URL_MAX)}`;
    expect(reason(long)).toBe('too-long');
    // Within the limit as typed, over it once spaces are encoded.
    const spaced = `https://example.com/${'a '.repeat(1000)}`.trimEnd();
    expect(spaced.length).toBeLessThanOrEqual(ATTACHMENT_URL_MAX);
    expect(reason(spaced)).toBe('too-long');
  });
});

describe('parseAttachmentLink — unsafe schemes', () => {
  const malicious = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(document.cookie)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'vbscript:msgbox(1)',
    'file:///C:/Windows/system32',
    'mailto:someone@example.com',
    'ftp://example.com/file',
    'blob:https://example.com/uuid',
    'about:blank',
  ];
  for (const input of malicious) {
    it(`refuses ${JSON.stringify(input)}`, () => {
      const parsed = parseAttachmentLink(input, withPaths);
      expect(parsed.ok).toBe(false);
    });
  }

  it('names the rule for a foreign scheme', () => {
    expect(reason('javascript:alert(1)')).toBe('unsafe-scheme');
    expect(reason('data:text/plain,hi')).toBe('unsafe-scheme');
    expect(reason('ftp://example.com')).toBe('unsafe-scheme');
  });
});

describe('parseAttachmentLink — Windows paths (once the API accepts them)', () => {
  it('keeps a drive path exactly as typed: spaces, backslashes, case', () => {
    const path = 'Z:\\01 - New Server\\Kirby\\Moe\\Dec R';
    expect(sent(path)).toEqual({ ok: true, kind: 'drive-path', value: path });
    expect(sent('c:\\Users\\Maria\\Desktop\\Brief FINAL v2.docx').value).toBe('c:\\Users\\Maria\\Desktop\\Brief FINAL v2.docx');
    expect(sent('Z:/Shared/Folder').value).toBe('Z:/Shared/Folder');
    expect(sent('Z:\\').value).toBe('Z:\\');
  });

  it('keeps a network path exactly as typed', () => {
    const path = '\\\\server\\shared\\folder\\file.pdf';
    expect(sent(path)).toEqual({ ok: true, kind: 'network-path', value: path });
    expect(sent('\\\\FILESRV01\\Clients\\Kirby & Co\\2026').value).toBe('\\\\FILESRV01\\Clients\\Kirby & Co\\2026');
  });

  it('keeps Unicode in paths', () => {
    expect(sent('Z:\\عملاء\\تصميم\\شعار.png').value).toBe('Z:\\عملاء\\تصميم\\شعار.png');
    expect(sent('\\\\serveur\\partagé\\été 2026\\café.pdf').value).toBe('\\\\serveur\\partagé\\été 2026\\café.pdf');
  });

  it('never adds a scheme to a path', () => {
    expect(sent('Z:\\Folder').value.startsWith('https')).toBe(false);
    expect(sent('\\\\server\\share').value.startsWith('https')).toBe(false);
  });

  it('refuses malformed paths', () => {
    for (const input of ['Z:\\bad|name', 'Z:\\what?', 'Z:\\a*b', 'Z:\\a<b>', 'Z:\\a"b', 'Z:\\a:b', '\\\\server', '\\\\server\\', '\\\\.\\pipe\\x', '\\\\?\\C:\\x', 'ZZ:\\x', 'Z:folder']) {
      expect(reason(input), input).not.toBe('accepted');
    }
  });
});

describe('ATTACHMENT_LINK_PATHS_ACCEPTED — set per environment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const flagWith = async (value: string) => {
    vi.resetModules();
    vi.stubEnv('VITE_ATTACHMENT_LINK_PATHS', value);
    return (await import('@/types/domain')).ATTACHMENT_LINK_PATHS_ACCEPTED;
  };

  it('is off in this test run, where the variable is not set', () => {
    expect(ATTACHMENT_LINK_PATHS_ACCEPTED).toBe(false);
  });

  it('is on only for exactly "true"', async () => {
    expect(await flagWith('true')).toBe(true);
    for (const value of ['false', '', 'TRUE', '1', 'yes', ' true']) {
      expect(await flagWith(value), JSON.stringify(value)).toBe(false);
    }
  });

  it('sets what the Link field accepts by default', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_ATTACHMENT_LINK_PATHS', 'true');
    const on = await import('./attachmentLink');
    expect(on.parseAttachmentLink('Z:\\Folder')).toMatchObject({ ok: true, kind: 'drive-path', value: 'Z:\\Folder' });
  });
});

describe('parseAttachmentLink — while the API refuses paths (older than 5b962b8)', () => {
  const off = { allowPaths: false };

  it('recognises a path and says it cannot be saved yet, instead of failing on save', () => {
    const drive = parseAttachmentLink('Z:\\01 - New Server\\Kirby\\Moe\\Dec R', off);
    expect(drive).toMatchObject({ ok: false, reason: 'path-unsupported' });
    expect(parseAttachmentLink('\\\\server\\shared\\folder\\file.pdf', off)).toMatchObject({ ok: false, reason: 'path-unsupported' });
    expect(attachmentLinkError('Z:\\Folder', off)).toMatch(/cannot be saved yet/);
  });

  it('still names a malformed path as malformed, not as unsupported', () => {
    expect(parseAttachmentLink('Z:\\bad|name', off)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('still accepts every web format', () => {
    for (const input of ['https://example.com/file', 'http://example.com/file', 'example.com/file', 'www.example.com/file']) {
      expect(linkError(input), input).toBeNull();
    }
  });

  it('asks for something when empty', () => {
    expect(linkError('   ')).toBe('Paste a link or a file path.');
  });
});

describe('backend contract — task-draft 5b962b8, guide §1.4 "as tested"', () => {
  // Every value the backend guide lists, with what the API answers. With paths on, the
  // frontend must agree on each: accepted here means 201 there, refused here means 400.
  const accepted201 = [
    'https://example.com/file',
    'http://example.com/file',
    'Z:\\01 - New Server\\Kirby\\Moe\\Dec R',
    'z:/projects/brief.pdf',
    '\\\\server\\shared\\folder\\file.pdf',
    'Z:\\عملاء\\تصميم\\شعار.png',
    '\\\\serveur\\partagé\\été 2026\\café.pdf',
  ];
  const refused400 = [
    'javascript:alert(1)', 'data:text/html,x',
    'vbscript:msgbox(1)', 'file:///C:/x',
    'ftp://x.com', 'mailto:a@b.com',
    'just words',
    'Z:\\bad|name', 'Z:\\what?',
    'Z:relative', '\\\\server',
    '\\\\.\\pipe\\x', '\\\\?\\C:\\x',
    '//server/share', `Z:\\${'a'.repeat(ATTACHMENT_URL_MAX - 2)}`,
  ];

  it.each(accepted201)('accepts %s and sends it unchanged', (input) => {
    expect(sent(input).value).toBe(input);
  });

  it.each(refused400)('refuses %s', (input) => {
    expect(reason(input)).not.toBe('accepted');
  });

  it('sends example.com/x — a 400 at the API as typed — as https://example.com/x', () => {
    expect(sent('example.com/x')).toEqual({ ok: true, kind: 'web', value: 'https://example.com/x' });
  });

  it('applies the 2,048-character limit to paths: 2,048 is saved, 2,049 is not', () => {
    const at = `Z:\\${'a'.repeat(ATTACHMENT_URL_MAX - 3)}`;
    expect(at).toHaveLength(ATTACHMENT_URL_MAX);
    expect(sent(at).value).toBe(at);
    expect(reason(`${at}a`)).toBe('too-long');
    const unc = `\\\\server\\share\\${'é'.repeat(ATTACHMENT_URL_MAX - 15)}`;
    expect(unc).toHaveLength(ATTACHMENT_URL_MAX);
    expect(sent(unc).value).toBe(unc);
    expect(reason(`${unc}é`)).toBe('too-long');
    expect(parseAttachmentLink(`${at}a`, withPaths)).toMatchObject({ error: 'A link or path can be up to 2,048 characters.' });
  });

  it('trims only the edges of a path — inner spaces, case and slashes stay as typed', () => {
    expect(sent('  \tZ:\\Client  Files\\Brief FINAL.docx \n').value).toBe('Z:\\Client  Files\\Brief FINAL.docx');
    expect(sent(' \\\\Server\\Share\\Mixed/Slashes\\ ').value).toBe('\\\\Server\\Share\\Mixed/Slashes\\');
  });

  it('keeps case: Z:\\Brief and z:\\brief stay two different values, as the API counts duplicates', () => {
    expect(sent('Z:\\Brief').value).not.toBe(sent('z:\\brief').value);
  });

  it('refuses control characters and a second colon anywhere in a path', () => {
    for (const input of ['Z:\\a\u0000b', 'Z:\\a\u0007b', 'Z:\\a\u007fb', 'Z:\\a\tb\\c', 'Z:\\line\nbreak', '\\\\server\\share\\a\u001fb', '\\\\server\\share\\c:\\x', 'Z:\\a:b']) {
      expect(reason(input), JSON.stringify(input)).toBe('invalid');
    }
  });

  it('accepts other Unicode the API accepts: accents, Arabic, CJK, emoji', () => {
    for (const input of ['Z:\\Ünïcödé\\Ñandú', 'Z:\\عميل\\فيديو ٢٠٢٦\\مونتاج.mp4', '\\\\サーバー\\共有\\資料.pdf', 'Z:\\Reels 🎬\\Final.mov']) {
      expect(sent(input).value).toBe(input);
    }
  });

  it('refuses script and HTML in a path rather than storing markup', () => {
    for (const input of ['Z:\\<script>alert(1)</script>', 'Z:\\"onmouseover="x', '\\\\server\\share\\<img src=x>']) {
      expect(reason(input)).toBe('invalid');
    }
  });
});

describe('classifyStoredLink', () => {
  it('makes only http(s) clickable', () => {
    expect(classifyStoredLink('https://example.com/a b')).toEqual({ kind: 'web', href: 'https://example.com/a%20b', host: 'example.com' });
    expect(classifyStoredLink('javascript:alert(1)')).toEqual({ kind: 'other' });
    expect(classifyStoredLink('data:text/html,x')).toEqual({ kind: 'other' });
    expect(classifyStoredLink('file:///C:/x')).toEqual({ kind: 'other' });
    expect(classifyStoredLink(null)).toEqual({ kind: 'other' });
  });

  it('reads paths back exactly as saved', () => {
    expect(classifyStoredLink('Z:\\01 - New Server\\Kirby\\Moe\\Dec R')).toEqual({ kind: 'drive-path', path: 'Z:\\01 - New Server\\Kirby\\Moe\\Dec R' });
    expect(classifyStoredLink('\\\\server\\shared\\folder\\file.pdf')).toEqual({ kind: 'network-path', path: '\\\\server\\shared\\folder\\file.pdf' });
  });
});
