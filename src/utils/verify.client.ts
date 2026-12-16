import { resolveImageUri } from './api.js';
import { normalizeVerifyResult, type ImageMetadata, type VerifyResult } from './verify-result.js';

type EmbedRuntime = {
  open: (image: HTMLImageElement | string) => Promise<unknown> | unknown;
  verify: (image: HTMLImageElement | string) => Promise<VerifyResult>;
  mini: (image: HTMLImageElement | string) => Promise<unknown>;
  init: (config?: Record<string, unknown>) => EmbedRuntime;
};

declare global {
  interface Window { C2PAEmbed?: EmbedRuntime; }
}

function runtime(): EmbedRuntime | null {
  return typeof window !== 'undefined' && window.C2PAEmbed ? window.C2PAEmbed : null;
}

function normalizeInput(image: string | HTMLImageElement): string | HTMLImageElement {
  return typeof image === 'string' ? resolveImageUri(image) : image;
}

/** Fetch descriptive Image Info from the embed’s full VerifyResult endpoint. */
export async function getImageMetadataClient(image: string | HTMLImageElement): Promise<ImageMetadata | null> {
  const client = runtime();
  if (!client) return null;
  try {
    const input = normalizeInput(image);
    const result = await client.verify(input);
    const url = typeof input === 'string' ? input : (input.currentSrc || input.src);
    return normalizeVerifyResult(result, url);
  } catch {
    return null;
  }
}

/** Open the hosted embed’s accessible in-page details overlay. */
export function openC2PAOverlay(image: string | HTMLImageElement): void {
  const client = runtime();
  if (!client) {
    console.warn('C2PA Verify embed is not available on this page.');
    return;
  }
  try { void client.open(normalizeInput(image)); }
  catch (error) { console.warn('Could not open C2PA details:', error); }
}
