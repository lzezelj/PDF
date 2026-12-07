import { useLoadingDelay } from './useLoadingDelay';
export function Skeleton({
  label,
  variant = 'lines',
  count = 3,
}: {
  label: string;
  variant?: 'lines' | 'page' | 'pages';
  count?: number;
}) {
  const visible = useLoadingDelay(true);
  if (!visible) return null;
  return (
    <span
      className={`skeleton-loading skeleton-${variant}`}
      role="status"
      aria-label={label}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: variant === 'page' ? 1 : count }, (_, index) => (
        <span className="skeleton-shape" aria-hidden="true" key={index} />
      ))}
    </span>
  );
}
