import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const operator = JSON.parse(
  readFileSync(new URL('../config/operator.json', import.meta.url), 'utf8'),
);
for (const key of ['name', 'streetAddress', 'postalCity', 'country', 'email']) {
  if (
    typeof operator[key] !== 'string' ||
    !operator[key].trim() ||
    /\[Configure|TODO|PLACEHOLDER/i.test(operator[key])
  )
    throw new Error(`Configure public operator field: ${key}`);
}
if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(operator.email))
  throw new Error('Configure a valid public contact email.');
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ],
  );
const address = `<address><strong>${escape(operator.name)}</strong><br>${escape(operator.streetAddress)}<br>${escape(operator.postalCity)}<br>${escape(operator.country)}<br>Email: <a href="mailto:${escape(operator.email)}">${escape(operator.email)}</a></address>`;
const shell = (title, body, path) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} | PDF toolkit</title><link rel="stylesheet" href="/legal.css"><link rel="canonical" href="https://pdf.lzezelj.com${path}"></head><body><main class="legal-document"><a href="/">Back to PDF toolkit</a><h1>${title}</h1>${body}<nav aria-label="Legal information"><a href="/impressum/">Impressum</a><a href="/privacy/">Privacy</a><a href="/licenses/">Software licenses</a></nav></main></body></html>\n`;
const impressum = `
<p>Provider information for pdf.lzezelj.com under section 18(1) MStV and, where applicable, section 5 DDG.</p>
<h2>Provider and contact</h2>${address}
<h2>About this service</h2><p>PDF toolkit is a free, publicly accessible tool for processing PDFs and converting PDF, JPG and PNG files locally in your browser. It provides no accounts and no journalistic or editorial content.</p>
<h2>Using the toolkit</h2><p>Keep original files and check exported results. Forms, bookmarks and digital signatures may change or be lost during processing. Text overlays add new text without changing existing text. Text overlays, fills and movement covers do not redact underlying PDF content. Deleting a fresh page-area selection rebuilds PDF pages at 150 DPI and imported JPG/PNG images at their original pixel resolution, replacing the selected pixels with the chosen colour and excluding the original page content from exports. That page loses searchable text, links and vector detail. Check that the entire sensitive area was selected; copies elsewhere in a document remain unaffected. These notes do not restrict mandatory statutory rights.</p>`;
const privacy = `
<p>Updated: 4 December 2026. This notice applies to the public PDF toolkit at pdf.lzezelj.com.</p>
<h2>1. Controller and contact</h2>${address}
<h2>2. Your files stay on your device</h2><p>Selected PDFs and JPG/PNG images, filenames, page contents and edits are processed locally in browser memory. Chosen download names, calculated edited PDF sizes, added text overlays, visual area selections, fills, redacted page images and image pieces, the internal selection clipboard, draft editing history, image decoding, conversion, temporary PDF pages and image previews stay on your device. The app does not send them to us or Cloudflare, or store documents in localStorage, sessionStorage, IndexedDB or service worker caches. Selection copy stays in app memory and never writes to the system clipboard. When you explicitly paste a screenshot/image in the editor, the app accepts image data provided by that paste event; it does not read clipboard contents in the background. Added images, blank pages and bold/italic/underlined text are processed locally. Redaction affects exported copies: original files, Undo history and any copied selections can still contain original information in memory until cleared. Restore original uses the source retained in memory and can make previously redacted information visible again in the workspace; it does not change copies already downloaded. PDF imports are limited to 4,000,000 bytes per file and 25,000,000 bytes across uploaded PDFs. These limits are local safeguards, not document uploads to a server. Downloads are generated on your request. Where supported, the browser Save As dialog lets you choose a filename and location. The app writes only to the destination you explicitly select; choosing an existing file can replace it following browser confirmation. File handles are held in memory only for that save and are not retained for later access. Where Save As is unavailable, the browser download settings determine the destination and renaming options. There is no document upload endpoint, account system or server-side document database.</p>
<p>Clear all removes working document references, selection clipboard contents and download links. Closing or reloading loses the workspace. Originals and downloaded results stay on your device. The app cannot fully control browser or operating-system memory management, including swap storage.</p>
<p>Text boxes remain editable while the workspace is open. Downloads contain rendered text rather than this application's editing history. The site and editor use a locally bundled Liberation Sans font, which is embedded into PDF exports; it makes no requests to external font services. The font licence and applicable software notices are available under Software licenses.</p>
<p>Target-size PDF compression runs locally in a Web Worker. It optimizes PDF structure and supported embedded RGB JPEG pictures while keeping existing searchable text and vector content. Pictures can lose quality or resolution. Targets are best effort and some picture encodings, colour profiles and transparency are left unchanged. This mode does not flatten pages, remove all metadata or provide redaction. Source files remain unchanged.</p>
<h2>3. Hosting and connection data</h2><p>Cloudflare Pages delivers this website and its locally hosted code, fonts and decoder assets. Cloudflare, Inc. and affiliated companies may process technical connection data, including IP addresses, request times, URLs, HTTP headers and browser/device information, for delivery, stability, troubleshooting and security. An IP address is not a cookie. Selected PDF contents are not transmitted.</p>
<p>For necessary delivery and security processing under our responsibility, the legal basis is Article 6(1)(f) GDPR: our legitimate interest in operating this free service securely and reliably. Cloudflare processing also depends on applicable contractual terms. See the <a href="https://www.cloudflare.com/privacypolicy/" rel="noreferrer">Cloudflare privacy policy</a> and <a href="https://www.cloudflare.com/cloudflare-customer-dpa/" rel="noreferrer">Data Processing Addendum</a>.</p>
<h2>4. Cookies and external services</h2><p>The app sets no cookies and uses no advertising, analytics, external font CDNs or error-reporting services. Required assets load from this website. There are no accounts or Cloudflare Access visitor restrictions.</p>
<p>Depending on enabled security features, Cloudflare may use technical security cookies. Strictly necessary device access falls under section 25(2) TDDDG; necessary personal-data processing for security relies on Article 6(1)(f) GDPR. See <a href="https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/" rel="noreferrer">Cloudflare cookie documentation</a>. We do not use optional advertising or analytics cookies.</p>
<h2>5. Retention, recipients and transfers</h2><p>We do not store, log or back up PDF contents on a server or maintain a visitor analytics database. Technical hosting and security data is processed as necessary for delivery, investigating and preventing disruptions or attacks, and legal obligations. Cloudflare retention depends on the feature and applicable provider terms; we do not claim a fixed retention period.</p>
<p>Cloudflare receives technical hosting data. Processing outside the European Economic Area requires applicable safeguards under Articles 44 onward GDPR, such as adequacy decisions or standard contractual clauses. Details are in the linked Data Processing Addendum. This app does not send your PDFs to Cloudflare.</p>
<h2>6. Email contact</h2><p>If you email us, we process your address and supplied information to answer your request under Article 6(1)(f) GDPR, our legitimate interest in responding to enquiries. Correspondence is retained until resolved and afterward only where a continuing factual or legal retention reason applies. Please use anonymised examples rather than confidential PDFs when reporting problems.</p>
<h2>7. Your rights</h2><p>Subject to statutory conditions, you may request access, correction, erasure, restriction and portability. You may object to legitimate-interest processing for reasons relating to your particular situation. Where processing relies on consent, you may withdraw it for the future. You may complain to a supervisory authority, particularly in the member state where you live, work or believe an infringement occurred. Contact the controller listed above to exercise your rights.</p>
<p>We cannot retrieve or erase your PDFs because we never receive them. You need not supply personal details to use the PDF tools; connection data is necessary to deliver the site. The app makes no automated decisions or profiling under Article 22 GDPR.</p>`;
const notices = readFileSync(
  new URL('../public/THIRD_PARTY_NOTICES.txt', import.meta.url),
  'utf8',
);
const licenses = `<p>These copyright, permission and license texts cover bundled third-party software. They do not grant rights to the site's original code or your documents.</p><details><summary>Read full software notices</summary><p><a href="/THIRD_PARTY_NOTICES.txt">Plain-text notices</a></p><pre>${escape(notices)}</pre></details>`;
for (const [route, title, body] of [
  ['impressum', 'Impressum', impressum],
  ['privacy', 'Privacy policy', privacy],
  ['licenses', 'Software licenses', licenses],
]) {
  mkdirSync(new URL(`../public/${route}/`, import.meta.url), {
    recursive: true,
  });
  writeFileSync(
    new URL(`../public/${route}/index.html`, import.meta.url),
    shell(title, body, `/${route}/`),
  );
}
writeFileSync(
  new URL('../public/404.html', import.meta.url),
  shell(
    'Page not found',
    '<p>This page is unavailable. Use the link to return to PDF toolkit.</p>',
    '/',
  ),
);
writeFileSync(
  new URL('../public/robots.txt', import.meta.url),
  'User-agent: *\nAllow: /\nSitemap: https://pdf.lzezelj.com/sitemap.xml\n',
);
writeFileSync(
  new URL('../public/sitemap.xml', import.meta.url),
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/impressum/', '/privacy/', '/licenses/'].map((path) => `<url><loc>https://pdf.lzezelj.com${path}</loc></url>`).join('')}</urlset>\n`,
);
