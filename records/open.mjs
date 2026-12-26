// RECORDS_KEY=... node open.mjs <folder>: unpacks src.bin
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { webcrypto as wc } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
const b = readFileSync(new URL('src.bin', import.meta.url)), k = await wc.subtle.importKey('raw', Buffer.from(process.env.RECORDS_KEY, 'base64'), 'AES-GCM', false, ['decrypt']);
const files = JSON.parse(gunzipSync(Buffer.from(await wc.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, k, b.subarray(12)))));
for (const [p, t] of Object.entries(files)) { const f = join(process.argv[2], p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t); }
console.log(Object.keys(files).length + ' files');
