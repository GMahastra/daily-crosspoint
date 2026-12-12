// Copies the three Inter weights from the npm package into ./fonts (run automatically by
// wrangler via [build] in wrangler.toml, and by `npm test`). Fonts are not committed to git.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = path.join(root, 'node_modules', '@expo-google-fonts', 'inter');
const out = path.join(root, 'fonts');
const files = [
  ['400Regular/Inter_400Regular.ttf', 'Inter-Regular.ttf'],
  ['700Bold/Inter_700Bold.ttf', 'Inter-Bold.ttf'],
  ['800ExtraBold/Inter_800ExtraBold.ttf', 'Inter-ExtraBold.ttf'],
];

fs.mkdirSync(out, { recursive: true });
for (const [from, to] of files) {
  const src = path.join(pkg, from);
  if (!fs.existsSync(src)) {
    console.error(`Missing ${src}. Run "npm install" first.`);
    process.exit(1);
  }
  fs.copyFileSync(src, path.join(out, to));
}
console.log('fonts ready:', files.map((f) => f[1]).join(', '));
