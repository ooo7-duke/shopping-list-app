export const GUIDE_PATH = '/shopping-list-guide.pdf';
export const GUIDE_FILENAME = 'Shopping_List_User_Guide.pdf';
export const guideUrl = (origin) => new URL(GUIDE_PATH, origin).href;
export const withGuide = (message, origin) => message + '\n\nUser and installation guide (PDF, Android and iPhone): ' + guideUrl(origin);
export const shareMessage = (origin) => withGuide(
  'Here is the shopping list app I use: ' + origin + '\n\nOpen the link, tap Continue with Google, and start your own list. Your list is private. Only the people you invite can see it.',
  origin,
);

// Fetch ahead of time so the share action can run directly from a tap.
export async function loadGuideFile() {
  const response = await fetch(GUIDE_PATH);
  if (!response.ok) throw new Error('Guide is unavailable');
  const blob = await response.blob();
  if (await blob.slice(0, 5).text() !== '%PDF-') throw new Error('Guide is not a PDF');
  return new File([blob], GUIDE_FILENAME, { type: 'application/pdf' });
}

export async function shareWithGuide(navigatorLike, title, text, file) {
  if (typeof navigatorLike.share === 'function') {
    if (file && typeof navigatorLike.canShare === 'function') {
      try {
        const payload = { title, text, files: [file] };
        if (navigatorLike.canShare(payload)) {
          await navigatorLike.share(payload);
          return 'file';
        }
      } catch (e) {
        if (e?.name === 'AbortError') return 'cancelled';
        // Some targets cannot accept attachments; retain both links in the text.
      }
    }
    try {
      await navigatorLike.share({ title, text });
      return 'link';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    if (!navigatorLike.clipboard?.writeText) return 'manual';
    await navigatorLike.clipboard.writeText(text);
    return 'copied';
  } catch { return 'manual'; }
}
