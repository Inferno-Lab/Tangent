/** A download's name for the browser: plain letters for old ones, and the real name (any script) beside it. */
export function disposition(name: string, how: 'attachment' | 'inline' = 'attachment'): string {
  const safe = name.replace(/[\r\n"/\\]+/g, '-');
  const plain = safe.normalize('NFKD').replace(/[^\x20-\x7e]+/g, '').replace(/ {2,}/g, ' ').trim() || 'file';
  return `${how}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(safe).replace(/'/g, '%27')}`;
}
