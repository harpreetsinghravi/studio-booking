/** "2 h", "1 h 30 min", "45 min". */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours > 0 ? `${hours} h` : '', rest > 0 ? `${rest} min` : ''].filter(Boolean).join(' ');
}

/** "$45" or "$45.50" from the API's decimal string (SCR-01: whole dollars unless there are cents). */
export function formatPrice(priceUsd: string): string {
  return `$${Number(priceUsd).toFixed(2).replace(/\.00$/, '')}`;
}
