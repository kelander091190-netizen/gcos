/**
 * Public storefront display safety. Only real, server-provided references may
 * become an image src; anything else yields null so the caller renders an
 * explicit neutral empty state instead of a fabricated cover.
 */
export function safePublicImageUrl(ref: string | null | undefined): string | null {
  if (typeof ref !== 'string') return null;
  const value = ref.trim();
  if (!value) return null;
  // https absolute or site-relative single-slash path. No javascript:/data:/
  // protocol-relative //, no whitespace, no object-store paths.
  if (/^https:\/\/[^\s]+$/i.test(value)) return value;
  if (/^\/(?!\/)[^\s]*$/.test(value)) return value;
  return null;
}
