import { useState } from "react";
import { cfImageUrl, resolveImageUri } from "../../utils/api.js";
import type { CredentialsInfo, ImageMetadata, ProvenanceEntry } from "../../utils/verify-result.js";

type Props = {
  metadata: ImageMetadata;
  imageSrc: string;
  onClose?: () => void;
  /** True while the browser is verifying the image against
   *  c2pa.creds.im. The status card shows a Verifying state until the
   *  live result (or failure) arrives. */
  credentialsPending?: boolean;
  /** When false the panel slides off-screen and becomes non-interactive
   *  (it's still in the DOM so the CSS transition can play out). When
   *  true the panel slides on-screen and accepts pointer events. */
  isVisible?: boolean;
};

/* ------------------------------------------------------------------------
 * This panel deliberately mirrors the c2pa.creds.im verifier's sidebar
 * (https://c2pa.creds.im/app/) — same section order, same status-card
 * language, same provenance timeline — because this site serves as the
 * reference demo for the hosted viewer. Section order:
 *   IPTC → Creator → CC logo → status → digital source → source image
 *   → provenance → EXIF → full-verifier link
 * ------------------------------------------------------------------------ */

type RowData = { label: string; value: string | number };

// Placeholders returned by the hosted C2PA/EXIF API when a field is
// missing. The API doesn't return null/empty for these — it returns
// these literal strings — so the panel needs to recognise and drop
// them so the Section component can hide those rows.
const API_PLACEHOLDERS = new Set([
  'Unknown',
  'No description available',
  'None',
  'N/A',
  'n/a',
]);

const clean = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  const s = String(value).trim();
  if (s === '') return '';
  if (API_PLACEHOLDERS.has(s)) return '';
  return s;
};

// The site's default artist. Mahesh is the photographer behind every
// image on this site — when the API fails to extract an Artist tag
// from EXIF/IPTC, fall back to this name rather than showing "Unknown".
const DEFAULT_ARTIST = 'MAHESH SHANTARAM';

const formatArtist = (raw: string | undefined | null): string => {
  const cleaned = clean(raw);
  if (cleaned === '') return DEFAULT_ARTIST;
  // EXIF "Name<slash>email" combined string
  const slashIdx = cleaned.indexOf('/');
  if (slashIdx > 0) {
    const name = cleaned.substring(0, slashIdx).trim();
    if (name) return name;
  }
  return cleaned;
};

const formatBytes = (bytes?: number): string => {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
};

/* ---------------- EXIF enumeration mappings (mirrors verifier) -------- */

const EXPOSURE_MODES: Record<string, string> = { '0': 'Auto', '1': 'Manual', '2': 'Aperture Priority', '3': 'Shutter Priority' };
const FLASH_STATES: Record<string, string> = { '0': 'No Flash', '1': 'Flash Fired' };
const WHITE_BALANCE: Record<string, string> = { '0': 'Auto', '1': 'Manual' };

const mappedExif = (value: unknown, table: Record<string, string>): string => {
  if (value === undefined || value === null || value === '') return '';
  return table[String(value)] || '';
};

/* ----------- Provenance action rendering (mirrors verifier) ----------- */

const ACTION_INFO: Record<string, { icon: string; description: string }> = {
  'c2pa.opened': { icon: '📂', description: 'Opened a pre-existing file' },
  'c2pa.created': { icon: '✨', description: 'Created new content' },
  'c2pa.color_adjustments': { icon: '🎨', description: 'Color adjustments' },
  'c2pa.cropped': { icon: '✂️', description: 'Used cropping tools, reducing or expanding visible content area' },
  'c2pa.drawing': { icon: '✏️', description: 'Used tools like pencils, brushes, erasers, or shape, path, or pen tools' },
  'c2pa.resized': { icon: '🔍', description: 'Changed dimensions or file size' },
  'c2pa.filtered': { icon: '🔮', description: 'Applied filters or effects' },
  'c2pa.edited': { icon: '📝', description: 'Edited the file' },
  'c2pa.reformatted': { icon: '🔄', description: 'Changed the file format' },
  'c2pa.published': { icon: '🚀', description: 'Published the content' },
};

