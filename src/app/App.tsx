import { Skeleton } from '../shared/Skeleton';
import { ProcessingProvider } from '../shared/ProcessingProvider';
import { useEffect, useRef, useState } from 'react';
import { FileOrganizer } from '../features/organizer/FileOrganizer';

export function App() {
  const [legal, setLegal] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [content, setContent] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!legal) return;
    if (legal === 'handling') {
      dialog.current?.showModal();
      return;
    }
    const controller = new AbortController();
    setContent('');
    setLoading(true);
    dialog.current?.showModal();
    fetch(`/${legal}/`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Unable to load legal information.');
        return response.text();
      })
      .then((html) => {
        const document = new DOMParser().parseFromString(html, 'text/html');
        const main = document.querySelector('main');
        if (!main?.querySelector('h1'))
          throw new Error('Missing legal information.');
        main.querySelector(':scope > a')?.remove();
        main.querySelector('nav')?.remove();
        setContent(main.innerHTML);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setContent(
            '<p role="alert">Unable to load legal information. Please close this dialog and try again.</p>',
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [legal]);
  return (
    <main className="app-shell">
      <header className="site-intro">
        <div className="intro-header">
          <div className="site-brand">
            <span className="brand-mark" aria-hidden="true">
              PDF
            </span>
            <div>
              <p className="eyebrow">PDF &middot; JPG &middot; PNG</p>
              <h1>PDF toolkit</h1>
            </div>
          </div>
          <span className="local-badge">
            <span aria-hidden="true" />
            Files stay on your device
          </span>
        </div>
        <div className="intro-copy">
          <h2>Your files. Your browser.</h2>
          <p>
            Open a PDF, JPG or PNG from your device to organise pages, add text,
            make edits or convert formats.
          </p>
          <p className="intro-note">
            Your file is loaded into this browser only. It never leaves your
            browser or gets sent to a server. No account is needed.
          </p>
          <ol className="intro-steps">
            <li>
              <strong>Open</strong>
              <span>Choose your files or drop them here.</span>
            </li>
            <li>
              <strong>Edit</strong>
              <span>Arrange pages and make your changes.</span>
            </li>
            <li>
              <strong>Download</strong>
              <span>Save a new copy with a name you choose.</span>
            </li>
          </ol>
        </div>
      </header>
      <ProcessingProvider>
        <FileOrganizer />
      </ProcessingProvider>
      <footer className="site-footer">
        <nav className="legal-links" aria-label="Legal information">
          {(['impressum', 'privacy', 'licenses'] as const).map((route) => (
            <a
              key={route}
              href={`/${route}/`}
              onClick={(event) => {
                event.preventDefault();
                setLegal(route);
              }}
            >
              {
                {
                  impressum: 'Impressum',
                  privacy: 'Privacy',
                  licenses: 'Software licenses',
                }[route]
              }
            </a>
          ))}
          <button
            type="button"
            className="legal-link"
            onClick={() => setLegal('handling')}
          >
            Privacy and document handling
          </button>
        </nav>
      </footer>
      <dialog
        ref={dialog}
        className="legal-modal"
        aria-label="Legal information"
        onClose={() => setLegal(null)}
      >
        <button
          type="button"
          className="legal-close"
          onClick={() => dialog.current?.close()}
        >
          Close
        </button>
        {/* Only trusted, locally generated legal HTML is loaded here. */}
        {legal === 'handling' ? (
          <div>
            <h1>Privacy and document handling</h1>
            <p>
              PDFs and images are processed locally in your browser. The app
              does not upload files, store them in browser databases, set
              cookies or include analytics. Clear all removes the workspace and
              its download links. Save As writes only to a destination you
              explicitly choose, without retaining file access. If unavailable,
              your browser download settings control the location and renaming.
            </p>
            <p>
              The website makes requests to load its code, fonts and decoder
              assets. Hosting may process connection data such as your IP
              address.
            </p>
            <p>
              Selection copies stay in app memory. Explicitly pasted screenshots
              are accepted from your paste action only; the app never reads the
              clipboard in the background or writes to it. Visual covers are not
              secure redaction: underlying PDF content may remain recoverable
              after saving. Deleting a fresh page-area selection instead
              rebuilds that page as an image for exports, losing searchable text
              and vector detail. Originals and Undo history remain in memory
              until cleared. Keep originals and check downloads. Forms,
              bookmarks and signatures may change or be lost. Text overlays and
              page deletion are not secure redaction.
            </p>
          </div>
        ) : loading ? (
          <Skeleton label="Loading legal information" count={5} />
        ) : (
          <div
            className="legal-content"
            dangerouslySetInnerHTML={{ __html: content }}
          />
        )}
      </dialog>
    </main>
  );
}
