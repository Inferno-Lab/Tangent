import { CONSOLE_HUE, WEB_NEUTRALS, hueOf, hueTokens, type HueMode } from '@tangent/contracts';

/** Who an email is from and what it says besides its text. Everything is already in the reader's language; Tangent's own emails leave it out. */
export interface Mail {
  /** The school. Without it the email is Tangent's own. */
  name?: string;
  /** The two or three letters on its tile. */
  mark?: string;
  color?: string;
  /** "Sent by Sunrise Valley School with Tangent." */
  sent?: string;
  /** Address, phone: one line each. */
  contact?: string[];
  /** A code or temporary password the person has to type somewhere: shown large, easy to read and copy. */
  code?: string;
  action?: { label: string; url: string };
  /** What a link's button says. */
  open?: string;
  lang?: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const URL_AT_END = /^(.*?)[\s:]*(https?:\/\/\S+?)[.)]?$/;
const PAIR = /^\s*([^:\t]{2,60}): (\S.*)$/;

/**
 * The one layout of every email Tangent sends, for a school (in its hue) or as Tangent, from the same plain text the email also
 * carries: lines become paragraphs, "Label: value" lines a list, tab-separated lines a table, a link on its own a button.
 * Mail clients need tables, styles on each element and literal colours; a dark client takes the dark half of the same hue. The
 * signature's logo is a short animation whose first picture is the whole logo, so a client that does not play it shows it still.
 */
