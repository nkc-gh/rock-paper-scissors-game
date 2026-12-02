import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const srcDir = join(root, 'src');
const errors = [];

function assert(condition, message) {
  if (!condition) errors.push(message);
}

const requiredSrcFiles = [
  'rock_paper_scissor.html',
  'style.css',
  'script.js',
  'stone.png',
  'paper.png',
  'scissor.png',
];

assert(existsSync(join(root, 'README.md')), 'Missing required file: README.md');
for (const file of requiredSrcFiles) {
  assert(existsSync(join(srcDir, file)), `Missing required file: src/${file}`);
}

const html = readFileSync(join(srcDir, 'rock_paper_scissor.html'), 'utf8');
assert(/<meta\s+[^>]*name=["']viewport["'][^>]*width=device-width/i.test(html), 'Missing responsive viewport meta tag in HTML');
assert(/<title>[^<]+<\/title>/i.test(html), 'Missing non-empty <title> in HTML');

// Verify local src/href targets exist
const refMatches = [...html.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi)];
for (const [, target] of refMatches) {
  if (/^(https?:)?\/\//i.test(target) || target.startsWith('#') || target.startsWith('data:')) continue;
  assert(existsSync(join(srcDir, target)), `Broken local asset reference in HTML: src/${target}`);
}

// Verify every <img> has a non-empty alt attribute
const imgTags = [...html.matchAll(/<img\b[^>]*>/gi)].map(m => m[0]);
assert(imgTags.length === 3, `Expected 3 choice images, found ${imgTags.length}`);
for (const tag of imgTags) {
  assert(/\balt=["'][^"']+["']/i.test(tag), `Image missing non-empty alt attribute: ${tag}`);
}

// Check CSS basics
const css = readFileSync(join(srcDir, 'style.css'), 'utf8');
const openBraces = (css.match(/\{/g) || []).length;
const closeBraces = (css.match(/\}/g) || []).length;
assert(openBraces === closeBraces, `Unbalanced CSS braces: {=${openBraces}, }=${closeBraces}`);
assert(/box-sizing:\s*border-box/i.test(css), 'Missing global box-sizing: border-box rule');
assert(!/\.main-box\s*\{[^}]*overflow:\s*hidden/is.test(css), '.main-box should not use overflow: hidden (causes clipping on smaller viewports)');

// Check JS required functions
const js = readFileSync(join(srcDir, 'script.js'), 'utf8');
for (const fn of ['random_number_selector', 'play_game', 'game_reset', 'final_score']) {
  assert(new RegExp(`function\\s+${fn}\\s*\\(`).test(js), `Missing expected function in src/script.js: ${fn}`);
}

if (errors.length > 0) {
  console.error('Static checks failed:');
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(`Static checks passed (${requiredSrcFiles.length + 1} files, ${imgTags.length} images, ${refMatches.length} asset links verified).`);
