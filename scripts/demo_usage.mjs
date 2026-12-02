// Prints the `usage` object for examples/demo/usage-export.json, using the same pure code as the web app (UTC time).
// Usage: node scripts/demo_usage.mjs [path-to-export.json]
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8'), ctx, { filename: 'app.js' });
const A = ctx.AIDossier;
const file = process.argv[2] || path.join(root, 'examples/demo/usage-export.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const feats = A.featurize(A.parseExport(data, A.detectExport(data)), A.utcClock);
console.log(JSON.stringify(A.usageStats(feats)));
