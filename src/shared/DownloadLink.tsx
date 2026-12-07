import { useState } from 'react';
import { downloadFilename } from '../files/documentName';
export function DownloadLink({
  url,
  name,
  label,
}: {
  url: string;
  name: string;
  label?: string;
}) {
  const [value, setValue] = useState(name);
  const extension = name.split('.').at(-1) ?? 'pdf';
  const filename = downloadFilename(value, extension);
  return (
    <div className="download-item">
      <label>
        Download name
        <input
          aria-label={`Download name for ${name}`}
          value={value}
          maxLength={160}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <a href={url} download={filename}>
        {label && value === name ? label : `Download ${filename}`}
      </a>
    </div>
  );
}
