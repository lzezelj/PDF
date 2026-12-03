import { useEffect, useRef, useState } from 'react';
import { FileOrganizer } from '../features/organizer/FileOrganizer';

export function App() {
  const [legal, setLegal] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!legal) return;
    if (legal === 'handling') {
      dialog.current?.showModal();
      return;
    }
    const controller = new AbortController();
    setContent('<p role="status">Loading legal information...</p>');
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
      });
    return () => controller.abort();
  }, [legal]);
  return (
    <main>
      <FileOrganizer />
      <footer>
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
              its download links.
            </p>
            <p>
              The website makes requests to load its code, fonts and decoder
              assets. Hosting may process connection data such as your IP
              address.
            </p>
            <p>
              Selection copies stay in app memory, without using the system
              clipboard. Visual covers are not secure redaction: underlying PDF
              content may remain recoverable after saving. Keep originals and
              check downloads. Forms, bookmarks and signatures may change or be
              lost. Text overlays and page deletion are not secure redaction.
            </p>
          </div>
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
