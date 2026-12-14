/**
 * Crisp inline vector SVG emblem logo for "Dream Park Juba"
 * Used on Restaurant & Park Cashier receipts (both live preview and printed output)
 * so the logo renders sharply at any DPI and works 100% offline.
 */

export function buildDreamParkJubaLogoSvg(options?: {
  height?: number;
  compact?: boolean;
}): string {
  const height = options?.height ?? 44;
  const width = Math.round(height * 3.9);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 66" width="${width}" height="${height}" role="img" aria-label="Dream Park Juba Logo" style="display:inline-block;vertical-align:middle;max-width:100%;height:${height}px;width:auto;">
  <defs>
    <linearGradient id="dpjGold" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f59e0b" />
      <stop offset="50%" stop-color="#fbbf24" />
      <stop offset="100%" stop-color="#b45309" />
    </linearGradient>
    <linearGradient id="dpjEmerald" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#065f46" />
      <stop offset="100%" stop-color="#0f766e" />
    </linearGradient>
  </defs>
  <rect x="2" y="3" width="256" height="60" rx="14" fill="#ffffff" stroke="url(#dpjGold)" stroke-width="2.2" />
  <rect x="6" y="7" width="52" height="52" rx="11" fill="url(#dpjEmerald)" />
  <circle cx="32" cy="27" r="13" fill="none" stroke="url(#dpjGold)" stroke-width="2" />
  <path d="M32 16 L34.8 23.4 L42.5 23.8 L36.4 28.4 L38.5 35.8 L32 31.4 L25.5 35.8 L27.6 28.4 L21.5 23.8 L29.2 23.4 Z" fill="url(#dpjGold)" />
  <path d="M16 46 Q32 39 48 46" fill="none" stroke="#a7f3d0" stroke-width="2.2" stroke-linecap="round" />
  <text x="68" y="31" font-family="Georgia, 'Times New Roman', serif" font-size="22" font-weight="900" letter-spacing="0.4" fill="#064e3b">Dream Park</text>
  <line x1="68" y1="38" x2="244" y2="38" stroke="url(#dpjGold)" stroke-width="1.5" />
  <text x="156" y="54" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="13" font-weight="900" letter-spacing="5" fill="#b45309">J U B A</text>
</svg>`;
}
