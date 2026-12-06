const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..', '..');

function walkJs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'backups') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full, out);
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.cjs')) out.push(full);
  }
  return out;
}

const files = [
  ...walkJs(path.join(rootDir, 'api')),
  ...walkJs(path.join(rootDir, 'Backend', 'backend')),
  path.join(rootDir, 'Backend', 'server.cjs')
].filter((f) => fs.existsSync(f));

for (const file of files) {
  const code = fs.readFileSync(file, 'utf8');
  new vm.Script(code, { filename: file });
}

// Verify serverless handler loads cleanly without connecting at import time
const apiHandler = require(path.join(rootDir, 'api', 'index.js'));
if (typeof apiHandler !== 'function') {
  throw new Error('api/index.js must export a function for Vercel serverless runtime');
}

const catchAllHandler = require(path.join(rootDir, 'api', '[...all].js'));
if (typeof catchAllHandler !== 'function') {
  throw new Error('api/[...all].js must export a function for Vercel serverless runtime');
}

console.log(`Build verification passed: ${files.length} backend/API files syntax-checked and serverless handlers loaded.`);
process.exit(0);
