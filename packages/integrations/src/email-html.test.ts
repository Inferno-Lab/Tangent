import { describe, expect, it } from 'vitest';
import { emailHtml } from './email-html.js';

describe('emailHtml', () => {
  it('lays out text as a list, a table and a button, and signs it with the logo', () => {
    const html = emailHtml('Invoice 118', 'Hello,\nInvoice: 118\nDue: 15 Dec\nName\tAmount\nAsha\t₹500\nPay here: https://pay.example.com/i/118', 'https://tangent.uno', { name: 'Sunrise Valley', code: '482913' });
    expect(html).toMatch(/>Invoice<\/td>.*>118<\/td>/);
    expect(html).toMatch(/>Asha<\/td>.*>₹500<\/td>/);
    expect(html).toMatch(/href="https:\/\/pay\.example\.com\/i\/118"[^>]*>Pay here</);
    expect(html).toContain('https://tangent.uno/hooks/mail/tangent.gif');
    expect(html).toContain('482913');
  });

  it('shows what a person typed as text, never as HTML', () => {
    const html = emailHtml('<script>a</script>', 'Hi <img src=x onerror=a>\nGo: https://x.example/"onclick=a', 'https://tangent.uno', { name: '<b>School</b>', color: 'red;}' });
    expect(html).not.toMatch(/<script|<img src=x|<b>School|"onclick|red;}/);
  });
});
