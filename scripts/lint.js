import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function collectFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, exts, out);
    } else if (exts.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

const jsFiles = collectFiles(projectRoot, new Set(['.js']));
for (const file of jsFiles) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

const bannedInApp = [
  { pattern: /localStorage/i, label: 'localStorage' },
  { pattern: /SevaStore/, label: 'SevaStore' },
  { pattern: /mysql2/i, label: 'mysql2' },
  { pattern: /firebase/i, label: 'firebase' },
  { pattern: /mongodb/i, label: 'mongodb' },
];

const appFiles = [
  path.join(projectRoot, 'server.js'),
  ...collectFiles(path.join(projectRoot, 'database'), new Set(['.js', '.sql'])),
  ...collectFiles(path.join(projectRoot, 'public'), new Set(['.html', '.js', '.css'])),
];

const violations = [];
for (const file of appFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const rel = path.relative(projectRoot, file);
  for (const rule of bannedInApp) {
    if (rule.pattern.test(content)) {
      violations.push(`${rel}: disallowed reference "${rule.label}"`);
    }
  }
}

const htmlFiles = collectFiles(path.join(projectRoot, 'public'), new Set(['.html']));
const excludedNavTerms = ['Staff Portal', 'Announcements', 'Track Request', 'AI Assistant', '>Contact<'];
for (const file of htmlFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const rel = path.relative(projectRoot, file);
  for (const term of excludedNavTerms) {
    if (content.includes(term)) {
      violations.push(`${rel}: disallowed UI text "${term}"`);
    }
  }
}

if (violations.length > 0) {
  console.error('Lint violations detected:');
  for (const v of violations) {
    console.error(` - ${v}`);
  }
  process.exit(1);
}

console.log(`Lint passed: ${jsFiles.length} JS files syntax-checked, ${appFiles.length} project files verified.`);
