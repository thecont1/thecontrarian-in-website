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

/**
 * One row of the API's presentation-ready provenance feed. The API
 * flattens the manifest into these rows (`Claim Generator`, `Issued By`,
 * `Issued On`, `Author`, `Action` × N, `Signer Trust`, `Verification`,
 * `Ingredient`); the viewer renders them in order as the provenance
 * timeline. `parameters` carries action-specific detail such as Adobe
 * Camera Raw adjustment names/values, sanitized of binary noise.
 */
export type ProvenanceEntry = {
  name?: string;
  action?: string;
  parameters?: Record<string, string | number>;
  software?: string;
  generator?: string;
  issuer?: string;
  date?: string;
  trust?: string;
  verification?: string;
  author?: string;
  relationship?: string;
};

export type CreatorInfo = {
  name?: string;
  url?: string;
  email?: string;
  telephone?: string;
  jobTitle?: string;
  worksFor?: string;
  socialLinks?: Record<string, string>;
};

export type CredentialsInfo = {
  status?: 'trusted' | 'valid_untrusted' | 'invalid' | 'no_manifest' | string;
  creator?: string;
  creatorInfo?: CreatorInfo;
  signer?: string;
  issuer?: string;
  signedAt?: string;
  claimGenerator?: string;
  digitalSource?: string;
  digitalSourceCode?: string;
  provenance?: ProvenanceEntry[];
  ingredients?: string[];
  /** Ready-to-use data-URL thumbnail embedded in the active
   *  claim/ingredient — the same source the hosted verifier uses for its
   *  Source Image cell. */
  thumbnail?: string;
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
  credentials?: CredentialsInfo;
  bytes?: number;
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
  thumbnails?: {
    claim_thumbnail?: { mime?: string; data_base64?: string };
    ingredient_thumbnails?: Array<{ mime?: string; data_base64?: string; ingredient_index?: number; title?: string; relationship?: string }>;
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

/**
 * Keep only scalar parameter values. Action parameters can carry binary
 * noise — ingredient hash byte arrays, nested manifest references — that
 * is useless in a panel and bloats every serialized copy of the metadata.
 */
function sanitizeParameters(raw: unknown): Record<string, string | number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' || typeof value === 'number') out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeProvenanceEntry(row: any): ProvenanceEntry | null {
  if (!row || typeof row !== 'object' || typeof row.name !== 'string') return null;
  const entry: ProvenanceEntry = { name: row.name };
  if (typeof row.action === 'string') entry.action = row.action;
  const parameters = sanitizeParameters(row.parameters);
  if (parameters) entry.parameters = parameters;
  if (typeof row.software === 'string') entry.software = row.software;
  if (typeof row.generator === 'string') entry.generator = row.generator;
  if (typeof row.issuer === 'string') entry.issuer = row.issuer;
  if (typeof row.date === 'string') entry.date = row.date;
  if (typeof row.trust === 'string') entry.trust = row.trust;
  if (typeof row.verification === 'string') entry.verification = row.verification;
  if (typeof row.author === 'string') entry.author = row.author;
  if (typeof row.relationship === 'string') entry.relationship = row.relationship;
  return entry;
}

function normalizeCreatorInfo(details: any): CreatorInfo | undefined {
  if (!details || typeof details !== 'object') return undefined;
  const socialRaw = details.social_links && typeof details.social_links === 'object' ? details.social_links : {};
  const socialLinks: Record<string, string> = {};
  for (const [platform, url] of Object.entries(socialRaw)) {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) socialLinks[platform] = url;
  }
  const info: CreatorInfo = {
    name: typeof details.name === 'string' ? details.name : undefined,
    url: typeof details.url === 'string' ? details.url : undefined,
    email: typeof details.email === 'string' ? details.email : undefined,
    telephone: typeof details.telephone === 'string' ? details.telephone : undefined,
    jobTitle: typeof details.jobTitle === 'string' ? details.jobTitle : undefined,
    worksFor: typeof details.worksFor === 'string' ? details.worksFor : undefined,
    socialLinks: Object.keys(socialLinks).length ? socialLinks : undefined,
  };
  return Object.values(info).some((value) => value !== undefined) ? info : undefined;
}

