// Adds the Content-Security-Policy to the built dist/staticwebapp.config.json.
//
//   API_ORIGIN=https://api.example.com STORAGE_ORIGIN=https://acct.blob.core.windows.net \
//     node scripts/apply-csp.mjs            (run after `npm run build`)
//
// AUTHORITY_ORIGIN defaults to https://login.microsoftonline.com. It fails, rather than
// shipping a wrong policy, when an origin is missing or not https.
import fs from 'node:fs';
import { withCsp } from './csp.mjs';

const file = process.argv[2] ?? 'dist/staticwebapp.config.json';
const config = JSON.parse(fs.readFileSync(file, 'utf8'));
const next = withCsp(config, {
  apiOrigin: process.env.API_ORIGIN,
  storageOrigin: process.env.STORAGE_ORIGIN,
  authorityOrigin: process.env.AUTHORITY_ORIGIN || undefined,
});
fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
console.log(`Content-Security-Policy written to ${file}`);
