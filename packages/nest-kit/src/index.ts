export * from './errors.js';
export * from './filter.js';
export * from './zod.pipe.js';
export * from './limiter.js';
export * from './cookies.js';
export * from './http.js';
export * from './error-reports.js';
export * from './alerts.js';

/** A download's name for the browser: plain letters for old ones, and the real name (any script) beside it. */
export function disposition(name: string, how: 'attachment' | 'inline' = 'attachment'): string {
  const safe = name.replace(/[\r\n"/\\]+/g, '-');
  const plain = safe.normalize('NFKD').replace(/[^\x20-\x7e]+/g, '').replace(/ {2,}/g, ' ').trim() || 'file';
  return `${how}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(safe).replace(/'/g, '%27')}`;
}
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Headers of a spreadsheet to save: `@Res({ passthrough: true }) reply`, then answer the file's bytes. */
export const asXlsx = (reply: { header: (k: string, v: string) => unknown }, name: string) => { reply.header('content-type', XLSX_TYPE); reply.header('content-disposition', disposition(`${name}.xlsx`)); };
