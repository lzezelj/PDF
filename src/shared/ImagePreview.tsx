import { useState } from 'react';
import { Skeleton } from './Skeleton';
export function ImagePreview({ src, alt }: { src: string; alt: string }) {
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(false);
  return (
    <div className="converted-image-preview">
      {loading && (
        <span className="page-skeleton-overlay">
          <Skeleton label="Loading image preview" variant="page" />
        </span>
      )}
      {error ? (
        <span role="alert">
          Could not load the image preview. Try converting again.
        </span>
      ) : (
        <img
          src={src}
          alt={alt}
          style={{ visibility: loading ? 'hidden' : 'visible' }}
          onLoad={() => setLoading(false)}
          onError={() => {
            setLoading(false);
            setError(true);
          }}
        />
      )}
    </div>
  );
}
