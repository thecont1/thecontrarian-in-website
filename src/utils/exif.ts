import type { ImageMetadata } from './verify-result.js';

export type ExifMetadata = ImageMetadata;

export function getCameraInfo(metadata: ExifMetadata): string {
  const photo = metadata.photography;
  if (!photo) return '';
  const make = String(photo.camera_make || '');
  const model = String(photo.camera_model || '');
  if (make && model) return `${make} ${model}`;
  return make || model;
}

export function getCameraSettings(metadata: ExifMetadata): string {
  const photo = metadata.photography;
  if (!photo) return '';
  return [
    photo.aperture,
    photo.shutter_speed,
    photo.iso ? `ISO ${photo.iso}` : '',
    photo.focal_length,
  ].filter(Boolean).join(' • ');
}

export function getImageCaption(metadata: ExifMetadata | null | undefined): string {
  if (!metadata) return '';
  const iptc = metadata.iptc || {};
  const photo = metadata.photography || {};
  return String(iptc.title || iptc.description || photo.title || photo.description || '');
}
