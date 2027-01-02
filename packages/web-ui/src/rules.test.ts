/// <reference types="node" />
// The design system's rules, checked over the admin's and console's source so they cannot drift back. Each failure names the
// part to use instead.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { COUNTRY_PACKS, SCREEN_ONLY, hueCss, messageArgs } from '@tangent/contracts';
import { SCENES, SCENE_CSS } from './empty/scenes';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? (['node_modules', 'dist'].includes(e.name) ? [] : walk(p)) : [p];
});
const rel = (p: string) => path.relative(root, p).replace(/\\/g, '/');
const apps = ['apps/admin/src', 'apps/console/src'].flatMap((d) => walk(path.join(root, d)));
const ui = walk(path.join(root, 'packages/web-ui/src'));
const tsx = apps.filter((f) => f.endsWith('.tsx'));
const allTsx = [...tsx, ...ui.filter((f) => f.endsWith('.tsx'))];
// hue.css and hue-parts.css are generated from the approved boards (tools/gen-hue.mjs, design/hue/build.mjs).
const css = [...apps, ...ui].filter((f) => f.endsWith('.css') && !/hue(-parts)?\.css$/.test(f));
const cache = new Map<string, string>();
const read = (f: string) => cache.get(f) ?? cache.set(f, readFileSync(f, 'utf8')).get(f)!;

/** Every line of these files that matches, as "file:line  text". */
function hits(files: string[], re: RegExp, keep: (line: string, file: string) => boolean = () => true): string[] {
  return files.flatMap((f) => read(f).split(/\r?\n/).flatMap((line, i) => (re.test(line) && keep(line, f) ? [`${rel(f)}:${i + 1}  ${line.trim().slice(0, 120)}`] : [])));
}

// Printed receipts and handouts, and a QR code to scan, are black on white whatever the theme; the logo keeps its own colours.
const fixed = (f: string) => /InvoicesPage|MovingInPage|TangentIcon|ColourPicker|Qr\.tsx|\.test\./.test(f);
// The token blocks in nest.css define the colours; the picker paints the colour space itself; masks only use alpha.
const definesColour = (line: string, f: string) => (/nest\.css$/.test(f) && /^(\.nest(\.dark)?\{)?--/.test(line.trim())) || /\bcpk/.test(line) || /mask/.test(line);
const comment = (line: string) => /^\s*(\/\/|\/\*|\*)/.test(line);

// The scales. The 404 pages' flip board (.nfa-) and illustrations are drawings, not type; font-size 0 hides text.
// Tangent Hue's scales, as the approved boards use them (design/hue/base.css).
const SIZES = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28, 30, 34, 38, 40, 44, 52, 56, 64, 72];
const WEIGHTS = [400, 500, 600, 650, 700, 800];
const RADII = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 22, 24, 28, 999];
const SPACE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48, 52, 56];
const art = (line: string) => /\.nfa-|\.il\b/.test(line);
/** Whether any pixel number in the captured values is off the scale (percentages and `auto` are layout, not scale values). */
const offScale = (line: string, re: RegExp, ok: (n: number) => boolean) => [...line.matchAll(re)].some((m) => [...m[1]!.matchAll(/(-?\d+(?:\.\d+)?)(px|%|em|rem|vh|vw|ch|s|ms)?/g)].some((x) => (x[2] ?? 'px') === 'px' && !ok(Math.abs(Number(x[1])))));

