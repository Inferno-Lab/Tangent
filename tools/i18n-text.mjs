// Shared text in any language (docs/one-shot-plan.md §3.5): the English of setting labels, module names, import columns,
// server errors and form checks is its own key (contracts tx(), gettext-style). This tool
//   --fix   rewrites server errors made with values (`new ApiError('x', `Add ${name}…`)`) into tx('Add {name}…', { name })
//           so the message can be looked up whatever the value;
//   (always) lists every such English text in packages/contracts/i18n/en.json, the catalogue every language translates.
// Build contracts and config-engine first (it reads their dist). Usage: node tools/i18n-text.mjs [--fix]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as C from '../packages/contracts/dist/index.js';
import * as E from '../packages/config-engine/dist/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const fix = process.argv.includes('--fix');
// Every text, and whether a school sees it. The console is in English, so text only the console shows needs no translation;
// nor do time zones and a language's own name.
const texts = new Map();
let school = true;
// A language or locale is named in its own words (the editor's lists), never translated; anything else in brackets is text.
const OWN_NAMES = new Set([...C.LOCALES.map(([, label]) => label), ...C.LANGUAGE_LIST.map((l) => C.languageLabel(l.code))]);
const add = (s) => { if (typeof s === 'string' && /[A-Za-z]{2,}/.test(s)) texts.set(s, texts.get(s) || (school && !/^[A-Z][A-Za-z]+\/\S/.test(s) && !OWN_NAMES.has(s) || false)); };
const CONSOLE_CODE = /apps\/console-api\/|packages\/integrations\/|contracts\/src\/(console|cockpit|vault|integrations)\.ts$/;

// 1. The shared tables, as wrapped by localized(): every label-like field and option label.
const FIELDS = new Set(['label', 'name', 'help', 'blurb', 'description', 'hint', 'note', 'title', 'what', 'why', 'sub', 'stepLabel', 'example']);
const seen = new Set();
function walk(v, key) {
  v = v && typeof v === 'object' ? C.rawOf(v) : v;
  if (typeof v === 'string') { if (FIELDS.has(key)) add(v); return; }
  if (!v || typeof v !== 'object' || seen.has(v)) return;
  seen.add(v);
  if (key === 'options' && Array.isArray(v)) { for (const o of v) if (Array.isArray(o)) add(o[1]); return; }
  for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? key : k);
}
for (const [k, m] of Object.entries(C.rawOf(C.SETTINGS_META))) { school = C.settingOwner(k) === 'school'; walk(m, k); }
school = false;
for (const t of [C.INTEGRATION_PROVIDERS, C.CONSOLE_ROLE_INFO]) walk(t, '');
school = true;
for (const t of [C.REPORT_SOURCES, C.TAX_NUMBERS, C.IMPORT_KINDS, C.SETUP_KINDS, C.MESSAGE_EVENTS, C.CURRICULA, C.PERMISSION_CATALOG, E.MODULES, E.ADMIN_PAGES, E.APP_CATALOG]) walk(t, '');
for (const r of [C.MARK_MEANING_LABELS, C.CATEGORY_TONE_LABELS, C.PAYMENT_KIND_LABELS, C.STEP_LABELS, C.ACTION_LABELS, C.CAPABILITY_LABELS, E.APP_ROLE_LABELS]) Object.values(C.rawOf(r)).forEach(add);
// What a school starts with: its lists (marks, leave types, relationships…), steps and roles read in each person's language until it renames them.
const START = C.SchoolSettingsSchema.parse({ 'school.name': 'School', 'school.shortName': 'School', 'brand.color': '#6A4CF5' });
const named = (v) => { if (!v || typeof v !== 'object') return; if (!Array.isArray(v) && typeof v.key === 'string') { add(v.name); add(v.description); if (Array.isArray(v.choices)) v.choices.forEach(add); } Object.values(v).forEach(named); };
[START, C.ROLE_TEMPLATES, C.DEFAULT_STEP, C.DEFAULT_WORKFLOWS, ...Object.entries(C).filter(([k]) => /^DEFAULT_|PACK/.test(k)).map(([, v]) => v)].forEach((v) => named(C.rawOf(Object(v))));
// What each type of school starts with beyond that: its marks, papers, certificates, wings and roles.
for (const s of [C.TYPE_ROLES, ...C.rawOf(C.SCHOOL_TYPES).flatMap((t) => [t.settings, ...Object.values(t.countries)])]) named(C.rawOf(Object(s)));
for (const t of C.rawOf(C.SCHOOL_TYPES)) for (const x of t.settings['certificates.types'] ?? []) add(x.text);
for (const g of [...C.SETTING_GROUPS, ...E.ADMIN_GROUPS]) add(g);
for (const p of C.rawOf(C.PERMISSION_CATALOG)) add(p.area);
// What an Indian school starts with (the other countries' packs stay in English here), the letters sent home and the sources and fee heads every school has.
{ const IN = C.COUNTRY_PACKS.IN; add(IN['privacy.notice']); [...IN['leave.reasons'], ...IN['visitors.idTypes'], ...IN['admissions.stages'].flatMap((s) => s.documents ?? []), ...Object.values(C.PACK_CHOICES.IN).flat().map(([, l]) => l),
    ...[...IN['staff.qualifications'], ...IN['staff.documents'], ...IN['staffLeave.types'], ...IN['payroll.heads'], ...IN['payroll.rules'], ...C.PACK_ROWS.IN['payroll.rules']].map((x) => x.name),
    IN['payroll.bankCodeName'], IN['payroll.taxFormTitle'], 'Basic pay', 'Bank code', 'Pay and tax for the year'].forEach(add);
  for (const f of [...IN['people.addressFormat'], ...Object.values(IN['fields.custom']).flat()]) { add(f.label); add(f.patternHint); }
  for (const c of C.rawOf(C.CURRICULA)) if (!c.countries || c.countries.includes('IN')) for (const s of c.settings['grading.schemes'] ?? []) add(s.name); }
