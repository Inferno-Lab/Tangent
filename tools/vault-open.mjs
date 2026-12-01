#!/usr/bin/env node
// Opens a locked copy of the console's vault (Vault → Download a locked copy) anywhere, with no server: asks for its passphrase
// and writes the items as JSON to the screen, or to a file. For the day Tangent's servers cannot be reached.
// Usage: node tools/vault-open.mjs <copy.tangentvault> [out.json]     (the passphrase is asked for, never passed as an argument)
import { readFileSync, writeFileSync } from 'node:fs';
import { createDecipheriv, scryptSync } from 'node:crypto';
import { createInterface } from 'node:readline';

const [file, out] = process.argv.slice(2);
if (!file) { console.error('Usage: node tools/vault-open.mjs <copy.tangentvault> [out.json]'); process.exit(2); }
const f = JSON.parse(readFileSync(file, 'utf8'));
if (f.tangentVault !== 1) { console.error('This is not a copy of a Tangent vault.'); process.exit(2); }
const rl = createInterface({ input: process.stdin, output: process.stderr });
const passphrase = await new Promise((ok) => rl.question('Passphrase: ', (a) => { rl.close(); ok(a); }));
try {
  const key = scryptSync(passphrase, Buffer.from(f.salt, 'base64'), 32, { N: f.N, r: f.r, p: f.p, maxmem: 64 * 1024 * 1024 });
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(f.iv, 'base64'));
  d.setAuthTag(Buffer.from(f.tag, 'base64'));
  const text = Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]).toString('utf8');
  if (out) { writeFileSync(out, text); console.error(`Opened ${JSON.parse(text).items.length} items into ${out}. Keep that file as safe as the vault.`); }
  else process.stdout.write(`${text}\n`);
} catch {
  console.error('That passphrase does not open this file.');
  process.exit(1);
}
