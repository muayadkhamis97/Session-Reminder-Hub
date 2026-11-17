/** Only normal HTTPS Zoom meeting/webinar links are allowed, never arbitrary redirects. */
export function normalizeZoomUrl(input: string | null | undefined): string | null {
  if (!input?.trim()) return null;
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("Enter a valid HTTPS Zoom meeting link.");
  }
  const isZoomHost = ["zoom.us", "zoom.com", "zoomgov.com"].some(
    (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
  );
  if (url.protocol !== "https:" || !isZoomHost || url.username || url.password ||
      (url.port && url.port !== "443") ||
      !/^\/(?:j\/\d+|my\/[^/]+|w\/\d+|s\/\d+|(?:meeting|webinar)\/register\/[^/]+)/.test(url.pathname)) {
    throw new Error("Use an HTTPS Zoom meeting or webinar link from zoom.us, zoom.com or zoomgov.com.");
  }
  return url.toString();
}