// Each board's outcome words ("Compartment", "Detained"): read out in the reader's language.
for (const c of C.rawOf(C.CURRICULA)) for (const st of c.settings['exams.structures'] ?? []) Object.values(st.words ?? {}).forEach(add);
for (const k of Object.keys(C.COUNTRY_PACKS)) for (const x of C.COUNTRY_PACKS[k]['classes.subjectKinds'] ?? []) add(x.name);
for (const s of [START['letters.family'], START['letters.student'], ...START['admissions.sources'], ...START['admissions.declineReasons'], 'Form received', 'Entrance test booked', 'Seat offered; the family is told', ...Object.values(C.ADMISSION_ENDS).flatMap((x) => [x.name, x.hint]), START['tax.name'], START['tax.numberLabel'], ...['cash', 'upi', 'card', 'netbanking', 'cheque'].map((m) => `Paid by ${m}`), 'Leave answered', 'Certificate issued', 'Gate pass answered', 'Visitor answered', 'Tuition', 'Transport', 'Library', 'Certificates', 'Late fine', 'Walk in', 'Cash', 'UPI', 'Card', 'Net banking', 'Cheque']) add(s);
// The usual wording of each message to families and staff (sent in each person's language).
for (const e of C.rawOf(C.MESSAGE_EVENTS)) add(e.text);
// The report engine: its tabs, and the registers each country's pack ships (their titles, notes and column names).
C.REPORT_AREAS.forEach(add);
for (const p of Object.values(C.COUNTRY_PACKS)) for (const r of p['reports.registers'] ?? []) { add(r.title); add(r.blurb); add(r.group?.count); add(r.pivot?.total); }
// The labels of the shared building blocks, and the wording of the documents every school starts with (§3.6).
for (const r of [C.PROCESS_LABELS, C.STEP_ACTOR_LABELS, C.STEP_TIMEOUT_LABELS, C.SCHEME_KIND_LABELS, C.ADDRESS_PART_LABELS, C.ADDRESS_PART_EXAMPLES, C.DOC_KIND_LABELS, C.BLOCK_KIND_LABELS]) Object.values(C.rawOf(r)).forEach(add);
// The layouts, areas and wings each pack starts a school with.
for (const p of Object.values(C.COUNTRY_PACKS)) {
  for (const t of Object.values(p['documents.templates'] ?? {})) for (const b of t.blocks) { if (b.text) add(b.text); if (b.value && !/^\{[a-zA-Z]+\}$/.test(b.value)) add(b.value); }
  for (const x of [...(p['results.areas'] ?? []), ...(p['classes.wings'] ?? [])]) { add(x.name); add(x.group); }
}
for (const t of Object.values(C.DEFAULT_TEMPLATES)) for (const b of t.blocks) { if (b.text) add(b.text); if (b.value && !/^\{[a-zA-Z]+\}$/.test(b.value)) add(b.value); }