describe('the design system', { timeout: 30_000 }, () => {
  it('draws an icon for every page a module adds to the menu', () => {
    const icons = read(path.join(root, 'packages/web-ui/src/icons.ts'));
    const asked = [...read(path.join(root, 'packages/config-engine/src/modules.ts')).matchAll(/\bP\('[^']+', '[^']+', '(\w+)'/g)].map((m) => m[1]!);
    expect(asked.length).toBeGreaterThan(20);
    expect(asked.filter((i) => !new RegExp(`^\\s+${i}:`, 'm').test(icons))).toEqual([]);
  });

  it('has no browser widgets in the apps', () => {
    expect(hits(tsx, /\btype=["'{]?\s*["']?(date|time|month|color|number|checkbox|file|datetime-local|week|range)\b/, (l) => !/querySelector/.test(l)), 'use DateField, TimeField, MonthField, NumberField, ColourField, Checkbox or FilePick from @tangent/web-ui').toEqual([]);
    expect(hits(tsx, /<select\b/), 'use Select from @tangent/web-ui').toEqual([]);
  });

  it('writes nothing to the browser’s console', () => {
    // A school's records printed there stay on a shared office computer; the app's client once wrote them to the phone's log.
    const code = [...apps, ...ui, ...walk(path.join(root, 'packages/api-client/src'))].filter((f) => /\.tsx?$/.test(f));
    expect(hits(code, /\bconsole\s*\.\s*(log|info|debug|warn|error|dir|table|trace)\s*\(/, (l) => !comment(l)), 'report it with reportErrors, or say it on the page').toEqual([]);
  });

  it('shows tips with our tooltip, not the browser’s', () => {
    expect(hits(tsx, /<[a-z][a-z0-9]*\b(?:[^<>]|=>)*?\stitle=/), 'use data-tip="…" (the shared tooltip)').toEqual([]);
  });

  it('sets every digit in the figure face, each at its own width', () => {
    // Tabular figures give "1" the width of "0" and spaced numbers apart (₹71,662.50); a fixed box per rolling digit did the same.
    const every = [...apps, ...ui].filter((f) => /\.(css|tsx?)$/.test(f) && !/\.test\./.test(f));
    expect(hits(every, /tabular-nums|tnum|fontVariantNumeric/), 'leave figures proportional: the figure face sets digits at their own widths').toEqual([]);
    const nest = read(path.join(root, 'packages/web-ui/src/nest.css'));
    expect(/--fb:'Tangent figures',/.test(nest) && /--fd:'Tangent figures',/.test(nest), 'every font stack starts with the figure face, so every digit is set in it').toBe(true);
    expect(hits(css, /\.dg\{[^}]*width:/), 'a rolling digit sizes to its digit (Roll.tsx), never a fixed width').toEqual([]);
  });

  it('wraps a button’s label inside it when it cannot fit, never out of its card', () => {
    // A long label (a Hindi one on a phone) ran out of its card: a button keeps its height as a minimum and stays in its place.
    const every = [...css, path.join(root, 'packages/web-ui/src/hue-parts.css')];
    expect(hits(every, /\.btn(\.[\w-]+)*\{[^}]*(?<![-\w])(height:|white-space:nowrap)/), 'give a button min-height, and let its label wrap (nest.css .btn)').toEqual([]);
    for (const f of ['nest.css', 'hue-parts.css']) expect(/\.btn\{[^}]*max-width:100%/.test(read(path.join(root, 'packages/web-ui/src', f))), `${f}: a button is never wider than its place`).toBe(true);
  });

  it('takes the padding away only from the signed-in frame on a phone, never from a public page', () => {
    // `.nest{padding:0!important}` for the shell's phone layout also put the apply page, sign-in and forms against the window's edge.
    expect(hits(css, /(^|[\s,}])\.nest\s*\{[^}]*padding:\s*0/), 'scope it to the frame: .nest:has(>.fr)').toEqual([]);
  });

  it('wraps a list row with .row.wrap, so its text keeps a readable width', () => {
    // A row wrapped by hand let its text (.grow, no width of its own) shrink to a sliver while the buttons stayed beside it.
    expect(hits(allTsx, /className="row"[^>]*flexWrap/), 'write className="row wrap" (hue-parts.css)').toEqual([]);
  });

  it('lines controls up beside a field through the shared rows, never a row aligned by hand', () => {
    // A field's label and message move its box: only .fend and .frow keep the controls beside it level (charts' bars excepted).
    expect(hits(allTsx, /alignItems:\s*'(flex-)?end'/, (l) => !/className="fx"/.test(l)), 'put the row in className="fend" (or "frow" when a message shows under a field), blocks.css').toEqual([]);
  });

  it('keeps the last buttons of a row with two ends at its end when the row breaks', () => {
    // Justified by hand, the part that wrapped (Cancel and Save, a list's pages) started on the left, under what removes.
    expect(hits(allTsx, /justifyContent: 'space-between'[^}]*flexWrap: 'wrap'|flexWrap: 'wrap'[^}]*justifyContent: 'space-between'|className="[^"]*tgrow[^"]*" style=\{\{[^}]*space-between/), 'write className="tgrow ends" (blocks.css)').toEqual([]);
  });

  it('fits the dock’s open tab to its whole label in every language, never a fixed width that cuts it', () => {
    const dock = read(path.join(root, 'packages/web-ui/src/shell/shell.css'));
    const rule = (sel: string) => [...dock.matchAll(new RegExp(`${sel.replace(/[.]/g, '\\.')}\\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join(';');
    expect(rule('.nest .dock'), 'the dock sizes to its buttons (left:50% alone caps it at half the window)').toMatch(/width:max-content/);
    expect(rule('.nest .dock button.on'), 'the open tab grows with its label').not.toMatch(/(^|;)width:\d+px/);
    expect(rule('.nest .dock button.on span'), 'the label is never capped at a fixed width').not.toMatch(/max-width:\d+px/);
  });
  it('keeps an action a button and a hidden input hidden', () => {
    // A link that goes nowhere (href="#…" with preventDefault) is a button to a screen reader, and its 18px line is a poor target.
    expect(hits(allTsx, /<a[^>]*href="#/), 'use <button type="button" className="lnk">').toEqual([]);
    // A greeting asked "good evening, Dr." on a phone and read the hour in one country's zone: the name is `firstName(...)` and the hour `schoolMinutes()`.
    expect(hits(tsx, /[nN]ame\.split\(' '\)\[0\]|\+ 330/), 'use firstName(name) and schoolMinutes() from @tangent/contracts').toEqual([]);
    // `.fend>:not(…){display:flex}` once showed the browser's own "Choose file" beside our button: `hidden` must always win.
    expect(/\.nest \[hidden\]\{display:none!important\}/.test(read(path.join(root, 'packages/web-ui/src/blocks.css'))), 'blocks.css keeps `.nest [hidden]{display:none!important}`').toBe(true);
    // The review's second round: a password can be looked at wherever it is typed, and what is unsaved is named.
    expect(/type === 'password' && <button type="button" className="eye"/.test(read(path.join(root, 'packages/web-ui/src/forms.tsx'))), 'Field shows a Show/Hide button on a password').toBe(true);
    expect(/unsavedNames\(\)/.test(read(path.join(root, 'packages/web-ui/src/Dialog.tsx'))), 'the leave question names what is unsaved').toBe(true);
  });

  it('keeps an empty state to a heading that says it is empty, one short line and a picture without words', () => {
    // Invented names and amounts in the picture, over a paragraph, read as the school's own records (the owner, 31 December 2026).
    const picture = read(path.join(root, 'packages/web-ui/src/empty/EmptyState.tsx'));
    expect(picture, 'each text of the picture is drawn as a bar').toMatch(/bar\.className = 'wd'/);
    const long = Object.entries(SCENES).map(([k, html]) => [k, html.match(/class="ew[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? ''] as const).filter(([, p]) => !p || p.length > 60);
    expect(long, 'one line of at most 60 characters under the heading (the board in design/hue/src/Empty*.html)').toEqual([]);
    const words: Record<string, string> = Object.assign({}, ...['apps/admin', 'apps/console', 'packages/web-ui'].map((d) => JSON.parse(read(path.join(root, `${d}/src/i18n/en.json`)))));
    const notes = allTsx.flatMap((f) => [...read(f).matchAll(/<EmptyNote\b(?:[^>]|=>)*?\bbody=\{((?:[^{}]|\{[^{}]*\})*)\}/g)].flatMap((m) => [...m[1]!.matchAll(/'((?:admin|console|ui)\.[\w.]+)'/g)].map((k) => k[1]!)));
    expect(notes.length, 'the notes are found').toBeGreaterThan(100);
    expect([...new Set(notes)].filter((k) => (words[k] ?? '').length > 90).map((k) => `${k}: ${words[k]}`), 'a note says one short thing').toEqual([]);
  });

  it('never breaks a chip’s word apart (“Pa / id”): it wraps between words', () => {
    // overflow-wrap:anywhere lets a chip in a narrow row shrink below its own word; break-word keeps the word whole until it cannot fit at all.
    expect(hits(css, /\.chip\b[^{]*\{[^}]*overflow-wrap\s*:\s*anywhere/), 'use overflow-wrap:break-word on a chip').toEqual([]);
  });

  it('cuts no text with an ellipsis or a line clamp', () => {
    expect(hits([...css, ...allTsx], /text-overflow\s*:\s*ellipsis|textOverflow\s*:\s*["']ellipsis|line-clamp|lineClamp/i, (l) => !comment(l)), 'let the text wrap (overflow-wrap:anywhere)').toEqual([]);
  });

  it('styles a field only through its own class, never every input of a page or dialog', () => {
    // `.pg-school .dlg input{…}` drew a second box inside every Field of that page's dialogs: a page or container rule reaches
    // every field in it. Style a one-off input through a class of its own (`.typed input`), or use the shared fields.
    const broad = /(\.(dlg|mod|drw|card|pane|stack|two|grid|setr|fld|hb|nest)|\.pg-[\w-]+)\s+(input|label|textarea|select)(?![\w.#[-])/;
    expect(hits(css, broad, (l) => !comment(l)), 'give the input a class of its own, or use Field and its siblings').toEqual([]);
  });

  it('never hides a class a button wears', () => {
    // `.nest .ghost{display:none}`, left from an old empty-state placeholder, hid every `btn ghost` button (show, copy, lock, move).
    const worn = new Set(allTsx.flatMap((f) => [...read(f).matchAll(/className="btn ([\w -]+)"/g)].flatMap((m) => m[1]!.split(/\s+/))));
    const hidden = css.flatMap((f) => [...read(f).matchAll(/(?:^|[},])\s*(?:\.nest\s+)?\.([\w-]+)\s*\{[^}]*display\s*:\s*none/gm)]
      // A part shown only at some widths (`.mback`, phone only) is shown again by a media rule in the same file.
      .filter((m) => worn.has(m[1]!) && !new RegExp(String.raw`\.${m[1]}\s*\{[^}]*display\s*:\s*(?!none)`).test(read(f))).map((m) => `${rel(f)}  .${m[1]}`));
    expect(hidden, 'scope the rule to the part it hides (`.es .x`), never a bare class buttons share').toEqual([]);
  });

  it('shows an example in every text box', () => {
    // A box that is empty says what goes in it: a made-up value people recognise, from no one country (a phone, an email, a
    // date, a time and a number with limits show their own). An email, password or search box needs none of its own.
    const bare = allTsx.flatMap((f) => [...read(f).matchAll(/<(Field|AreaField)\b((?:=>|[^<>])*?)\/>/g)]
      .filter((m) => !/placeholder=|type="(email|password|search)"/.test(m[2]!))
      .map((m) => `${rel(f)}:${read(f).slice(0, m.index).split('\n').length}`));
    expect(bare, 'give the field a placeholder: an example of what goes in it').toEqual([]);
    // A number box shows its range ("1 to 30") when it has one; without a range it needs a typical value.
    const numbers = allTsx.flatMap((f) => [...read(f).matchAll(/<NumberField\b((?:=>|[^<>])*?)\/>/g)]
      .filter((m) => !/placeholder=|max=\{/.test(m[1]!) && !/min=\{(?!0\})/.test(m[1]!))
      .map((m) => `${rel(f)}:${read(f).slice(0, m.index).split('\n').length}`));
    expect(numbers, 'give the number field a placeholder, or the range it takes').toEqual([]);
  });

  it('asks before a button deletes, cancels or undoes', () => {
    // A button whose action removes or cancels something asks first: confirmFirst(...), or the button is itself the "Yes"
    // of a question already on screen (a dialog or an inline "Yes, remove" / "Keep" pair).
    const english = Object.assign({}, ...['apps/admin/src/i18n/en.json', 'apps/console/src/i18n/en.json'].map((f) => JSON.parse(read(path.join(root, f))) as Record<string, string>));
    const loss = /^(remove|delete|del|drop|cancel|revoke|erase|unroute|undo|end|discard)$/i;
    // The same, called straight on the API with no mutation in between.
    const direct = /onClick=\{\(\) => (?:void )?app\.api(?:\.\w+)*\.((?:remove|delete|drop|cancel|revoke|erase|end|discard)\w*)\(/;
    const unasked = tsx.flatMap((f) => [...read(f).matchAll(/<button\b((?:=>|[^<>])*?)>([\s\S]{0,200}?)<\/button>/g)].flatMap((m) => {
      const click = direct.exec(m[1]!) ?? /onClick=\{\(\) => (\w+)\.mutate\(/.exec(m[1]!);
      if (!click || !(direct.test(m[1]!) || loss.test(click[1]!))) return [];
      const words = [...m[2]!.matchAll(/\bt?r?\('([\w.]+)'/g)].map((x) => english[x[1]!] ?? '').join(' ');
      // The second step of a question: "Yes, remove", "Undo 12 rows", or a red button inside its own dialog.
      const before = read(f).slice(Math.max(0, m.index! - 1200), m.index);
      const inQuestion = /^Yes\b/.test(words) || /\bdngf?\b/.test(m[1]!) && /<Dialog\b/.test(before.slice(before.lastIndexOf('</Dialog>') + 1));
      return inQuestion ? [] : [`${rel(f)}:${read(f).slice(0, m.index).split('\n').length}  ${click[1]}`];
    }));
    expect(unasked, 'ask first with confirmFirst({ title, body, yes }, () => …) from @tangent/web-ui').toEqual([]);
  });

  it('takes a few sentences in a box that grows, never a one-line field', () => {
    // A one-line field scrolls what does not fit out of sight; a remark, a reason or a description wraps in an AreaField.
    // A link, or a key or code (spellCheck={false}), stays on one line.
    const prose = allTsx.flatMap((f) => [...read(f).matchAll(/<Field\b((?:=>|[^<>])*?)\/>/g)]
      .filter((m) => Number(/maxLength=\{(\d+)\}/.exec(m[1]!)?.[1] ?? 0) > 200 && !/type="url"|spellCheck=\{false\}/.test(m[1]!))
      .map((m) => `${rel(f)}:${read(f).slice(0, m.index).split('\n').length}`));
    expect(prose, 'use AreaField (rows={2} or more) for text longer than a line').toEqual([]);
  });

  it('makes a button with only an icon a square (ico), so a field beside it keeps its width', () => {
    const wide = allTsx.flatMap((f) => [...read(f).matchAll(/<button\b((?:=>|[^<>])*?)>\s*<Icon?\b(?:=>|[^<>])*\/>\s*<\/button>/g)]
      .filter((m) => /className=[{"`]+[^"`}]*\bbtn\b/.test(m[1]!) && !/\bico\b/.test(m[1]!)).map((m) => `${rel(f)}:${read(f).slice(0, m.index).split('\n').length}`));
    expect(wide, 'add ico to the button: className="btn sm ico"').toEqual([]);
  });

  it('opens a table row with rowbtn, never a bare button that keeps the browser’s own border', () => {
    const bare = allTsx.flatMap((f) => [...read(f).matchAll(/<button\b(?:=>|[^<>])*?className=[{"`]+(?:grd|mkr|kv)\b/g)].map((m) => `${rel(f)}:${read(f).slice(0, m.index).split('\n').length}`));
    expect(bare, 'put the row in <button className="rowbtn"><div className="grd rw">').toEqual([]);
  });

  it('lets every row an editor adds be taken out again', () => {
    // An editor that appends a row (a step, a stop, a leave type) also drops one, in the same component or setting kind; a
    // row that records may already use is retired instead, and one added since the last save is removed (settings.tsx).
    const stuck = allTsx.flatMap((f) => read(f).split(/\n(?=(?:export )?function |\s{4}case ')/).flatMap((chunk) =>
      /^(?!\s*return\b).*\[\.\.\.[\w.]+, \{/m.test(chunk) && !/\.filter\(\([^)]*\) => [^)]*!==/.test(chunk)
        ? [`${rel(f)}:${read(f).indexOf(chunk) === -1 ? '?' : read(f).slice(0, read(f).indexOf(chunk)).split('\n').length}  ${chunk.trim().split('\n')[0]!.slice(0, 80)}`]
        : []));
    expect(stuck, 'give each row a Remove (or Retire, for a row records point to) beside its Add').toEqual([]);
  });

  it('has one shell per app, mounted by its signed-in layout', () => {
    expect(hits(tsx, /<Shell\b|useChrome\(/, (_, f) => !/app[\\/](Layout|useChrome)\.tsx$/.test(f)), 'render pages in PageScope; read the shell with useShellChrome()').toEqual([]);
  });

  // A picture that moved read as a page still loading (the owner, January 2027).
  it('draws every empty state as a still picture', () => {
    const drawn = { scenes: SCENE_CSS, ...Object.fromEntries(['empty.css', 'illustrations/illustrations.css'].map((f) => [f, read(path.join(root, 'packages/web-ui/src', f))])) };
    expect(Object.entries(drawn).filter(([, text]) => /@keyframes|\banimation\s*:|\btransition\s*:[^;}]*transform/.test(text)).map(([name]) => name), 'an empty state never moves').toEqual([]);
    expect(Object.entries(SCENES).filter(([, html]) => /class="[^"]*\b(k[1-6]|n[1-6]|o[1-6]|out)\b/.test(html)).map(([name]) => name), 'a scene is one finished picture: no beats, and nothing that another part replaces').toEqual([]);
  });

  it('gives every empty list, tab and card an empty state, never a bare line of text', () => {
    // A block of plain text that says there is nothing ("No bookings", "Nobody is overdue") is an empty state drawn by hand:
    // use <EmptyState scene> for a page or tab, <EmptyNote> inside a card, <EmptyCard> for a card of its own.
    const english = Object.assign({}, ...['apps/admin/src/i18n/en.json', 'apps/console/src/i18n/en.json', 'packages/web-ui/src/i18n/en.json']
      .map((f) => JSON.parse(read(path.join(root, f))) as Record<string, string>));
    const none = new Set(Object.keys(english).filter((k) => /^(No |Nothing|Nobody)/.test(english[k]!)));
    const bare = /<(p|div)\b[^>]*className="(help|t2)"[^>]*>\{t?r?\('([\w.]+)'\)\}<\/\1>/g;
    expect(hits(tsx, /<(p|div)\b/, (line) => /\.length|[?:]\s*<|&&\s*</.test(line) && [...line.matchAll(bare)].some((m) => none.has(m[3]!))), 'use EmptyState, EmptyNote or EmptyCard').toEqual([]);
    // Whatever its words, a line of help text shown because a list is empty is an empty state drawn by hand.
    const emptyBranch = /(\.length (===|==) 0|!!?[\w.?]+\.length)\s*(&&|\?)\s*<(p|div|span|small)\b[^>]*className="(help|t2)"/;
    expect(hits(tsx, /\.length/, (line) => emptyBranch.test(line) && !/!!/.test(line.match(emptyBranch)![0])), 'an empty list gets EmptyState, EmptyNote or EmptyCard').toEqual([]);
    // A tab that is nothing but a note in a card (it did not load, there is nothing to set) is an empty tab drawn small.
    expect(hits(tsx, /return <Card\b[^>]*><EmptyNote\b/), 'a page or tab with nothing else in it is an EmptyCard or EmptyState').toEqual([]);
  });

  it('says so where a class is waited for and there is none', () => {
    // What is asked for by class is never asked without one: in a school with no classes yet, or whose classes did not load, its place stayed bars for ever.
    const blind = allTsx.filter((f) => { const s = read(f), as = /const (\w+) = useClassFilter\(\)/.exec(s)?.[1];
      return /= useClassFilter\(\)/.test(s) && !(as ? s.includes(`${as}.error`) && s.includes(`${as}.loading`) : /const \{(?=[^}]*\bloading\b)[^}]*\berror\b[^}]*\} = useClassFilter\(\)/.test(s)); });
    expect(blind).toEqual([]);
  });

  it('says a list is empty only once its data has come', () => {
    // `q.data ?? []` is empty while it loads too, and when it failed: "No times yet" stood where a day full of times was coming, and
    // "Nothing differs" where the comparison had not come at all. A page that waits with isLoading says what went wrong as well.
    const early = allTsx.flatMap((f) => {
      const list = new Map<string, string>(), made = new Map<string, string>(), waited = new Set<string>(), spun = new Set<string>(), failed = new Set<string>(), out: string[] = [];
      const lines = read(f).split(/\r?\n/);
      lines.forEach((l, i) => {
        if (/^(export )?(default )?(async )?function \w|^(export )?const \w+ = (\(|memo)/.test(l)) for (const m of [list, made, waited, spun, failed]) m.clear();
        const [, name, as] = /^\s*const \[?(\w+)[^=]*= (.*)$/.exec(l) ?? [];
        if (name) made.set(name, as!);
        for (const m of l.matchAll(/(\w+) = (?:useMemo\(\(\) => )?\(?(\w+)\.data\b/g)) list.set(m[1]!, m[2]!);
        // …or what a function makes of it: `const sent = usageFor(usage.data ?? [])`
        for (const m of l.matchAll(/const \[?(\w+)[^=]* = \w+\([^=;]*?\b(\w+)\.data \?\? (?:\[\]|\{\})/g)) list.set(m[1]!, m[2]!);
        const of = name && !list.has(name) && [...list.keys()].find((k) => new RegExp(`\\b${k}\\b`).test(as!));
        if (of) list.set(name, list.get(of)!);
        // (a page that waits for the open tab's query waits for each it may be: `const q = tab === 'bill' ? bill : day`)
        const mark = (into: Set<string>, at: RegExp) => { for (const m of l.matchAll(at)) for (const q of m.slice(1).join(' ').match(/\w+/g) ?? []) for (const w of [q, ...(made.get(q)?.match(/\w+/g) ?? [])]) into.add(w); };
        mark(waited, /<NotYet q=\{([^}]*)|^\s*\{(\w+) && \($|!(\w+)\.data\b|\b(\w+)\.(?:data (?:\?[^?]|&&)|isSuccess)/g);
        mark(spun, /loading=\{([^}]*)|\b(\w+)\.(?:isPending|isLoading|isFetched)/g);
        mark(failed, /\b(\w+)\.(?:isError|error)\b/g);
        const empty = /(?<![.\w])(\w+)(?:\??\.\w+)*?\??\.length(?: === 0)?(?: && [^?<]{1,60}?)? (?:\?|&&) ?\(?(?:<div[^>]*>)?<Empty(?:Note|State|Card)/.exec(l)?.[1];
        const q = empty ? list.get(empty) : /!\((\w+)\.data \?\? \[\]\)\.length (?:\?|&&) ?\(?(?:<div[^>]*>)?<Empty/.exec(l)?.[1] ?? (/: <Empty/.test(l + (lines[i + 1] ?? '')) ? /\b(\w+)\.data\?\.(?:\w+\.)*length \?/.exec(l)?.[1] : undefined);
        const unsure = (x?: string) => !!x && !waited.has(x) && !(spun.has(x) && failed.has(x));
        if (unsure(q)) out.push(`${rel(f)}:${i + 1}  ${empty ?? q} ← ${q}`);
        // …or the part it is handed to: that one cannot tell "none" from "not yet".
        for (const m of l.matchAll(/ (\w+)=\{(?:\w+\.)?(\w+)\??\.data \?\? \[\]\}/g)) if (unsure(m[2])) out.push(`${rel(f)}:${i + 1}  ${m[1]}= ← ${m[2]}`);
      });
      return out;
    });
    expect(early, 'write !q.data ? <NotYet q={q} /> : !rows.length ? <EmptyNote … /> : …, or give the page its loading').toEqual([]);
  });

  it('never shows a 0 for a count that has not come', () => {
    // "0 families", "of 0" and "0 sent" stood over lists that were still loading, or had failed, and read as the school's own figures.
    const guesses = allTsx.flatMap((f) => {
      const src = read(f), data = new Set([...src.matchAll(/const (\w+) = \w+\.data\b(?!\?)/g)].map((m) => m[1]!));
      return [...src.matchAll(/(?:>\{|\bn: |\bcount: |\b(?:fmtNumber|fmtMoney|money)\()(?:\(\w+\.data \?\? \[\]\)\.length|(?:(\w+)\.data|(\w+))\?\.[\w.?]+ \?\? 0)/g)]
        .filter((m) => !m[2] || data.has(m[2])).map((m) => `${rel(f)}:${src.slice(0, m.index).split('\n').length}  ${m[0]}`);
    });
    expect(guesses, 'show the count only with its data: q.data && <span className="chip">{q.data.length}</span>, or a dash').toEqual([]);
  });

  it('keeps what a page shows when asking for it again fails', () => {
    // Every query on screen is asked for again after any change, and on coming back to the tab. With the server restarting that fails, and
    // a page that tested `isError` alone swapped all it showed, and what was being typed in it, for "That didn't load".
    const drops = allTsx.flatMap((f) => {
      const src = read(f), asked = new Set([...src.matchAll(/const (\w+) = useQuery\b/g)].map((m) => m[1]!));
      return [...src.matchAll(/(?<!!)\b(\w+)\.isError\b(?! && !)/g)].filter((m) => asked.has(m[1]!)).map((m) => `${rel(f)}:${src.slice(0, m.index).split('\n').length}  ${m[1]}`);
    });
    expect(drops, 'write q.isError && !q.data, or !q.data ? <NotYet q={q} /> : … for a list inside a page').toEqual([]);
  });

  it('says what went wrong where something was to load', () => {
    // A query that failed has stopped loading: its skeleton shimmered for ever, or the page went on as if the answer were "none" (the fee
    // dialog opened with no bills to tick, and the money would have been kept as an advance).
    const hung = allTsx.flatMap((f) => {
      let line = 1;
      return read(f).split(/\n(?=(?:export )?(?:default )?(?:async )?function \w|(?:export )?const \w+ = (?:\(|memo))/).flatMap((part) => {
        const from = line;
        line += part.split('\n').length;
        // (a form a family opens works without the school's name and logo: only `brand` may fail quietly)
        return [...part.matchAll(/const (\w+) = useQuery\b/g)].filter(([, q]) => q !== 'brand').filter(([, q]) => {
          const it = [`${q}\\.data`, ...[...part.matchAll(new RegExp(`\\b(\\w+) = ${q}\\.data;`, 'g'))].map((m) => m[1])].join('|');
          return new RegExp(`\\b${q}\\.(isLoading|isPending)\\b|!(${it})\\b.*(<Skeleton|className="skc)|!\\(${q}\\.data\\?\\.\\w+ \\?\\? \\[\\]\\)\\.length`).test(part)
            && !new RegExp(`\\b${q}\\.(isError|error)\\b|\\bq=\\{[^}]*\\b${q}\\b|\\[[^\\]]*\\b${q}\\b[^\\]]*\\]\\.find\\(\\(\\w+\\) => \\w+\\.isError`).test(part);
        }).map((m) => `${rel(f)}:${from + part.slice(0, m.index).split('\n').length - 1}  ${m[1]}`);
      });
    });
    expect(hung, 'write !q.data ? <NotYet q={q} /> : …, or give the page its error').toEqual([]);
  });

  it('keeps a place for what is loading, never the word “Loading…” in it', () => {
    // A line of text in a list's place says nothing of what comes and jumps when it does; the skeleton stands where the rows will.
    const words: Record<string, string> = Object.assign({}, ...['apps/admin', 'apps/console', 'packages/web-ui'].map((d) => JSON.parse(read(path.join(root, `${d}/src/i18n/en.json`)))));
    const said = Object.entries(words).filter(([k, v]) => /^Loading\b/.test(v) && !hits(allTsx, new RegExp(`aria-label=\\{\\w+\\('${k.replaceAll('.', '\\.')}'\\)`)).length).map(([k]) => k);
    expect(said, 'draw <NotYet q={q} /> (or a Skeleton) where the list will stand').toEqual([]);
  });

  it('spins a button only while it works, never because the form is not filled in yet', () => {
    expect(hits(tsx, /<DialogActions/, (line) => /busy=\{[^}]*\|\| !/.test(line)), 'pass what is missing as ready={…}').toEqual([]);
  });

  it('says what is wrong under the field that is wrong', () => {
    expect(hits(tsx, /\w+\._ &&/), 'end the form with <FormError err={err} />').toEqual([]);
    expect(hits(tsx, /Object\.values\([\w.?]*fields[^)]*\)\[0\]/), 'keep every field’s message: setErr(problem(e))').toEqual([]);
  });

  // A change that fails silently looks done until the page reloads (the dashboard's Review showed done; the leave stayed waiting).
  it('says when a change did not go through', () => {
    const silent = allTsx.flatMap((f) => [...read(f).matchAll(/const (\w+) = useMutation\(/g)].flatMap((m) => {
      const src = read(f);
      let depth = 0, end = m.index + m[0].length - 1;
      for (; end < src.length; end++) { if (src[end] === '(') depth++; else if (src[end] === ')' && !--depth) break; }
      const shown = /onError/.test(src.slice(m.index, end)) || new RegExp(`\\b${m[1]}\\.(error|isError|mutateAsync)\\b`).test(src);
      return shown ? [] : [`${rel(f)}:${src.slice(0, m.index).split('\n').length}  ${m[1]}`];
    }));
    expect(silent, 'give the mutation an onError that says what went wrong (and puts back what it showed early), or show its .error').toEqual([]);
  });

  // A row marked done only in the page comes back after a reload (the dashboard's Remind): done is the server's state too.
  it('keeps a row done after a reload', () => {
    expect(hits(allTsx, /(?<!status !== 'pending' \|\| !!)\bdone\[\w+\.id\]/), "read done from the server (n.status !== 'pending' || !!done[n.id]) and keep what was pressed there").toEqual([]);
  });

  it('keeps the value of every row in the same place', () => {
    expect(hits(allTsx, /className="kv[^"]*" style=\{\{[^}]*flexWrap/), 'a .kv that wraps drops its value in some rows only: use className="kv stk"').toEqual([]);
  });

  it('builds overlays from the shared parts', () => {
    expect(hits(tsx, /className=\{?["'`](scrim|mod|toast|popm|sxp|pvr)\b/), 'use Dialog, SearchDialog, ToastSlot, Menu or Pop from @tangent/web-ui').toEqual([]);
    expect(hits(allTsx.filter((f) => !/Toast\.tsx$/.test(f)), /setToast\(/), 'time toasts with useToast() from @tangent/web-ui').toEqual([]);
  });

  it('times every motion with the tokens', () => {
    // The duration is the first time in each part of a transition or animation (a second one is a delay). Endless loops
    // (spinners, shimmer, floats) and the reduced-motion rules keep theirs.
    const durations = (line: string) => !/1ms!important/.test(line) && [...line.matchAll(/\b(?:transition|animation)(?:-duration)?\s*:\s*['"`]?([^;}'"`]*)/g)]
      .some((m) => !/infinite/.test(m[1]!) && m[1]!.split(',').some((part) => !(part.match(/var\(--t\d\)|\d*\.?\d+m?s\b/)?.[0] ?? 'var').startsWith('var')));
    expect(hits(css, /./, durations), 'use var(--t1), var(--t2) or var(--t3)').toEqual([]);
    expect(hits(tsx, /\b(transition|animation)\s*:/, durations), 'use var(--t1), var(--t2) or var(--t3)').toEqual([]);
    expect(hits([...css, ...tsx], /var\(--sp\)/), 'the overshoot curve is gone: use var(--e)').toEqual([]);
  });

  it('moves things on one curve and fades them on the other', () => {
    // A transition that names no curve runs on the browser's `ease`. What moves or changes size runs on var(--e), which settles
    // softly; what only fades or changes colour runs on var(--es): on --e it is nearly done in its first frames and looks like
    // no transition at all (the December 2026 "there are no animations" report).
    const parts = (line: string) => [...line.matchAll(/\btransition\s*:\s*['"`]?([^;}'"`]*)/g)].flatMap((m) => m[1]!.split(/,(?![^(]*\))/)).filter((p) => /var\(--t\d\)/.test(p));
    expect(hits([...css, ...tsx], /\btransition\s*:/, (line) => parts(line).some((p) => !/var\(--es?\)|linear|cubic-bezier|steps\(/.test(p))), 'add var(--e) (moves) or var(--es) (fades) after the duration').toEqual([]);
    expect(hits([...css, ...tsx], /\btransition\s*:/, (line) => parts(line).some((p) => /^\s*(opacity|color|background(-color)?|border-color|box-shadow|fill|stroke)\s/.test(p) && /var\(--e\)/.test(p))), 'a fade or a colour runs on var(--es)').toEqual([]);
    expect(hits([...css, ...tsx], /var\(--ei\)|--ei\s*:/), 'the ease-in curve is gone: use var(--es)').toEqual([]);
  });

  it('keeps the fixes of the December 2026 motion audit', () => {
    // the tab pill is drawn where it belongs on load and glides only after (it used to grow from nothing on every page)
    expect(read(path.join(root, 'packages/web-ui/src/Segmented.tsx')), 'Segmented: the knob must not animate on first paint').toMatch(/glide \? undefined : 'none'/);
    // a lone KPI tile inside a board (Cockpit, Health) has no divider line: only a row of them (.kpis) shares one
    expect(read(path.join(root, 'packages/web-ui/src/blocks.css')), 'a .kpi outside .kpis has no divider').toContain('.nest .hb :not(.kpis)>.kpi{border:0}');
    // a decided approval folds its row away instead of vanishing
    expect(read(path.join(root, 'apps/admin/src/pages/approvals/ApprovalList.tsx')), 'Approvals fold a decided row away').toContain('foldAway(');
  });

  it('defines each keyframe once', () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const f of css) for (const m of read(f).matchAll(/@keyframes\s+([\w-]+)/g)) {
      if (seen.has(m[1]!)) twice.push(`${m[1]} in ${rel(f)} and ${seen.get(m[1]!)}`); else seen.set(m[1]!, rel(f));
    }
    expect(twice, 'keep one definition (shared ones live in packages/web-ui)').toEqual([]);
  });

  it('keeps the page behind a print window in its theme', () => {
    // The dark theme's rules hold on the screen only (SCREEN_ONLY), so paper is light without touching the page: taking `.dark`
    // off the page at `beforeprint` turned the whole admin light behind the print window.
    const outsideScreenOnly = (src: string) => {
      let out = '';
      for (let i = 0; i < src.length;) {
        const at = src.indexOf(SCREEN_ONLY, i);
        if (at < 0) { out += src.slice(i); break; }
        out += src.slice(i, at);
        let depth = 0, j = src.indexOf('{', at);
        for (; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) break; }
        i = j + 1;
      }
      return out;
    };
    const sheets = [...apps, ...ui].filter((f) => f.endsWith('.css')).map((f) => [rel(f), read(f)] as const);
    const darkOutside = [...sheets, ['hueCss()', hueCss(200)] as const].filter(([, s]) => /\.dark\b[^{}]*\{/.test(outsideScreenOnly(s.replace(/\/\*[\s\S]*?\*\//g, '')))).map(([f]) => f);
    expect(darkOutside, `put the dark theme's rules inside ${SCREEN_ONLY}{…}`).toEqual([]);
    expect(hits([...apps, ...ui].filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)), /beforeprint|classList\.(remove|toggle)\(\s*['"]dark/),
      'never change the page to print: the stylesheets already print light').toEqual([]);
  });

  it('takes every colour from a token', () => {
    const raw = /#[0-9a-fA-F]{3,8}\b(?![\w-])|\b(rgba?|hsla?)\(|(?<![\w-])(white|black)(?![\w-])/;
    expect(hits([...css, ...allTsx].filter((f) => !fixed(f)), raw, (line, f) => !comment(line) && !definesColour(line, f) && !/white-space/.test(line)),
      'use a colour token (var(--ink), var(--on-deep), color-mix(in srgb,var(--on-deep) 14%,transparent)…); the console can change every token').toEqual([]);
    expect(hits([...css, ...allTsx], /var\(--(b|bS|r|rS|rF|sbg)\)|\.btn\.v\b|\bbtn v\b/), 'retired: use --v, --vS, --c, --cS, --cF, --frame; the blue button is gone (btn pri)').toEqual([]);
  });

  it('uses only tokens a stylesheet defines', () => {
    // A board's own token (var(--ft)) or a retired one silently falls back to nothing: the font or colour is simply lost.
    const sources = [...apps, ...ui].filter((f) => /\.(css|tsx?)$/.test(f) && !/\.test\.|scenes\.ts$/.test(f));
    const defined = new Set([...sources.map(read), SCENE_CSS].flatMap((s) => [...s.matchAll(/(--[\w-]+)\s*['"`]?\s*:|setProperty\(\s*['"`](--[\w-]+)|['"`](--[\w-]+)['"`]\s*[,\]]/g)].map((m) => m[1] ?? m[2] ?? m[3]!)));
    // A token with a fallback (var(--x, …)) or built from a name (var(--sp-${c}-cs)) is not a fixed name to check.
    expect(hits(sources, /var\(--/, (line) => [...line.matchAll(/var\((--[\w-]+?)(-?\$\{|\s*,|\))/g)].some((m) => m[2] === ')' && !defined.has(m[1]!))),
      'every var(--token) a page uses is defined in a stylesheet (hue.css, hue-parts.css, nest.css…, the empty pictures’ own): use var(--fb), var(--s2), var(--bad-i)…').toEqual([]);
  });

  it('names every kind of background work on the console’s Health page', () => {
    const kinds = [...read(path.join(root, 'packages/db/src/queue.ts')).match(/JOB_KINDS = \[([^\]]+)\]/)![1]!.matchAll(/'([\w.]+)'/g)].map((m) => m[1]!);
    const page = read(path.join(root, 'apps/console/src/pages/health/HealthPage.tsx'));
    expect(kinds.filter((k) => !page.includes(`'${k}': tr(`)), 'give each job kind in JOB_KINDS a name in JOB_LABELS, or Health shows its code name').toEqual([]);
  });

  const files = [...css, ...allTsx].filter((f) => !fixed(f));

  it('sets type from the scale', () => {
    const size = /(?:\bfont\s*:\s*['"`]?[1-9]00\s+|font-size\s*:\s*|fontSize\s*:\s*['"`]?)(\d+(?:\.\d+)?)/g;
    expect(hits(files, /font/i, (l) => !art(l) && [...l.matchAll(size)].some((m) => Number(m[1]) !== 0 && !SIZES.includes(Number(m[1])))), `font sizes are ${SIZES.join(', ')} px`).toEqual([]);
    const weight = /(?:\bfont\s*:\s*['"`]?|font-weight\s*:\s*|fontWeight\s*:\s*['"`]?)([1-9]00)\b/g;
    // A @font-face declares the weights its file covers, not a weight in use.
    expect(hits(files, /font/i, (l) => !/@font-face/.test(l) && [...l.matchAll(weight)].some((m) => !WEIGHTS.includes(Number(m[1])))), `font weights are ${WEIGHTS.join(', ')}`).toEqual([]);
  });

  it('rounds corners from the scale', () => {
    const radius = /(?:border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:\s*|border(?:Top|Bottom)?(?:Left|Right)?Radius\s*:\s*)['"`]?([^;}'"`,\n]+)/g;
    expect(hits(files, /adius/, (l) => !art(l) && offScale(l, radius, (n) => RADII.includes(n))), `radii are ${RADII.join(', ')} px or 50%`).toEqual([]);
  });

  it('spaces things from the scale', () => {
    const space = /(?:(?<![\w-])(?:padding|margin)(?:-(?:top|right|bottom|left|inline|block))?\s*:\s*|(?<![\w-])(?:row-|column-)?gap\s*:\s*|\b(?:padding|margin)(?:Top|Right|Bottom|Left|Inline|Block)?\s*:\s*|\b(?:row|column)?[gG]ap\s*:\s*)['"`]?([^;}'"`,\n]+)/g;
    expect(hits(files, /padding|margin|gap/i, (l) => !art(l) && offScale(l, space, (n) => n > 56 || SPACE.includes(n))), `spacing up to 56 px is ${SPACE.join(', ')}`).toEqual([]);
  });
});

// The console is for Tangent's own people, who read it in English: it has one catalogue, never asks for a language, and is
// no surface on the Languages page. An agent adding a language to it brings back what the owner removed (12 December 2026).
describe('the languages a pack offers', () => {
  // A school starts with its pack's languages: one half translated would show its families half the app in English.
  it('are whole on every surface a school reads', () => {
    const json = (dir: string, lang: string): Record<string, string> => { try { return JSON.parse(read(path.join(root, dir, `${lang}.json`))); } catch { return {}; } };
    const consoleOnly = new Set(JSON.parse(read(path.join(root, 'packages/contracts/i18n/console-only.json'))) as string[]);
    const surfaces = ['apps/admin/src/i18n', 'packages/web-ui/src/i18n', 'packages/contracts/i18n', 'assets/i18n'];
    const thin = Object.entries(COUNTRY_PACKS).flatMap(([country, pack]) => ((pack['app.languages'] ?? []) as string[]).filter((l) => l !== 'en').flatMap((lang) => surfaces.flatMap((dir) => {
      const en = Object.keys(json(dir, 'en')).filter((k) => !consoleOnly.has(k)), has = json(dir, lang);
      const missing = en.filter((k) => !has[k]?.trim()).length;
      return missing ? [`${country} offers ${lang}: ${dir} lacks ${missing} of ${en.length}`] : [];
    })));
    expect(thin, 'a pack offers only a whole language; the console can still offer a partial one, marked').toEqual([]);
  });
});

describe('what the browser keeps', () => {
  // The admin's menu came from its last visit whatever language that was in: a Hindi menu on an English page.
  it('holds the server’s words by language, in one place', () => {
    const kept = hits(apps, /\b(local|session)Storage\b/, (_, f) => !/app[\\/]client\.ts$|LoginRoute\.tsx$/.test(f));
    expect(kept, 'keep it in app/client.ts, by language (keptShell)').toEqual([]);
    expect(read(path.join(root, 'apps/admin/src/app/client.ts'))).toMatch(/shellKey = .*\$\{textLang\(\)\}/);
  });
});

describe('the console in English only', () => {
  const consoleSrc = apps.filter((f) => /[\\/]apps[\\/]console[\\/]/.test(f));

  it('ships one catalogue, English', () => {
    expect(readdirSync(path.join(root, 'apps/console/src/i18n')).filter((f) => f !== 'en.json'), 'the console is English only: delete the file, do not translate it').toEqual([]);
  });

  it('starts in English and never offers another language', () => {
    expect(read(path.join(root, 'apps/console/src/main.tsx')), 'apps/console/src/main.tsx passes englishOnly: true to configureLanguages').toMatch(/configureLanguages\(\{[^}]*englishOnly: true/);
    const pickers = consoleSrc.flatMap((f) => [...read(f).matchAll(/\b(LanguageField|chooseLanguage|startLanguage|useLanguage|setLanguage|catalogueLanguages)\b/g)].map((m) => `${rel(f)}  ${m[1]}`));
    expect(pickers, 'the console reads English only: no language picker, no saved language').toEqual([]);
  });

  it('is not a surface the Languages page translates or the API serves', () => {
    const contracts = read(path.join(root, 'packages/contracts/src/console.ts'));
    const surfaces = contracts.match(/I18N_SURFACES = \[([^\]]*)\]/)?.[1] ?? '';
    expect(surfaces, 'I18N_SURFACES in packages/contracts/src/console.ts').not.toMatch(/'console'/);
    const served = read(path.join(root, 'packages/tenancy/src/index.ts')).match(/export const SURFACES = \{([^}]*)\}/)?.[1] ?? '';
    expect(served, 'SURFACES in packages/tenancy/src/index.ts').not.toMatch(/\bconsole:/);
  });
});

// The kind of school is a set of starting values, never a question the code asks (docs/preschool-plan.md §3): a school may change
// every one of them, so a page or a service reads the setting, the module or the feature itself.
describe('the kind of school', () => {
  it('is read only where a new school is set up and where its starter packs are compared', () => {
    const allowed = [/^packages\/contracts\/src\/(school-types|console|index)\.ts$/, /^packages\/db\/src\/(seed|registry)\//, /^packages\/api-client\/src\/console\.ts$/,
      /^apps\/console-api\/src\/((policy|wizard|schools|config|console\.module)\.ts$|provisioning\/)/, /^apps\/console\/src\/pages\/(onboarding|blueprints|school)\//];
    const code = ['apps', 'packages', 'lib'].flatMap((d) => walk(path.join(root, d))).filter((f) => /\.(tsx?|dart)$/.test(f) && !/\.(test|d)\.tsx?$/.test(f)).map((f) => ({ f, at: rel(f) }));
    const asks = code.filter(({ f, at }) => !/\/test\//.test(at) && !allowed.some((a) => a.test(at)) && /\bschool_?[tT]ypes?\b|\bSCHOOL_TYPES\b|\bschoolTypeOf\b|[iI]s_?[pP]reschool/.test(read(f)));
    expect(asks.map((x) => x.at), 'read the setting, module or feature the kind of school sets, not the kind').toEqual([]);
  });
});

// Any language (docs/one-shot-plan.md §3.5): every word a person reads comes from a catalogue (tools/i18n-extract.mjs moves new text).
describe('every word in a language catalogue', () => {
  const catalogues = ['apps/admin/src/i18n', 'apps/console/src/i18n', 'packages/web-ui/src/i18n'];
  const en: Record<string, string> = Object.assign({}, ...catalogues.map((d) => JSON.parse(read(path.join(root, d, 'en.json'))) as Record<string, string>));
  const code = [...apps, ...ui].filter((f) => /\.tsx?$/.test(f) && !/\.test\.|[\\/]i18n[\\/]/.test(f));

  it('uses only keys that English has', () => {
    const missing = code.flatMap((f) => [...read(f).matchAll(/\btr?\('([a-z]+\.[\w.]+)'/g)].filter((m) => !(m[1]! in en)).map((m) => `${rel(f)}  ${m[1]}`));
    expect(missing, 'add the key to the area’s i18n/en.json (or run node tools/i18n-extract.mjs)').toEqual([]);
  });

  it('is whole in Hindi and Gujarati, keeps every {value} and leaves out what English dropped', () => {
    const wrong = catalogues.flatMap((d) => readdirSync(path.join(root, d)).filter((f) => /^[a-z]+.json$/.test(f) && f !== 'en.json').flatMap((f) => {
      const [own, english] = [f, 'en.json'].map((x) => JSON.parse(read(path.join(root, d, x))) as Record<string, string>) as [Record<string, string>, Record<string, string>];
      const whole = /^(hi|gu).json$/.test(f) && !d.includes('console') ? Object.keys(english).filter((k) => !own[k]?.trim()).map((k) => `${d}/${f} lacks ${k}`) : [];
      return [...whole, ...Object.keys(own).filter((k) => !(k in english)).map((k) => `${d}/${f} still has ${k}`),
        ...Object.keys(own).filter((k) => k in english && String(messageArgs(own[k]!)) !== String(messageArgs(english[k]!))).map((k) => `${d}/${f} changed the values of ${k}`)];
    }));
    expect(wrong, 'translate it in everyday words (the voice is in AGENTS.md; the console is in English)').toEqual([]);
  });

  it('writes no text straight into a page', () => {
    const shown = /^(label|title|sub|placeholder|hint|help|aria-label|alt|data-tip|note|empty|emptyTitle|emptyBody|desc|description|caption|heading)$/;
    const found = code.filter((f) => f.endsWith('.tsx')).flatMap((f) => {
      const src = ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const out: string[] = [];
      const at = (n: ts.Node, text: string) => out.push(`${rel(f)}:${src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1}  ${text.trim().slice(0, 60)}`);
      const visit = (n: ts.Node): void => {
        // Entities (&nbsp;), and examples that are codes rather than words (greenfield, eu-west-2, #2F5BD3, ISBN), are not text.
        const words = (x: string) => /[A-Za-z]{2,}/.test(x.replace(/&\w+;/g, '')) && !/^\s*([a-z0-9.-]+|[A-Z0-9]{2,6}|#.*)\s*$/.test(x);
        if (ts.isJsxText(n) && words(n.text)) at(n, n.text);
        else if (ts.isJsxAttribute(n) && n.initializer && ts.isStringLiteral(n.initializer) && shown.test(n.name.getText(src)) && words(n.initializer.text)) at(n, n.initializer.text);
        ts.forEachChild(n, visit);
      };
      visit(src);
      return out;
    });
    expect(found, 'put the words in the area’s i18n/en.json and show t(\'area.key\') (node tools/i18n-extract.mjs does it)').toEqual([]);
  });

  it('puts a count inside its message, never beside it ("1 subjects", "1 changes")', () => {
    // {list.length} {t('x.subjects')} reads "1 subjects", and other languages cannot make the word agree with the number
    const found = hits(allTsx, /\{[^{}]*(\.length|\.size)[^{}]*\}\s*(\{' '\})?\s*\{(t|tr)\('/);
    expect(found, "pass the count to the message: t('x.n_subjects', { n }) with {n, plural, one {# subject} other {# subjects}}").toEqual([]);
  });

  it('leaves no English chosen in code (photo/photos, " and ", "it"/"them")', async () => {
    // @ts-expect-error a plain .mjs tool
    const { englishInCode } = (await import('../../../tools/i18n-english.mjs')) as { englishInCode: () => string[] };
    expect(englishInCode(), 'use one message with {n, plural, …} or select, and listOf() for lists (node tools/i18n-english.mjs)').toEqual([]);
  });

  it('names India only in the India pack and the files about India (docs/one-shot-plan.md §3.9.1)', async () => {
    // @ts-expect-error a plain .mjs tool
    const { indiaInCode } = (await import('../../../tools/guard-international.mjs')) as { indiaInCode: () => string[] };
    expect(indiaInCode(), 'take it from the school’s settings or its country pack (node tools/guard-international.mjs); a line about India on purpose says india-pack: why').toEqual([]);
  });

  it('fills every {value} a message names, so no {placeholder} reaches a page', () => {
    // These explain the {placeholder} syntax to the person writing a template.
    const syntax = new Set(['console.integrations_page.paste_it_exactly_as_approved']);
    const unfilled = code.flatMap((f) => {
      const src = ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true, f.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const out: string[] = [];
      const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^tr?$/.test(n.expression.text) && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) {
          const key = n.arguments[0].text;
          const need = en[key] === undefined || syntax.has(key) ? [] : messageArgs(en[key]!).filter((a) => !a.startsWith('@'));
          const arg = n.arguments[1];
          // A params object built elsewhere, or spread, cannot be read here.
          const given = !arg ? new Set<string>() : ts.isObjectLiteralExpression(arg) && !arg.properties.some(ts.isSpreadAssignment)
            ? new Set(arg.properties.map((p) => p.name?.getText(src).replace(/['"]/g, '').toLowerCase() ?? '')) : null;
          const missing = given ? need.filter((a) => !given.has(a)) : [];
          if (missing.length) out.push(`${rel(f)}:${src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1}  ${key} needs {${missing.join('}, {')}}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(src);
      return out;
    });
    expect(unfilled, 'pass every value the English names, or the page shows the {placeholder}').toEqual([]);
  });

  it('keeps code out of the catalogues (CSS, class names)', () => {
    const code = catalogues.flatMap((d) => Object.entries(JSON.parse(read(path.join(root, d, 'en.json'))) as Record<string, string>)
      // A CSS position too ("top {x}"): translated, it is no longer one, and the popup grows from its middle.
      .filter(([, v]) => /minmax\(|var\(--|\d(px|fr)\b|\bsp-\{|!important/.test(v) || /^(top|bottom|left|right|center)( (top|bottom|left|right|center|\{\w+\}))+$/.test(v)).map(([k]) => `${d}/en.json ${k}`));
    expect(code, 'put the CSS back in the code: only words a person reads belong in a catalogue').toEqual([]);
  });

  it('keeps every other language to English’s keys and {values}', () => {
    const problems = catalogues.flatMap((d) => readdirSync(path.join(root, d)).filter((f) => f.endsWith('.json') && f !== 'en.json').flatMap((f) => {
      const own = JSON.parse(read(path.join(root, d, f))) as Record<string, string>;
      const base = JSON.parse(read(path.join(root, d, 'en.json'))) as Record<string, string>;
      const names = (s: string) => messageArgs(s).join(',');
      return Object.entries(own).flatMap(([k, v]) => (!(k in base) ? [`${d}/${f} ${k}: not in English`] : names(v) !== names(base[k]!) ? [`${d}/${f} ${k}: values differ from English`] : []));
    }));
    expect(problems).toEqual([]);
  });
});

// Right to left (docs/one-shot-plan.md §3.5.7): styles say start and end, so a page mirrors for Arabic (tools/rtl-logical.mjs).
describe('reads right to left too', () => {
  it('uses start and end, never left and right, in styles', () => {
    // Allowed: centring (left: 50% with translateX(-50%)) and the segmented knob, which moves by its measured offsetLeft.
    const allowed = (line: string) => line.replace(/\.seg \.kn\{[^}]*\}/g, '').replace(/(?<![-\w])(left|right)\s*:\s*50%/g, '');
    const physical = /(margin|padding|border)-(left|right)\b|(?<![-\w])(left|right)\s*:|text-align\s*:\s*(left|right)|float\s*:\s*(left|right)|(top|bottom)-(left|right)-radius/;
    const sheets = [...apps, ...ui].filter((f) => f.endsWith('.css'));
    expect(hits(sheets, physical, (line) => !comment(line) && physical.test(allowed(line))), 'use margin-inline-start, inset-inline-end, text-align:start… (node tools/rtl-logical.mjs)').toEqual([]);
    const inline = /\b(marginLeft|marginRight|paddingLeft|paddingRight|borderLeft|borderRight)\s*:|textAlign\s*:\s*'(left|right)'/;
    expect(hits(allTsx, inline, (line) => !comment(line)), 'use marginInlineStart, paddingInlineEnd, textAlign: start…').toEqual([]);
  });

  it('says when a download fails, never drops it', () => {
    // A download whose promise has no rejection handler fails in silence: the person presses Export and nothing happens.
    const silent: string[] = [];
    for (const f of [...apps, ...ui].filter((x) => /\.tsx?$/.test(x) && !/\.test\./.test(x))) {
      if (!read(f).includes('saveFile(')) continue;
      const src = ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true, f.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'then' && n.arguments.length === 1 && n.arguments[0].getText().includes('saveFile(')) {
          const after = n.parent;
          const caught = ts.isPropertyAccessExpression(after) && after.name.text === 'catch';
          if (!caught) silent.push(`${rel(f)}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(src);
    }
    expect(silent, 'give the .then(…saveFile…) a second argument that says the error (say(e.message, \'bad\'))').toEqual([]);
  });

  it('shows an uploaded picture as a picture, never as a link with its name', () => {
    // FileChips (app/parts.tsx) draws a picture small and opens it large, and any other file as a chip; openFile opens one in a new tab.
    const pages = tsx.filter((f) => rel(f).startsWith('apps/admin/src/pages/'));
    expect(hits(pages, /files\.url\([^)]*, true\)\.then\([^\n]*window\.open|window\.open\(\(await [^\n]*files\.url/), 'use <FileChips>, or openFile for a file that is no picture').toEqual([]);
    expect(hits(pages, /files(\.filter\([^\n]*?\))?\.map\(\((\w+)(, \w+)?\) => <[^\n]*?>\{\2\.name\}/, (l) => !/!isPicture|setFiles\(/.test(l)), 'use <FileChips>').toEqual([]);
  });

  it('takes the browser’s own border off a chip that is a button', () => {
    expect(css.some((f) => /^\.nest button\.chip\{border:0/m.test(read(f))), '.nest button.chip{border:0} in blocks.css').toBe(true);
  });

  it('shows an error as an error', () => {
    // An error's message in a toast without the bad tone reads as news that it worked, and goes in 3 s.
    expect(hits([...tsx, ...ui], /\bsay\(\(?e( as Error)?\)?\.message\)/, (line) => !comment(line)), "say(e.message, 'bad')").toEqual([]);
  });
});
