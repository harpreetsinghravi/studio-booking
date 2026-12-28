/** Revoked after this long: a browser starts a download from the address shortly after the click. */
export const URL_KEPT_MS = 1000;

/**
 * Hands `text` to the browser as a file. The address made for it is taken back straight after, so that the content
 * can't be opened again from it and doesn't stay in memory.
 */
export function saveFile(document: Document, name: string, text: string, type = 'application/json'): number {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), URL_KEPT_MS);
  return blob.size;
}