export function emailHtml(subject: string, text: string, baseUrl: string, m: Mail = {}): string {
  const hue = m.color && /^#[0-9a-f]{6}$/i.test(m.color) ? hueOf(m.color) : CONSOLE_HUE;
  const pick = (mode: HueMode): Record<string, string> => ({ ...hueTokens(hue, mode), ...WEB_NEUTRALS[mode] });
  const c = pick('light'), d = pick('dark');
  const rtl = /^(ar|he|fa|ur)\b/.test(m.lang ?? '');
  const [start, end] = rtl ? ['right', 'left'] : ['left', 'right'];
  const font = "font-family:Manrope,'Segoe UI',Roboto,'Noto Sans','Noto Sans Devanagari','Noto Sans Gujarati',Helvetica,Arial,sans-serif";
  const p = (s: string) => `<p class="t1" style="margin:0 0 16px;font-size:16px;line-height:26px;color:${c.t1}">${s}</p>`;
  const button = (label: string, url: string) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td class="pri" bgcolor="${c.brand}" style="border-radius:999px;background:${c.brand}"><a class="prt" href="${esc(url)}" style="display:inline-block;padding:13px 26px;font-size:15px;line-height:20px;font-weight:700;color:${c['on-brand']};text-decoration:none">${esc(label)}</a></td></tr></table>`;
  const linked = (s: string) => s.split(/(https?:\/\/[^\s<]+[^\s<.,)])/).map((x, i) => (i % 2 ? `<a class="lnk" href="${esc(x)}" style="color:${c['brand-ink']};word-break:break-all">${esc(x)}</a>` : esc(x))).join('');

  const out: string[] = [];
  const lines = text.replace(/\r/g, '').trim().split('\n');
  for (let i = 0; i < lines.length; i++) {
    const run = (ok: (l: string) => boolean) => { const r: string[] = []; while (i + r.length < lines.length && ok(lines[i + r.length]!)) r.push(lines[i + r.length]!); return r; };
    const line = lines[i]!;
    // The subject is the headline: said again as the first line it would read twice.
    if (!line.trim() || (!out.length && line.trim() === subject.trim())) continue;
    const table = run((l) => l.includes('\t'));
    if (table.length > 1) {
      i += table.length - 1;
      out.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-collapse:collapse">${table.map((l, n) => `<tr>${l.split('\t').map((x) =>
        `<td class="${n ? 't1 ln' : 't3 ln'}" align="${start}" valign="top" style="padding:10px 8px 10px 0;border-bottom:1px solid ${c.line};font-size:${n ? 14 : 12}px;line-height:20px;${n ? '' : 'font-weight:700;'}color:${n ? c.t1 : c.t3}">${esc(x)}</td>`).join('')}</tr>`).join('')}</table>`);
      continue;
    }
    const pairs = run((l) => PAIR.test(l) && !/https?:\/\//.test(l));
    if (pairs.length > 1) {
      i += pairs.length - 1;
      const kv = pairs.map((l) => PAIR.exec(l)!.slice(1) as [string, string]);
      const side = kv.every(([, v]) => v.length <= 40);
      out.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="s2" bgcolor="${c.s2}" style="margin:0 0 24px;background:${c.s2};border-radius:16px">${kv.map(([k, v], n) => {
        const top = n ? `border-top:1px solid ${c.line};` : '';
        return side
          ? `<tr><td class="t2 ln" align="${start}" valign="top" style="padding:12px 16px;${top}font-size:14px;line-height:20px;color:${c.t2}">${esc(k.trim())}</td><td class="t1 ln" align="${end}" valign="top" style="padding:12px 16px;${top}font-size:14px;line-height:20px;font-weight:700;color:${c.t1}">${esc(v)}</td></tr>`
          : `<tr><td class="t1 ln" align="${start}" style="padding:12px 16px;${top}font-size:15px;line-height:22px;color:${c.t1}"><span class="t3" style="display:block;font-size:12px;line-height:18px;font-weight:700;color:${c.t3}">${esc(k.trim())}</span>${esc(v)}</td></tr>`;
      }).join('')}</table>`);
      continue;
    }
    const link = URL_AT_END.exec(line.trim());
    if (link) {
      // A few words before the link ("Pay here: https://…") are what its button says; a sentence stays above it.
      const says = link[1]!.trim();
      const label = says.length <= 30 && !/[.,!?।]/.test(says) ? says : '';
      if (says && !label) out.push(p(esc(says)));
      out.push(button(label || m.open || 'Open', link[2]!));
      continue;
    }
    out.push(p(linked(line.trim())));
  }
  if (m.code) out.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td class="soft" align="center" bgcolor="${c['brand-soft']}" style="padding:20px 12px;border-radius:16px;background:${c['brand-soft']}"><span class="sot" dir="ltr" style="font-family:'SFMono-Regular',Consolas,Menlo,monospace;font-size:${m.code.length > 8 ? 24 : 34}px;line-height:40px;font-weight:700;letter-spacing:${m.code.length > 8 ? 1 : 8}px;color:${c['brand-ink']};word-break:break-all">${esc(m.code)}</span></td></tr></table>`);
  if (m.action) out.push(button(m.action.label, m.action.url));

  const first = lines.find((l) => l.trim() && l.trim() !== subject.trim())?.trim().slice(0, 120) ?? '';
  const logo = (size: number) => `<img src="${esc(baseUrl)}/hooks/mail/tangent.gif" width="${size}" height="${size}" alt="" style="display:block;width:${size}px;height:${size}px;border:0">`;
  const tile = m.name
    ? `<td class="pri prt" align="center" width="44" height="44" bgcolor="${c.brand}" style="width:44px;height:44px;border-radius:14px;background:${c.brand};font-size:15px;font-weight:800;color:${c['on-brand']}">${esc((m.mark || m.name).slice(0, 3))}</td>`
    : `<td width="44">${logo(44)}</td>`;
  return `<!doctype html><html lang="${esc(m.lang ?? 'en')}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(subject)}</title>
<style>a{text-underline-offset:3px}@media (max-width:480px){.pad{padding:24px 20px!important}.h{font-size:22px!important;line-height:30px!important}}
@media (prefers-color-scheme:dark){.bg{background:${d.bg}!important}.s1{background:${d.s1}!important}.s2{background:${d.s2}!important}.t1{color:${d.t1}!important}.t2{color:${d.t2}!important}.t3{color:${d.t3}!important}.ln{border-color:${d.line}!important}.pri{background:${d.brand}!important}.prt{color:${d['on-brand']}!important}.soft{background:${d['brand-soft']}!important}.sot,.lnk{color:${d['brand-ink']}!important}}</style></head>
<body class="bg" style="margin:0;padding:0;background:${c.bg};${font}"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(first)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="bg" bgcolor="${c.bg}" style="background:${c.bg};${font}"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px">
<tr><td style="padding:0 8px 20px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${tile}<td class="t1" style="padding:0 12px;font-size:17px;line-height:24px;font-weight:800;color:${c.t1}">${esc(m.name ?? 'Tangent')}</td></tr></table></td></tr>
<tr><td class="s1 pad" bgcolor="${c.s1}" align="${start}" style="padding:36px 36px 20px;background:${c.s1};border-radius:24px"><h1 class="t1 h" style="margin:0 0 20px;font-size:26px;line-height:34px;font-weight:800;letter-spacing:-.3px;color:${c.t1}">${esc(subject)}</h1>
${out.join('\n')}</td></tr>
${m.name ? `<tr><td class="t3" align="${start}" style="padding:20px 12px 0;font-size:13px;line-height:20px;color:${c.t3}">${[m.sent ?? '', ...(m.contact ?? [])].filter(Boolean).map(esc).join('<br>')}</td></tr>` : ''}
<tr><td style="padding:24px 12px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="40">${logo(40)}</td><td align="${start}" style="padding:0 12px"><span class="t1" style="display:block;font-size:15px;line-height:20px;font-weight:800;color:${c.t1}">Tangent</span><a class="t3" href="https://tangent.uno" style="font-size:13px;line-height:18px;color:${c.t3};text-decoration:none">tangent.uno</a></td></tr></table></td></tr>
</table></td></tr></table></body></html>`;
}