// 2. Server code and contracts: error messages, field problems, form checks (zod messages) and tx() calls.
const DIRS = ['apps/api/src', 'apps/console-api/src', 'packages/contracts/src', 'packages/config-engine/src', 'packages/db/src', 'packages/nest-kit/src',
  'packages/integrations/src', 'packages/tenancy/src', 'packages/security/src'];
const files = (d) => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? files(p) : /\.ts$/.test(f) && !/\.(test|d)\.ts$/.test(f) ? [p] : []; });
const ERRORS = new Set(['ApiError', 'ImportError', 'notFound', 'forbidden', 'conflict', 'badRequest', 'BadRequestException', 'NotFoundException', 'ForbiddenException', 'ConflictException']);
const ZOD = new Set(['min', 'max', 'length', 'regex', 'email', 'url', 'refine', 'nonempty', 'int', 'positive', 'nonnegative', 'gte', 'lte', 'startsWith', 'endsWith', 'uuid']);
const calleeName = (e) => (ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : '');
let rewritten = 0;
for (const f of DIRS.flatMap((d) => files(path.join(ROOT, d)))) {
  school = !CONSOLE_CODE.test(f.replaceAll('\\', '/'));
  const code = readFileSync(f, 'utf8');
  const src = ts.createSourceFile(f, code, ts.ScriptTarget.Latest, true);
  const edits = [];
  const message = (node) => {
    // Either side of a choice: `forbidden(done ? 'Already done.' : 'Not yet.')`, tx(yes ? 'a' : 'b').
    if (ts.isConditionalExpression(node)) { message(node.whenTrue); message(node.whenFalse); return; }
    if (ts.isParenthesizedExpression(node)) { message(node.expression); return; }
    if (ts.isBinaryExpression(node)) { message(node.left); message(node.right); return; }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node.text);
    else if (ts.isTemplateExpression(node)) {
      let text = node.head.text;
      const params = [];
      for (const span of node.templateSpans) {
        const e = span.expression;
        let name = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : `p${params.length}`;
        while (params.some(([n]) => n === name)) name = `${name}${params.length}`;
        params.push([name, e.getText(src)]);
        text += `{${name}}${span.literal.text}`;
      }
      add(text);
      edits.push([node.getStart(src), node.getEnd(), `tx('${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}', { ${params.map(([n, e]) => (n === e ? n : `${n}: ${e}`)).join(', ')} })`]);
    }
  };
  const table = (node, all) => ts.forEachChild(node, function each(x) {
    if (ts.isPropertyAssignment(x) && ts.isStringLiteral(x.initializer) && (all || FIELDS.has(x.name.getText(src)))) add(x.initializer.text);
    ts.forEachChild(x, each);
  });
  const visit = (n) => {
    if ((ts.isNewExpression(n) || ts.isCallExpression(n)) && n.arguments) {
      const name = calleeName(n.expression);
      if (ERRORS.has(name)) {
        const msg = name === 'ApiError' ? n.arguments[1] : n.arguments[0];
        if (msg) message(msg);
        // Field problems: `{ fields: { phone: 'Use a 10-digit…' } }`.
        for (const a of n.arguments) if (ts.isObjectLiteralExpression(a)) for (const p of a.properties) if (ts.isPropertyAssignment(p) && p.name.getText(src) === 'fields' && ts.isObjectLiteralExpression(p.initializer))
          for (const q of p.initializer.properties) if (ts.isPropertyAssignment(q)) message(q.initializer);
      } else if ((name === 'tx' || name === 'said') && n.arguments[0] && !ts.isTemplateExpression(n.arguments[0])) message(n.arguments[0]);
      // A table kept in code: localized([...]) reads its text fields, localizedLabels({...}) every value.
      else if ((name === 'localized' || name === 'localizedLabels') && n.arguments[0]) table(n.arguments[0], name === 'localizedLabels');
      else if (ZOD.has(name)) for (const a of n.arguments) {
        if (ts.isStringLiteral(a) && /\s/.test(a.text)) add(a.text);
        if (ts.isObjectLiteralExpression(a)) for (const p of a.properties) if (ts.isPropertyAssignment(p) && /^(message|error)$/.test(p.name.getText(src)) && ts.isStringLiteral(p.initializer)) add(p.initializer.text);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  if (fix && edits.length) {
    let out = code;
    for (const [s, e, r] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + r + out.slice(e);
    // tx comes from contracts (inside contracts, from its own i18n file).
    if (!/\btx\b[^;]*from '(@tangent\/contracts|\.\/i18n\.js)'/.test(out)) {
      const inContracts = f.includes(`${path.sep}contracts${path.sep}`);
      const from = inContracts ? './i18n.js' : '@tangent/contracts';
      const m = new RegExp(`^import \\{([^}]*)\\} from '${from.replace(/[./@]/g, (c) => `\\${c}`)}';`, 'm').exec(out);
      if (m && !/^import type/.test(m[0])) out = out.replace(m[0], `import {${m[1].replace(/,?\s*$/, '')}, tx } from '${from}';`);
      else { const imps = [...out.matchAll(/^import [^;]+;\r?\n/gm)]; const at = imps.length ? imps.at(-1).index + imps.at(-1)[0].length : 0; out = `${out.slice(0, at)}import { tx } from '${from}';\n${out.slice(at)}`; }
    }
    writeFileSync(f, out);
    rewritten += edits.length;
  }
}

const file = path.join(ROOT, 'packages/contracts/i18n/en.json');
const json = `${JSON.stringify(Object.fromEntries([...texts.keys()].sort().map((s) => [s, s])), null, 1)}\n`;
// The texts only the console shows (English for good): the console's Languages page counts a language without them.
const own = path.join(ROOT, 'packages/contracts/i18n/console-only.json');
const ownJson = `${JSON.stringify([...texts].filter(([, seen]) => !seen).map(([s]) => s).sort(), null, 1)}\n`;
// --check (CI): fail when the catalogue is out of date, instead of writing it.
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== json || (existsSync(own) ? readFileSync(own, 'utf8') : '') !== ownJson) { console.error('packages/contracts/i18n/en.json or console-only.json is out of date: run node tools/i18n-text.mjs'); process.exit(1); }
  // Hindi, Gujarati and Marathi are whole (packages/web-ui/src/rules.test.ts checks the admin's own text, test/i18n_assets_test.dart the app's).
  for (const lang of ['hi', 'gu', 'mr']) {
    const has = JSON.parse(readFileSync(path.join(ROOT, `packages/contracts/i18n/${lang}.json`), 'utf8'));
    const missing = [...texts].filter(([s, seen]) => seen && !has[s]).map(([s]) => s);
    if (missing.length) { console.error(`packages/contracts/i18n/${lang}.json lacks ${missing.length} text${missing.length === 1 ? '' : 's'} a school sees:\n  ${missing.join('\n  ')}`); process.exitCode = 1; }
  }
  // A count says its noun in a plural ({n, plural, one {# day} other {# days}}): a bare "{n} students" reads "1 students".
  const bare = [...texts.keys()].filter((s) => /\{n\} (?:[a-z]+ )?[a-z]+s\b/.test(s.replace(/\{n, plural,[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, '')));
  if (bare.length) { console.error(`Say these counts with a plural, as {n, plural, one {# day} other {# days}}:\n  ${bare.join('\n  ')}`); process.exitCode = 1; }
  if (process.exitCode) process.exit();
  console.log('The shared-text catalogue is up to date, and whole in Hindi, Gujarati and Marathi.');
  process.exit(0);
}
writeFileSync(file, json);
writeFileSync(own, ownJson);
console.log(`${texts.size} shared texts in packages/contracts/i18n/en.json${fix ? `; ${rewritten} server messages put in tx()` : ''}`);
