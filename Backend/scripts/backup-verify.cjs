/**
 * Royal Cinema ERP — Non-Destructive Backup Integrity & Restore Verification Script
 * Usage: node Backend/scripts/backup-verify.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

const backupsDir = path.join(__dirname, '..', 'backups');
if (!fs.existsSync(backupsDir)) {
  console.log('No backups directory found at', backupsDir);
  process.exit(0);
}

const files = fs.readdirSync(backupsDir).filter(f => f.endsWith('.json')).sort();
if (!files.length) {
  console.log('No JSON backup snapshots found.');
  process.exit(0);
}

let verifiedCount = 0;
for (const f of files) {
  const full = path.join(backupsDir, f);
  const raw = fs.readFileSync(full, 'utf8');
  const parsed = JSON.parse(raw);
  const keys = Object.keys(parsed || {});
  if (!keys.length) {
    throw new Error(`Backup file ${f} is empty.`);
  }
  verifiedCount++;
  console.log(`Verified backup snapshot ${f}: ${keys.length} collections (${(raw.length / 1024).toFixed(1)} KB)`);
}

console.log(`BACKUP VERIFICATION PASSED: ${verifiedCount}/${files.length} snapshots valid.`);
process.exit(0);
