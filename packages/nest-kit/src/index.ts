export * from './errors.js';
export * from './filter.js';
export * from './zod.pipe.js';
export * from './limiter.js';
import { disposition } from '@tangent/contracts';
export * from './cookies.js';
export * from './http.js';
export * from './error-reports.js';
export * from './alerts.js';

export { disposition };
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Headers of a spreadsheet to save: `@Res({ passthrough: true }) reply`, then answer the file's bytes. */
export const asXlsx = (reply: { header: (k: string, v: string) => unknown }, name: string) => { reply.header('content-type', XLSX_TYPE); reply.header('content-disposition', disposition(`${name}.xlsx`)); };
