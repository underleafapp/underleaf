/** Library paths are relative. The live route identifies the absolute file for the editor and attachments. */
export function libraryFile(url: string): string {
  const route = new URL(url, 'underleaf://localhost').pathname;
  if (route.startsWith('/live/')) {
    const session = decodeURIComponent(route.slice('/live/'.length));
    if (session.startsWith('file:') && session.length > 5) return session.slice(5);
  }
  throw new Error('Could not locate the new document.');
}
