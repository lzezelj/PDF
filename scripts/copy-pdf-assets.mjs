import { cpSync, mkdirSync } from 'node:fs';

// Only library assets are copied. User documents never enter public/.
for (const directory of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const destination = new URL(`../public/pdfjs/${directory}/`, import.meta.url);
  mkdirSync(destination, { recursive: true });
  cpSync(
    new URL(`../node_modules/pdfjs-dist/${directory}/`, import.meta.url),
    destination,
    { recursive: true },
  );
}
