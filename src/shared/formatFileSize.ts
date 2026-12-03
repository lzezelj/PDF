export function formatFileSize(bytes: number): string {
  const megabytes = bytes / 1_000_000;
  const value = megabytes >= 1 ? megabytes : bytes / 1000;
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(Math.max(0.1, value))} ${megabytes >= 1 ? 'MB' : 'KB'}`;
}
