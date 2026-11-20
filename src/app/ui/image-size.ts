export function formatImageSize(bytes: number): string {
  const megabytes = bytes >= 1048576;
  const amount = bytes / (megabytes ? 1048576 : 1024);
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(Math.max(0.1, amount)) + (megabytes ? ' MB' : ' KB');
}
