export type PhotographyMetadata = {
  camera_make?: string;
  camera_model?: string;
  lens_model?: string;
  aperture?: string;
  shutter_speed?: string;
  iso?: number | string;
  focal_length?: string;
  date_original?: string;
  date_taken?: string;
  artist?: string;
  copyright?: string;
  description?: string;
  title?: string;
  [key: string]: unknown;
};

export type ImageMetadata = {
  filename?: string;
  format?: string;
  size?: [number, number];
  width?: number;
  height?: number;
  exif?: Record<string, any>;
  iptc?: {
    title?: string;
    description?: string;
    location?: string;
    city?: string;
    keywords?: string | string[];
    [key: string]: unknown;
  };
  photography?: PhotographyMetadata;
};

export type VerifyResult = {
  id?: string | null;
  status?: 'trusted' | 'valid_untrusted' | 'invalid' | 'no_manifest' | string;
  active_manifest?: Record<string, any> | null;
  provenance?: unknown[];
  metadata?: {
    exif?: Record<string, any>;
    iptc?: Record<string, any>;
    photography?: PhotographyMetadata;
    dimensions?: { width?: number | null; height?: number | null };
    [key: string]: unknown;
  };
  asset?: {
    mime?: string | null;
    bytes?: number | null;
    width?: number | null;
    height?: number | null;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

function filenameFromUrl(sourceUrl: string): string {
  try {
    const segment = new URL(sourceUrl).pathname.split('/').filter(Boolean).pop() || '';
    return decodeURIComponent(segment) || 'image';
  } catch {
    return sourceUrl.split('/').pop()?.split('?')[0] || 'image';
  }
}

function formatFromMime(mime?: string | null, filename = ''): string {
  const normalized = (mime || '').toLowerCase().split(';')[0].trim();
  const byMime: Record<string, string> = {
    'image/jpeg': 'JPEG', 'image/jpg': 'JPEG', 'image/png': 'PNG',
    'image/webp': 'WEBP', 'image/gif': 'GIF', 'image/tiff': 'TIFF',
    'image/avif': 'AVIF', 'image/heic': 'HEIC',
  };
  if (byMime[normalized]) return byMime[normalized];
  const extension = filename.match(/\.([^.]+)$/)?.[1]?.toUpperCase();
  return extension || normalized.replace(/^image\//, '').toUpperCase();
}

/** Convert a current full VerifyResult to the site’s established descriptive Image Info shape. */
export function normalizeVerifyResult(result: VerifyResult | null | undefined, sourceUrl: string): ImageMetadata | null {
  if (!result || typeof result !== 'object') return null;
  const metadata = result.metadata || {};
  const asset = result.asset || {};
  const dimensions = metadata.dimensions || {};
  const width = dimensions.width || asset.width || undefined;
  const height = dimensions.height || asset.height || undefined;
  const filename = filenameFromUrl(sourceUrl);
  const exif = metadata.exif && typeof metadata.exif === 'object' ? metadata.exif : {};
  const iptc = metadata.iptc && typeof metadata.iptc === 'object' ? metadata.iptc : {};
  const photography = metadata.photography && typeof metadata.photography === 'object' ? metadata.photography : {};

  return {
    filename,
    format: formatFromMime(asset.mime, filename),
    size: width && height ? [width, height] : undefined,
    width,
    height,
    exif,
    iptc,
    photography,
  };
}
