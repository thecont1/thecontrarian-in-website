const CF_IMAGE_CDN = 'https://library.thecontrarian.in';

/**
 * Build the absolute CDN URL for a library image. Image transformations are
 * deliberately disabled — the derivatives cost more in embedded-credential
 * weight and moving parts than they save for a low-traffic portfolio, so the
 * worker serves originals and this helper only resolves paths. It is still
 * worth routing through the CDN host directly rather than the root-relative
 * /library/ path, which would cost a redirect hop per image.
 */
export function cdnImageUrl(src: string): string {
  const path = src.startsWith('/library/')
    ? src.slice('/library/'.length)
    : src.replace(/^\//, '');
  return `${CF_IMAGE_CDN}/${path}`;
}

/**
 * Build the canonical original image URI for server or browser verification.
 * Converts root-relative paths like /library/originals/... to the CDN URL
 * that c2pa.creds.im can fetch from.
 */
export function resolveImageUri(imgPath: string): string {
  let pathname: string;

  try {
    // Extract pathname for both full URLs and relative paths, stripping query parameters
    pathname = new URL(imgPath, 'http://dummy.com').pathname;
  } catch {
    pathname = imgPath;
  }

  // Convert root-relative /library/... paths to the CDN origin
  if (pathname.startsWith('/library/')) {
    return `https://library.thecontrarian.in${pathname.replace('/library', '')}`;
  }

  // Fallback: assume it's a CDN-relative path
  return `https://library.thecontrarian.in/${pathname.replace(/^\//, '')}`;
}

/**
 * Run an async mapper over a list with bounded concurrency.
 * Used to keep build-time metadata requests bounded for many images in
 * parallel (e.g. the home carousel has 48 images).
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  mapper: (item: T, index: number) => Promise<R>,
  concurrency = 4
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await mapper(items[i], i);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}