// Adobe Camera Raw parameter names to user-friendly labels — same map
// the verifier uses, so both demos tell the same story for the same file.
const ACR_PARAMETERS: Record<string, string> = {
  Blacks2012: 'Blacks', Clarity2012: 'Clarity', Dehaze: 'Dehaze', Exposure2012: 'Exposure',
  Highlights2012: 'Highlights', Shadows2012: 'Shadows', Whites2012: 'Whites', Contrast2012: 'Contrast',
  Saturation: 'Saturation', Vibrance: 'Vibrance', Temperature: 'Temperature', Tint: 'Tint',
  LensProfileEnable: 'Lens Profile Correction', Texture: 'Texture', Sharpness: 'Sharpness',
  LuminanceSmoothing: 'Luminance Smoothing (Noise Reduction)', ColorNoiseReduction: 'Color Noise Reduction',
  'Look Table': 'Look/Preset', 'Point Curve': 'Tone Curve', Masking: 'Masking',
  PostCropVignetteAmount: 'Post-Crop Vignette', GrainAmount: 'Grain Amount', Defringe: 'Defringe',
  PerspectiveRotate: 'Perspective Rotation', PerspectiveVertical: 'Perspective Vertical',
  PerspectiveHorizontal: 'Perspective Horizontal', PerspectiveScale: 'Perspective Scale',
  HueAdjustmentRed: 'Red Hue', HueAdjustmentOrange: 'Orange Hue', HueAdjustmentYellow: 'Yellow Hue',
  HueAdjustmentGreen: 'Green Hue', HueAdjustmentAqua: 'Aqua Hue', HueAdjustmentBlue: 'Blue Hue',
  HueAdjustmentPurple: 'Purple Hue', HueAdjustmentMagenta: 'Magenta Hue',
  SaturationAdjustmentRed: 'Red Saturation', SaturationAdjustmentOrange: 'Orange Saturation',
  SaturationAdjustmentYellow: 'Yellow Saturation', SaturationAdjustmentGreen: 'Green Saturation',
  SaturationAdjustmentAqua: 'Aqua Saturation', SaturationAdjustmentBlue: 'Blue Saturation',
  SaturationAdjustmentPurple: 'Purple Saturation', SaturationAdjustmentMagenta: 'Magenta Saturation',
  LuminanceAdjustmentRed: 'Red Luminance', LuminanceAdjustmentOrange: 'Orange Luminance',
  LuminanceAdjustmentYellow: 'Yellow Luminance', LuminanceAdjustmentGreen: 'Green Luminance',
  LuminanceAdjustmentAqua: 'Aqua Luminance', LuminanceAdjustmentBlue: 'Blue Luminance',
  LuminanceAdjustmentPurple: 'Purple Luminance', LuminanceAdjustmentMagenta: 'Magenta Luminance',
};

