import { createRequire } from 'node:module';
import {
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const root = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const visited = new Set();
const notices = [];

function collect(name, resolver = require) {
  let packagePath;
  try {
    packagePath = resolver.resolve(`${name}/package.json`);
  } catch {
    let location = dirname(resolver.resolve(name));
    while (true) {
      const candidate = join(location, 'package.json');
      if (
        existsSync(candidate) &&
        JSON.parse(readFileSync(candidate, 'utf8')).name === name
      ) {
        packagePath = candidate;
        break;
      }
      const parent = dirname(location);
      if (parent === location)
        throw new Error(`Could not locate package metadata for ${name}`);
      location = parent;
    }
  }
  if (visited.has(packagePath)) return;
  visited.add(packagePath);
  const directory = dirname(packagePath);
  const metadata = JSON.parse(readFileSync(packagePath, 'utf8'));
  const licenseFiles = readdirSync(directory).filter((file) =>
    /^(license|copying|notice|copyrightnotice)(\.|$)/i.test(file),
  );
  if (
    !licenseFiles.length &&
    name === '@pdf-lib/fontkit' &&
    metadata.version === '1.1.1'
  ) {
    notices.push(
      readFileSync(
        new URL('../licenses/fontkit-1.1.1-NOTICES.txt', import.meta.url),
        'utf8',
      ),
    );
  } else if (!licenseFiles.length)
    throw new Error(`Missing license notice for ${name}`);
  if (licenseFiles.length)
    notices.push(
      `${metadata.name} ${metadata.version} (${metadata.license ?? 'see license text'})\n${licenseFiles.map((file) => readFileSync(join(directory, file), 'utf8')).join('\n')}`,
    );
  for (const dependency of Object.keys(metadata.dependencies ?? {}))
    collect(dependency, createRequire(packagePath));
}
for (const name of Object.keys(root.dependencies)) collect(name);
notices.push(
  `Liberation Sans Regular 2.1.5, Bold, Italic and Bold Italic (SIL Open Font License 1.1)\n\n${readFileSync(new URL('../public/fonts/LICENSE-Liberation.txt', import.meta.url), 'utf8')}\n\n${readFileSync(new URL('../public/fonts/AUTHORS-Liberation.txt', import.meta.url), 'utf8')}`,
);
mkdirSync(new URL('../public/', import.meta.url), { recursive: true });
writeFileSync(
  new URL('../public/THIRD_PARTY_NOTICES.txt', import.meta.url),
  `Third-party software notices\n\n${notices.join('\n\n' + '='.repeat(72) + '\n\n')}\n\nAdditional PDF.js font and decoder notices accompany their assets under /pdfjs/.\n`,
);
