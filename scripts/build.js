import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const publicDir = path.join(projectRoot, 'public');
const distDir = path.join(projectRoot, 'dist');

const requiredFiles = [
  'server.js',
  'database/db.js',
  'database/schema.sql',
  'public/index.html',
  'public/categories.html',
  'public/submit-request.html',
  'public/request-submitted.html',
  'public/admin-dashboard.html',
  'public/css/styles.css',
  'public/js/api.js',
  'public/js/common.js',
  'public/js/home.js',
  'public/js/submit-request.js',
  'public/js/request-submitted.js',
  'public/js/admin-dashboard.js',
];

for (const rel of requiredFiles) {
  const full = path.join(projectRoot, rel);
  if (!fs.existsSync(full)) {
    console.error(`Build failed: missing required file ${rel}`);
    process.exit(1);
  }
}

const jsFiles = [
  'server.js',
  'database/db.js',
  'public/js/api.js',
  'public/js/common.js',
  'public/js/home.js',
  'public/js/submit-request.js',
  'public/js/request-submitted.js',
  'public/js/admin-dashboard.js',
  'scripts/build.js',
  'scripts/lint.js',
  'scripts/verify-app.js',
];

for (const rel of jsFiles) {
  const full = path.join(projectRoot, rel);
  if (fs.existsSync(full)) {
    execFileSync(process.execPath, ['--check', full], { stdio: 'inherit' });
  }
}

fs.rmSync(distDir, { recursive: true, force: true });
fs.cpSync(publicDir, path.join(distDir, 'public'), { recursive: true });
console.log(`Build succeeded: syntax verified for ${jsFiles.length} JavaScript files and public assets prepared in dist/.`);