const actionLabel = (action: string): string => {
  const name = action.replace('c2pa.', '').replace(/_/g, ' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
};

const formatActionParameters = (parameters?: Record<string, string | number>): string | null => {
  if (!parameters || Object.keys(parameters).length === 0) return null;

  const acrKey = parameters['com.adobe.acr'];
  const acrValue = parameters['com.adobe.acr.value'];
  if (acrKey !== undefined && acrValue !== undefined) {
    const key = String(acrKey);
    const value = String(acrValue);
    const friendlyName = ACR_PARAMETERS[key] || key;
    if (value === 'Masking changed') return 'Masking was modified';
    if (value.includes('Changed')) return `${friendlyName} was modified`;
    if (key === 'LensProfileEnable' && value === '1') return `${friendlyName} enabled`;

    let formattedValue: string = value;
    const numVal = parseFloat(value);
    if (!Number.isNaN(numVal)) {
      formattedValue = key === 'Exposure2012' && Math.abs(numVal) > 10 ? (numVal / 100).toFixed(2) : value;
      if (numVal > 0 && !['Masking', 'Look Table', 'Point Curve', 'LensProfileEnable'].includes(key)) {
        formattedValue = `+${formattedValue}`;
      }
    }
    return `${friendlyName}: ${formattedValue}`;
  }

  if (parameters.ingredients) return 'Opened source file';

  const parts: string[] = [];
  for (const [key, value] of Object.entries(parameters)) {
    if (key.startsWith('com.')) continue;
    parts.push(`${key}: ${value}`);
  }
  return parts.length ? parts.join(', ') : null;
};

/* ----------------------------- Sections ------------------------------- */

const SectionTitle = ({ children }: { children: string }) => (
  <div className="info-panel-section-title">{children}</div>
);

const Rows = ({ rows }: { rows: RowData[] }) => {
  const validRows = rows.filter((r) => r.value !== '' && r.value !== undefined && r.value !== null);
  if (validRows.length === 0) return null;
  return (
    <div className="info-panel-details">
      {validRows.map((row, i) => (
        <div className="info-panel-row" key={i}>
          <span className="info-panel-label">{row.label}</span>
          <span className="info-panel-value">{row.value}</span>
        </div>
      ))}
    </div>
  );
};

/* ------------------------- Status card -------------------------------- */

const STATUS_PRESENTATION: Record<string, { cls: string; value: string }> = {
  trusted: { cls: 'verified', value: 'Authenticity Verified' },
  valid_untrusted: { cls: 'warning', value: 'Valid signature; signer not trusted' },
  invalid: { cls: 'invalid', value: 'Invalid credentials' },
  no_manifest: { cls: 'unverified', value: 'Not Found' },
};

const StatusCard = ({ credentials, pending }: { credentials?: CredentialsInfo; pending?: boolean }) => {
  if (pending && !credentials) {
    return (
      <div className="cc-status-card cc-status-pending">
        <div className="cc-status-header">
          <div className="cc-status-icon" aria-hidden="true" />
          <div className="cc-status-title">
            <span className="cc-status-label">Content Credentials</span>
            <span className="cc-status-value">Verifying…</span>
          </div>
        </div>
      </div>
    );
  }
  if (!credentials) return null;

  const status = credentials.status || 'no_manifest';
  const presentation = STATUS_PRESENTATION[status] || STATUS_PRESENTATION.no_manifest;
  // Only the no-manifest state carries a description; the entry count was
  // dropped because the Provenance History section already enumerates them.
  const description = status === 'no_manifest'
    ? 'No Content Credentials detected in this image'
    : '';

  return (
    <div className={`cc-status-card ${presentation.cls}`}>
      <div className="cc-status-header">
        <div className="cc-status-icon" aria-hidden="true" />
        <div className="cc-status-title">
          <span className="cc-status-label">Content Credentials</span>
          <span className="cc-status-value">{presentation.value}</span>
        </div>
      </div>
      {description && <p className="cc-status-description">{description}</p>}
    </div>
  );
};

const DigitalSourceCard = ({ credentials, pending }: { credentials?: CredentialsInfo; pending?: boolean }) => {
  if (!credentials?.digitalSource) {
    /* While verification is in flight the digital source is unknown, but the
       row's geometry is not — it is always the same single-line card. Render
       the shell with a static striped bar where the value will land so the
       sections below never move when the data arrives. Once verification
       settles without a digital source (unsigned images), the row is simply
       absent — there is nothing to disclose. */
    if (!pending) return null;
    return (
      <div className="cc-status-card digital-source-card cc-status-pending">
        <div className="cc-status-header">
          <div className="cc-status-icon" aria-hidden="true" />
          <div className="cc-status-title">
            <span className="cc-status-label">Digital Source</span>
            <span className="cc-status-value"><span className="cc-skeleton-bar" /></span>
          </div>
        </div>
      </div>
    );
  }
  const isAi = credentials.digitalSourceCode === 'trainedAlgorithmicMedia' || credentials.digitalSourceCode === 'algorithmicallyEnhanced';
  return (
    <div className={`cc-status-card digital-source-card ${isAi ? 'ai-generated' : 'verified'}`}>
      <div className="cc-status-header">
        <div className="cc-status-icon" aria-hidden="true" />
        <div className="cc-status-title">
          <span className="cc-status-label">Digital Source</span>
          <span className="cc-status-value">{credentials.digitalSource}</span>
        </div>
      </div>
    </div>
  );
};

/* ------------------------- Provenance timeline ------------------------ */

function renderProvenanceEntry(entry: ProvenanceEntry, key: number) {
  if (entry.name === 'Action' && entry.action) {
    const info = ACTION_INFO[entry.action];
    const icon = info?.icon || '📋';
    const description = formatActionParameters(entry.parameters) || info?.description || entry.action;
    return (
      <li className="provenance-item" key={key}>
        <strong>{icon} {actionLabel(entry.action)}</strong>
        <p>{description}</p>
        {entry.software && <p className="timestamp">Tool: {entry.software}</p>}
      </li>
    );
  }
  if (entry.name === 'Ingredient') {
    return (
      <li className="provenance-item verified" key={key}>
        <strong>📸 Original Image</strong>
        <p>Source image with embedded C2PA metadata</p>
        {entry.relationship && <p className="timestamp">Relationship: {entry.relationship}</p>}
      </li>
    );
  }
  if (entry.trust) {
    return (
      <li className={`provenance-item ${entry.trust.startsWith('Trusted') ? 'verified' : ''}`} key={key}>
        <strong>🔏 Signer Trust</strong>
        <p>{entry.trust}</p>
      </li>
    );
  }
  if (entry.verification) {
    return (
      <li className={`provenance-item ${entry.verification.includes('Valid') ? 'verified' : ''}`} key={key}>
        <strong>✓ Verification</strong>
        <p>{entry.verification}</p>
        {entry.issuer && <p className="timestamp">Issuer: {entry.issuer}</p>}
      </li>
    );
  }
  if (entry.generator) {
    return (
      <li className="provenance-item" key={key}>
        <strong>⚙️ Claim Generator</strong>
        <p>{entry.generator}</p>
      </li>
    );
  }
  if (entry.issuer && entry.name === 'Issued By') {
    return (
      <li className="provenance-item" key={key}>
        <strong>🏛️ Issued By</strong>
        <p>{entry.issuer}</p>
      </li>
    );
  }
  if (entry.date && entry.name === 'Issued On') {
    return (
      <li className="provenance-item" key={key}>
        <strong>📅 Issued On</strong>
        <p>{entry.date}</p>
      </li>
    );
  }
  if (entry.author) {
    return (
      <li className="provenance-item verified" key={key}>
        <strong>👤 Author</strong>
        <p>{entry.author}</p>
      </li>
    );
  }
  return null;
}

const ProvenanceTimeline = ({ entries, authorHandled }: { entries: ProvenanceEntry[]; authorHandled: boolean }) => {
  const [expanded, setExpanded] = useState(false);
  // Author rows are lifted into the Creator Information section when the
  // assertion carries rich details, mirroring the verifier. Bare author
  // rows (no details) stay in the timeline.
  const filtered = entries.filter((entry) => !(authorHandled && entry.name === 'Author'));
  if (filtered.length === 0) return null;

  // Mirror the verifier's collapse: when there are 6+ rows, the first
  // three and the final Verification row stay visible and the middle
  // actions collapse behind a "+N more entries" toggle.
  const shouldCollapse = filtered.length >= 6;
  const head = shouldCollapse ? filtered.slice(0, 3) : filtered;
  const middle = shouldCollapse ? filtered.slice(3, -1) : [];
  const last = shouldCollapse ? filtered[filtered.length - 1] : null;
  const hiddenCount = middle.length;

  let key = 0;
  const renderEntry = (entry: ProvenanceEntry) => {
    key += 1;
    return renderProvenanceEntry(entry, key);
  };

  return (
    <div className="info-panel-section provenance-section">
      <SectionTitle>Provenance History</SectionTitle>
      <ul className="provenance-list">
        {head.map(renderEntry)}
        {expanded && middle.map(renderEntry)}
        {shouldCollapse && (
          <li className="provenance-item expand-toggle" key="toggle">
            <button className="expand-btn" type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
              <span>{expanded ? 'Show less' : `+${hiddenCount} more entries`}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"
                style={{ transform: expanded ? 'rotate(180deg)' : undefined }}>
                <polyline points="6 9 12 15 18 9"></polyline>
              </svg>
            </button>
          </li>
        )}
        {last && renderEntry(last)}
      </ul>
    </div>
  );
};

/* --------------------------- Social icons ----------------------------- */

const SOCIAL_ICON_PATHS: Record<string, { path: string; viewBox: string; label: string }> = {
  instagram: {
    viewBox: '0 0 256 256',
    label: 'Instagram',
    path: 'M127.999746,23.06353 C162.177385,23.06353 166.225393,23.1936027 179.722476,23.8094161 C192.20235,24.3789926 198.979853,26.4642218 203.490736,28.2166477 C209.464938,30.5386501 213.729395,33.3128586 218.208268,37.7917319 C222.687141,42.2706052 225.46135,46.5350617 227.782844,52.5092638 C229.535778,57.0201472 231.621007,63.7976504 232.190584,76.277016 C232.806397,89.7746075 232.93647,93.8226147 232.93647,128.000254 C232.93647,162.177893 232.806397,166.225901 232.190584,179.722984 C231.621007,192.202858 229.535778,198.980361 227.782844,203.491244 C225.46135,209.465446 222.687141,213.729903 218.208268,218.208776 C213.729395,222.687649 209.464938,225.461858 203.490736,227.783352 C198.979853,229.536286 192.20235,231.621516 179.722476,232.191092 C166.227425,232.806905 162.179418,232.936978 127.999746,232.936978 C93.8200742,232.936978 89.772067,232.806905 76.277016,232.191092 C63.7971424,231.621516 57.0196391,229.536286 52.5092638,227.783352 C46.5345536,225.461858 42.2700971,222.687649 37.7912238,218.208776 C33.3123505,213.729903 30.538142,209.465446 28.2166477,203.491244 C26.4637138,198.980361 24.3784845,192.202858 23.808908,179.723492 C23.1930946,166.225901 23.0630219,162.177893 23.0630219,128.000254 C23.0630219,93.8226147 23.1930946,89.7746075 23.808908,76.2775241 C24.3784845,63.7976504 26.4637138,57.0201472 28.2166477,52.5092638 C30.538142,46.5350617 33.3123505,42.2706052 37.7912238,37.7917319 C42.2700971,33.3128586 46.5345536,30.5386501 52.5092638,28.2166477 C57.0196391,26.4642218 63.7971424,24.3789926 76.2765079,23.8094161 C89.7740994,23.1936027 93.8221066,23.06353 127.999746,23.06353 M127.999746,0 C93.2367791,0 88.8783247,0.147348072 75.2257637,0.770274749 C61.601148,1.39218523 52.2968794,3.55566141 44.1546281,6.72008828 C35.7374966,9.99121548 28.5992446,14.3679613 21.4833489,21.483857 C14.3674532,28.5997527 9.99070739,35.7380046 6.71958019,44.1551362 C3.55515331,52.2973875 1.39167714,61.6016561 0.769766653,75.2262718 C0.146839975,88.8783247 0,93.2372872 0,128.000254 C0,162.763221 0.146839975,167.122183 0.769766653,180.774236 C1.39167714,194.398852 3.55515331,203.703121 6.71958019,211.845372 C9.99070739,220.261995 14.3674532,227.400755 21.4833489,234.516651 C28.5992446,241.632547 35.7374966,246.009293 44.1546281,249.28042 C52.2968794,252.444847 61.601148,254.608323 75.2257637,255.230233 C88.8783247,255.85316 93.2367791,256 127.999746,256 C162.762713,256 167.121675,255.85316 180.773728,255.230233 C194.398344,254.608323 203.702613,252.444847 211.844864,249.28042 C220.261995,246.009293 227.400247,241.632547 234.516143,234.516651 C241.632039,227.400755 246.008785,220.262503 249.279912,211.845372 C252.444339,203.703121 254.607815,194.398852 255.229725,180.774236 C255.852652,167.122183 256,162.763221 256,128.000254 C256,93.2372872 255.852652,88.8783247 255.229725,75.2262718 C254.607815,61.6016561 252.444339,52.2973875 249.279912,44.1551362 C246.008785,35.7380046 241.632039,28.5997527 234.516143,21.483857 C227.400247,14.3679613 220.261995,9.99121548 211.844864,6.72008828 C203.702613,3.55566141 194.398344,1.39218523 180.773728,0.770274749 C167.121675,0.147348072 162.762713,0 127.999746,0 Z M127.999746,62.2703115 C91.698262,62.2703115 62.2698034,91.69877 62.2698034,128.000254 C62.2698034,164.301738 91.698262,193.730197 127.999746,193.730197 C164.30123,193.730197 193.729689,164.301738 193.729689,128.000254 C193.729689,91.69877 164.30123,62.2703115 127.999746,62.2703115 Z M127.999746,170.667175 C104.435741,170.667175 85.3328252,151.564259 85.3328252,128.000254 C85.3328252,104.436249 104.435741,85.3333333 127.999746,85.3333333 C151.563751,85.3333333 170.666667,104.436249 170.666667,128.000254 C170.666667,151.564259 151.563751,170.667175 127.999746,170.667175 Z M211.686338,59.6734287 C211.686338,68.1566129 204.809755,75.0337031 196.326571,75.0337031 C187.843387,75.0337031 180.966297,68.1566129 180.966297,59.6734287 C180.966297,51.1902445 187.843387,44.3136624 196.326571,44.3136624 C204.809755,44.3136624 211.686338,51.1902445 211.686338,59.6734287 Z',
  },
  twitter: {
    viewBox: '0 0 24 24',
    label: 'X',
    path: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
  },
  x: {
    viewBox: '0 0 24 24',
    label: 'X',
    path: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
  },
  linkedin: {
    viewBox: '0 0 24 24',
    label: 'LinkedIn',
    path: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.447-2.136 2.943v5.663H9.35V9h3.414v1.561h.049c.476-.9 1.637-1.85 3.37-1.85 3.602 0 4.268 2.37 4.268 5.455v6.286zM5.337 7.433a2.062 2.062 0 1 1 0-4.124 2.062 2.062 0 0 1 0 4.124zM7.119 20.452H3.554V9h3.565v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
  },
};

const SocialLinks = ({ links }: { links: Record<string, string> }) => {
  const entries = Object.entries(links).filter(([platform]) => SOCIAL_ICON_PATHS[platform]);
  if (entries.length === 0) return null;
  return (
    <div className="creator-social-links">
      {entries.map(([platform, url]) => {
        const icon = SOCIAL_ICON_PATHS[platform];
        return (
          <a key={platform} href={url} target="_blank" rel="noopener noreferrer" className="creator-social-link" aria-label={`${icon.label} profile`}>
            <svg viewBox={icon.viewBox} width="16" height="16" aria-hidden="true">
              <path fill="currentColor" d={icon.path} />
            </svg>
          </a>
        );
      })}
    </div>
  );
};

/* ------------------------------ Panel --------------------------------- */

export default function InfoPanel({ metadata, imageSrc, onClose, credentialsPending = false, isVisible = false }: Props) {
  const photo = metadata.photography || {};
  const exif = metadata.exif || {};
  const iptc = metadata.iptc || {};
  const credentials = metadata.credentials;
  const creatorInfo = credentials?.creatorInfo;

  const verifierUrl = `https://c2pa.creds.im/app/?uri=${encodeURIComponent(resolveImageUri(imageSrc))}`;

  /* IPTC Metadata — leads the panel, mirroring the verifier. */
  const iptcTitle = clean(iptc.title);
  const iptcDescription = clean(iptc.description) || clean(photo.description);
  const iptcLocation = [clean(iptc.location), clean(iptc.city)].filter(Boolean).join(', ');
  const iptcKeywords = Array.isArray(iptc.keywords) ? iptc.keywords.join(', ') : clean(iptc.keywords);
  const hasIptc = Boolean(iptcTitle || iptcDescription || iptcLocation || iptcKeywords);

  /* Creator Information — C2PA author assertion preferred, EXIF fallback. */
  const creatorName = clean(creatorInfo?.name) || formatArtist(photo.artist || exif.Artist);
  const creatorRows: RowData[] = [
    { label: 'Name', value: creatorName },
    { label: 'Job title', value: clean(creatorInfo?.jobTitle) },
    { label: 'Organization', value: clean(creatorInfo?.worksFor) },
    { label: 'Email', value: clean(creatorInfo?.email) },
    { label: 'Phone', value: clean(creatorInfo?.telephone) },
    { label: 'Copyright', value: clean(photo.copyright) || clean(exif.Copyright) },
  ];

  /* Source Image — the verifier shows the loaded image itself; here the
     carousel image doubles as the source, requested small. */
  const capturedDate = clean(photo.date_original);
  const digitizedDate = clean((photo as Record<string, unknown>).date_digitized as string | undefined);
  const dimensions = (metadata.width && metadata.height) ? `${metadata.width} × ${metadata.height}` : '';
  const filesize = formatBytes(metadata.bytes);

  /* EXIF Metadata groups, mirroring the verifier's three tech-groups. */
  const cameraRows: RowData[] = [
    { label: 'Camera Make', value: clean(photo.camera_make) },
    { label: 'Camera Model', value: clean(photo.camera_model) },
    { label: 'Lens', value: clean(photo.lens_model) },
  ];
  const exposureRows: RowData[] = [
    { label: 'Aperture', value: clean(photo.aperture) },
    { label: 'Shutter', value: clean(photo.shutter_speed) },
    { label: 'ISO', value: clean(photo.iso) },
    { label: 'Focal Length', value: clean(photo.focal_length) },
    { label: 'Exposure Mode', value: mappedExif(exif.ExposureMode, EXPOSURE_MODES) },
    { label: 'White Balance', value: mappedExif(exif.WhiteBalance, WHITE_BALANCE) },
    { label: 'Flash', value: mappedExif(exif.Flash, FLASH_STATES) },
  ];
  const resolutionUnit = exif.ResolutionUnit === 2 || exif.ResolutionUnit === '2' ? 'DPI' : 'DPCM';
  const imageRows: RowData[] = [
    { label: 'Dimensions', value: dimensions },
    { label: 'Resolution', value: (exif.XResolution && exif.YResolution) ? `${exif.XResolution} × ${exif.YResolution} ${resolutionUnit}` : '' },
    { label: 'Color Space', value: clean((photo as Record<string, unknown>).color_space as string | undefined) || (String(exif.ColorSpace) === '1' ? 'sRGB' : '') },
    { label: 'Color Profile', value: clean((photo as Record<string, unknown>).color_profile as string | undefined) },
    { label: 'Software', value: clean(exif.Software) },
  ];

  const hasExif = [...cameraRows, ...exposureRows, ...imageRows].some((row) => row.value !== '' && row.value !== undefined);

  return (
    <div
      className={`carousel-info-panel${isVisible ? " is-visible" : ""}`}
      aria-hidden={!isVisible}
      inert={isVisible ? undefined : true}
    >
      {/* 1 — Content Credentials lockup; always rendered so the logo is
          present whether or not the image carries credentials. The close
          button shares this flex row so logo and button align on one
          horizontal axis instead of the button floating above the logo. */}
      <div className="credential-header">
        <a href="https://contentcredentials.org/about/" target="_blank" rel="noopener noreferrer" className="image-credential-link">
          <img src="/assets/content_credentials_logo.svg" alt="Content Credentials" className="image-credential-logo" width="196" height="27" />
        </a>
        {onClose && (
          <button
            type="button"
            className="info-panel-close"
            onClick={onClose}
            aria-label="Close image info"
            title="Close"
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <line x1="3" y1="3" x2="13" y2="13" />
              <line x1="13" y1="3" x2="3" y2="13" />
            </svg>
          </button>
        )}
      </div>

      {/* 2 — Status card */}
      <div className="info-panel-section cc-status-section">
        <StatusCard credentials={credentials} pending={credentialsPending} />
      </div>

      {/* 3 — Digital Source */}
      {(credentialsPending || credentials?.digitalSource) && (
        <div className="info-panel-section digital-source-section">
          <DigitalSourceCard credentials={credentials} pending={credentialsPending} />
        </div>
      )}

      {/* 4 — Source Image */}
      <div className="info-panel-section overview-section">
        <div className="overview-header">
          <SectionTitle>Source Image</SectionTitle>
          {metadata.format && <span className="file-badge">{metadata.format}</span>}
        </div>
        <div className="thumbnail-container">
          {(() => {
            /* While verification is in flight there is no embedded claim
               thumbnail yet — show a striped placeholder rather than the
               transformed carousel image, so the panel doesn't paint one
               image and then jump to a different one when the manifest
               arrives. Once verification settles (or fails), fall back to
               the transformed image if no claim thumbnail exists. Both
               states carry the catalogued aspect ratio inline, so the box
               never changes size across the swap — the rows below are
               frozen in place from the first paint. */
            const thumbnailSrc = credentials?.thumbnail || (!credentialsPending ? cfImageUrl(imageSrc, 320) : '');
            const aspect = metadata.width && metadata.height
              ? `${metadata.width} / ${metadata.height}`
              : undefined;
            const aspectStyle = aspect ? { aspectRatio: aspect } : undefined;
            if (thumbnailSrc) {
              return (
                <img
                  className="thumbnail"
                  src={thumbnailSrc}
                  style={aspectStyle}
                  alt="Source image thumbnail"
                  loading="lazy"
                  decoding="async"
                />
              );
            }
            return (
              <div
                className="thumbnail-placeholder"
                style={aspectStyle}
                role="img"
                aria-label="Verifying source image"
              />
            );
          })()}
        </div>
        <div className="info-panel-details overview-rows">
          {dimensions && (
            <div className="info-panel-row">
              <span className="info-panel-label">Dimensions</span>
              <span className="info-panel-value">{dimensions}</span>
            </div>
          )}
          {filesize && (
            <div className="info-panel-row">
              <span className="info-panel-label">File Size</span>
              <span className="info-panel-value">{filesize}</span>
            </div>
          )}
          {capturedDate && (
            <div className="info-panel-row">
              <span className="info-panel-label">Captured</span>
              <span className="info-panel-value">{capturedDate}</span>
            </div>
          )}
          {digitizedDate && (
            <div className="info-panel-row">
              <span className="info-panel-label">Digitized</span>
              <span className="info-panel-value">{digitizedDate}</span>
            </div>
          )}
        </div>
      </div>

      {/* 5 — Provenance History */}
      {credentials?.provenance && (
        <ProvenanceTimeline entries={credentials.provenance} authorHandled={Boolean(creatorInfo)} />
      )}

      {/* 6 — EXIF Metadata */}
      {hasExif && (
        <div className="info-panel-section technical-section">
          <SectionTitle>EXIF Metadata</SectionTitle>
          <div className="tech-group">
            <h3 className="tech-group-title">Camera &amp; Lens</h3>
            <Rows rows={cameraRows} />
          </div>
          <div className="tech-group">
            <h3 className="tech-group-title">Exposure Settings</h3>
            <Rows rows={exposureRows} />
          </div>
          <div className="tech-group">
            <h3 className="tech-group-title">Image Properties</h3>
            <Rows rows={imageRows} />
          </div>
        </div>
      )}

      {/* 7 — IPTC Metadata (mirrors the verifier: editorial metadata
          sits below the credentials stack) */}
      {hasIptc && (
        <div className="info-panel-section iptc-section">
          <SectionTitle>IPTC Metadata</SectionTitle>
          {iptcTitle && <h3 className="iptc-title">{iptcTitle}</h3>}
          {iptcDescription && <p className="description-text">{iptcDescription}</p>}
          {iptcLocation && <p className="iptc-location">📍 {iptcLocation}</p>}
          {iptcKeywords && <p className="iptc-keywords"><strong>Keywords:</strong> {iptcKeywords}</p>}
        </div>
      )}

      {/* 8 — Creator Information */}
      <div className="info-panel-section creator-section">
        <SectionTitle>Creator Information</SectionTitle>
        <Rows rows={creatorRows} />
        {creatorInfo?.url && (
          <div className="info-panel-details">
            <div className="info-panel-row">
              <span className="info-panel-label">Website</span>
              <span className="info-panel-value">
                <a href={creatorInfo.url} target="_blank" rel="noopener noreferrer">
                  {creatorInfo.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                </a>
              </span>
            </div>
          </div>
        )}
        {creatorInfo?.socialLinks && <SocialLinks links={creatorInfo.socialLinks} />}
      </div>


      {/* Full verifier link — this site is the demo; the reader can open
          the same image in the hosted viewer to explore further. */}
      <a className="info-panel-verifier-link" href={verifierUrl} target="_blank" rel="noopener noreferrer">
        Open full verifier in a new tab
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M7 17L17 7M7 7h10v10" />
        </svg>
      </a>
    </div>
  );
}