function normalizeCredentials(result: VerifyResult): CredentialsInfo | undefined {
  const status = typeof result.status === 'string' ? result.status : undefined;
  const manifest = result.active_manifest && typeof result.active_manifest === 'object' ? result.active_manifest : null;
  if (!status && !manifest) return undefined;

  const signer = manifest?.signer && typeof manifest.signer === 'object' ? manifest.signer : {};
  const authorContainer = manifest?.author && typeof manifest.author === 'object' ? manifest.author : {};
  const authorList = Array.isArray((authorContainer as any).author) ? (authorContainer as any).author : [];
  const creator = authorList.map((person: any) => person && person.name).filter(Boolean).join(', ') || undefined;
  const digitalSourceType = manifest?.digital_source_type && typeof manifest.digital_source_type === 'object'
    ? manifest.digital_source_type
    : {};

  const rawProvenance = Array.isArray(result.provenance) ? result.provenance : [];
  const provenance = rawProvenance
    .map(normalizeProvenanceEntry)
    .filter((entry): entry is ProvenanceEntry => entry !== null);

  // The Author provenance row carries the richest creator details
  // (schema.org Person fields + social links). Fall back to the bare
  // CreativeWork author assertion when the row is missing.
  const authorRow = rawProvenance.find((row: any) => row && row.name === 'Author' && row.author_details);
  const creatorInfo = normalizeCreatorInfo((authorRow as any)?.author_details);

  const rawIngredients = Array.isArray(manifest?.ingredients) ? manifest.ingredients : [];
  const ingredients = rawIngredients
    .map((ingredient: any) => {
      if (!ingredient || typeof ingredient !== 'object') return '';
      return [ingredient.title, ingredient.relationship, ingredient.format].filter(Boolean).join(' · ');
    })
    .filter(Boolean);

  // The hosted verifier renders the ingredient thumbnail in its Source
  // Image cell; fall back to the claim thumbnail for manifests without a
  // separate ingredient (the common single-image case). The API ships
  // thumbnails as { mime, data_base64 } objects.
  const thumbnails = result.thumbnails && typeof result.thumbnails === 'object' ? result.thumbnails : {};
  const asThumb = (value: any): string | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const data = typeof value.data_base64 === 'string' ? value.data_base64 : '';
    if (!data || data.length > 200000) return undefined;
    const mime = typeof value.mime === 'string' && value.mime.startsWith('image/') ? value.mime : 'image/jpeg';
    return `data:${mime};base64,${data}`;
  };
  const ingredientThumbs = Array.isArray((thumbnails as any).ingredient_thumbnails) ? (thumbnails as any).ingredient_thumbnails : [];
  const thumbnail = asThumb(ingredientThumbs[0]) || asThumb((thumbnails as any).claim_thumbnail);

  return {
    status,
    creator,
    creatorInfo,
    signer: signer.common_name || undefined,
    issuer: signer.issuer || undefined,
    signedAt: typeof signer.signed_at === 'string' ? signer.signed_at : undefined,
    claimGenerator: typeof manifest?.claim_generator === 'string' ? manifest.claim_generator : undefined,
    digitalSource: typeof digitalSourceType.label === 'string' ? digitalSourceType.label : undefined,
    digitalSourceCode: typeof digitalSourceType.code === 'string' ? digitalSourceType.code : undefined,
    provenance: provenance.length ? provenance : undefined,
    ingredients: ingredients.length ? ingredients : undefined,
    thumbnail,
  };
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

  const bytes = Number(asset.bytes);
  return {
    filename,
    format: formatFromMime(asset.mime, filename),
    size: width && height ? [width, height] : undefined,
    width,
    height,
    exif,
    iptc,
    photography,
    credentials: normalizeCredentials(result),
    bytes: Number.isFinite(bytes) && bytes > 0 ? bytes : undefined,
  };
}
