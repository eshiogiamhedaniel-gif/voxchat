import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../reels.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
if (scripts.length !== 1) throw new Error(\`Expected one Reels module script; found \${scripts.length}\`);
if ((html.match(/<script\b/g) || []).length !== (html.match(/<\/script>/g) || []).length) {
  throw new Error('Unbalanced script tags in reels.html');
}
const moduleSource = scripts[0][1];
const temp = '/tmp/voxchat-reels-check.mjs';
const { writeFileSync } = await import('node:fs');
writeFileSync(temp, moduleSource);
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
const referenced = new Set([...moduleSource.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]));
const missing = [...referenced].filter(id => !ids.has(id));
if (missing.length) throw new Error(\`Reels code references missing HTML IDs: \${missing.join(', ')}\`);
console.log(\`Reels static checks passed: \${ids.size} HTML IDs, \${referenced.size} referenced IDs, balanced scripts.\`);
