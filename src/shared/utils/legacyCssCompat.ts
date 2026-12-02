/**
 * Legacy Browser CSS Compatibility Transformer (Chrome 70–110 / Safari 13–15 / Firefox 75–112)
 *
 * Tailwind CSS v4 emits CSS Color 4 features that older Chrome versions (e.g. Chrome 109 on
 * Windows 7/8 or older POS terminals) do not understand:
 *   1. `oklch(...)` and `oklab(...)` color functions (Chrome 111+)
 *   2. `color-mix(in oklab, ...)` wrapped in `@supports (color: color-mix(in lab, red, red))`
 *      whose fallback is 100% opaque solid color (causing invisible text on badges/buttons!)
 *   3. `in oklab` / `in oklch` gradient interpolation syntax (Chrome 111+)
 *
 * This transformer rewrites those constructs at Vite transform & bundle time into universal
 * sRGB `#rrggbb` / `rgba(r, g, b, a)` / `rgba(var(--...-rgb), a)` declarations while keeping
 * all 6 dynamic themes working seamlessly in both legacy and modern browsers.
 */

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function linearToSrgbByte(c: number): number {
  const clamped = clamp01(c);
  const srgb =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(clamp01(srgb) * 255);
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0");
}

function formatAlpha(a: number): string {
  const clamped = clamp01(a);
  if (clamped >= 0.9999) return "1";
  if (clamped <= 0.0001) return "0";
  return Number(clamped.toFixed(4)).toString();
}

function parsePercentageOrNumber(raw: string, hundredBase: number): number {
  const s = raw.trim();
  if (s.endsWith("%")) {
    return (parseFloat(s.slice(0, -1)) / 100) * hundredBase;
  }
  return parseFloat(s);
}

function parseAngleDegrees(raw: string): number {
  const s = raw.trim().toLowerCase();
  if (s === "none") return 0;
  if (s.endsWith("deg")) return parseFloat(s.slice(0, -3));
  if (s.endsWith("rad")) return (parseFloat(s.slice(0, -3)) * 180) / Math.PI;
  if (s.endsWith("grad")) return parseFloat(s.slice(0, -4)) * 0.9;
  if (s.endsWith("turn")) return parseFloat(s.slice(0, -4)) * 360;
  return parseFloat(s);
}

export function oklabToSrgb(
  L: number,
  a: number,
  b: number,
  alpha = 1,
): { r: number; g: number; b: number; alpha: number; css: string } {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const r = linearToSrgbByte(lr);
  const g = linearToSrgbByte(lg);
  const bl = linearToSrgbByte(lb);
  const normAlpha = clamp01(alpha);

  const css =
    normAlpha >= 0.9999
      ? `#${toHexByte(r)}${toHexByte(g)}${toHexByte(bl)}`
      : `rgba(${r}, ${g}, ${bl}, ${formatAlpha(normAlpha)})`;

  return { r, g, b: bl, alpha: normAlpha, css };
}

export function oklchToSrgb(
  L: number,
  C: number,
  Hdeg: number,
  alpha = 1,
): { r: number; g: number; b: number; alpha: number; css: string } {
  const hRad = (Hdeg * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);
  return oklabToSrgb(L, a, b, alpha);
}

function parseHexToRgbTriplet(hex: string): string | null {
  const raw = hex.trim().replace(/^#/, "");
  if (raw.length === 3) {
    const r = parseInt(raw[0] + raw[0], 16);
    const g = parseInt(raw[1] + raw[1], 16);
    const b = parseInt(raw[2] + raw[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `${r}, ${g}, ${b}`;
    }
  } else if (raw.length === 6) {
    const r = parseInt(raw.slice(0, 2), 16);
    const g = parseInt(raw.slice(2, 4), 16);
    const b = parseInt(raw.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `${r}, ${g}, ${b}`;
    }
  }
  return null;
}

function replaceOklchAndOklab(css: string): string {
  // Replace oklch(L C H [/ A])
  let out = css.replace(/oklch\(\s*([^)]+?)\s*\)/gi, (match, inner: string) => {
    if (inner.includes("var(") || inner.includes("from ")) return match;
    const [coordsPart, alphaPart] = inner.split("/");
    const parts = coordsPart.trim().split(/\s+/);
    if (parts.length < 3) return match;
    const L = parsePercentageOrNumber(parts[0], 1);
    const C = parts[1].endsWith("%")
      ? (parseFloat(parts[1]) / 100) * 0.4
      : parseFloat(parts[1]);
    const H = parseAngleDegrees(parts[2]);
    const alpha =
      alphaPart !== undefined ? parsePercentageOrNumber(alphaPart, 1) : 1;
    if ([L, C, H, alpha].some((n) => Number.isNaN(n))) return match;
    return oklchToSrgb(L, C, H, alpha).css;
  });

  // Replace oklab(L a b [/ A])
  out = out.replace(/oklab\(\s*([^)]+?)\s*\)/gi, (match, inner: string) => {
    if (inner.includes("var(") || inner.includes("from ")) return match;
    const [coordsPart, alphaPart] = inner.split("/");
    const parts = coordsPart.trim().split(/\s+/);
    if (parts.length < 3) return match;
    const L = parsePercentageOrNumber(parts[0], 1);
    const a = parts[1].endsWith("%")
      ? (parseFloat(parts[1]) / 100) * 0.4
      : parseFloat(parts[1]);
    const b = parts[2].endsWith("%")
      ? (parseFloat(parts[2]) / 100) * 0.4
      : parseFloat(parts[2]);
    const alpha =
      alphaPart !== undefined ? parsePercentageOrNumber(alphaPart, 1) : 1;
    if ([L, a, b, alpha].some((n) => Number.isNaN(n))) return match;
    return oklabToSrgb(L, a, b, alpha).css;
  });

  return out;
}

/**
 * Injects `--<varName>-rgb: r, g, b;` (or `var(--target-rgb)`) right next to custom
 * property color declarations so `color-mix(in oklab, var(--X) P%, transparent)` can be
 * lowered to `rgba(var(--X-rgb), P/100)` across all themes and Tailwind palette tokens.
 */
function injectRgbCompanionVariables(css: string): string {
  // Match `--prop: #hex` or `--prop: var(--other)` inside declaration blocks.
  // Only augment color-like custom properties to avoid bloating unrelated tokens.
  const colorVarNames = new Set([
    "background",
    "foreground",
    "card",
    "card-foreground",
    "popover",
    "popover-foreground",
    "primary",
    "primary-foreground",
    "primary-glow",
    "secondary",
    "secondary-foreground",
    "muted",
    "muted-foreground",
    "accent",
    "accent-foreground",
    "destructive",
    "destructive-foreground",
    "border",
    "input",
    "ring",
    "chart-1",
    "chart-2",
    "chart-3",
    "chart-4",
    "chart-5",
    "sidebar",
    "sidebar-foreground",
    "sidebar-primary",
    "sidebar-primary-foreground",
    "sidebar-accent",
    "sidebar-accent-foreground",
    "sidebar-ring",
  ]);

  const isTargetColorProp = (name: string) =>
    name.startsWith("color-") || colorVarNames.has(name);

  // Add RGB triplets right after `--<name>:#hex` or `--<name>: #hex` declarations
  let out = css.replace(
    /(--([a-z0-9-]+))\s*:\s*(#[0-9a-f]{3,6})(\s*[;}])/gi,
    (match, fullVar: string, varName: string, hex: string, tail: string) => {
      if (!isTargetColorProp(varName) || varName.endsWith("-rgb")) return match;
      const triplet = parseHexToRgbTriplet(hex);
      if (!triplet) return match;
      const sep = tail.startsWith(";") ? ";" : "";
      const end = tail.startsWith(";") ? tail.slice(1) : tail;
      return `${fullVar}:${hex};${fullVar}-rgb:${triplet}${sep}${end}`;
    },
  );

  // Also link `--color-primary: var(--primary)` -> `--color-primary-rgb: var(--primary-rgb)`
  out = out.replace(
    /(--(color-[a-z0-9-]+))\s*:\s*var\((--[a-z0-9-]+)\)(\s*[;}])/gi,
    (match, fullVar: string, varName: string, targetVar: string, tail: string) => {
      if (varName.endsWith("-rgb") || targetVar.endsWith("-rgb")) return match;
      const sep = tail.startsWith(";") ? ";" : "";
      const end = tail.startsWith(";") ? tail.slice(1) : tail;
      return `${fullVar}:var(${targetVar});${fullVar}-rgb:var(${targetVar}-rgb)${sep}${end}`;
    },
  );

  // Guarantee `--color-white-rgb` and `--color-black-rgb` exist on `:root`
  if (!out.includes("--color-white-rgb")) {
    out = `:root{--color-white-rgb:255,255,255;--color-black-rgb:0,0,0;}\n${out}`;
  }

  return out;
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(input.slice(start).trim());
  return parts;
}

function extractColorAndPct(expr: string): { color: string; pct: number | null } {
  const trimmed = expr.trim();
  // Match trailing percentage like `var(--primary) 10%` or `#fff 25%`
  const pctMatch = trimmed.match(/^(.*?)\s+(\d+(?:\.\d+)?)%$/);
  if (pctMatch) {
    return { color: pctMatch[1].trim(), pct: parseFloat(pctMatch[2]) };
  }
  // Match trailing `var(--tw-shadow-alpha)` -> treat as 100% alpha multiplier
  const varAlphaMatch = trimmed.match(/^(.*?)\s+var\(--tw-[a-z0-9-]+-alpha\)$/i);
  if (varAlphaMatch) {
    return { color: varAlphaMatch[1].trim(), pct: 100 };
  }
  return { color: trimmed, pct: null };
}

function colorTokenToRgba(colorToken: string, alpha: number): string | null {
  const c = colorToken.trim();
  const aStr = formatAlpha(alpha);

  // Already an rgba(r, g, b, innerAlpha) from inner color-mix reduction
  const rgbaMatch = c.match(/^rgba\(\s*(.+?)\s*,\s*([0-9.]+)\s*\)$/i);
  if (rgbaMatch) {
    const innerAlpha = parseFloat(rgbaMatch[2]);
    if (!Number.isNaN(innerAlpha)) {
      return `rgba(${rgbaMatch[1]}, ${formatAlpha(innerAlpha * alpha)})`;
    }
  }

  // `rgb(r, g, b)` or `rgb(r g b)`
  const rgbMatch = c.match(/^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${aStr})`;
  }

  // `#hex`
  if (c.startsWith("#")) {
    const triplet = parseHexToRgbTriplet(c);
    if (triplet) return `rgba(${triplet}, ${aStr})`;
  }

  // `white` / `black`
  if (c.toLowerCase() === "white") return `rgba(255, 255, 255, ${aStr})`;
  if (c.toLowerCase() === "black") return `rgba(0, 0, 0, ${aStr})`;

  // `var(--foo)` -> `rgba(var(--foo-rgb), alpha)`
  const varMatch = c.match(/^var\(\s*(--[a-z0-9-]+)\s*\)$/i);
  if (varMatch) {
    const baseVar = varMatch[1];
    if (baseVar === "--color-white") return `rgba(255, 255, 255, ${aStr})`;
    if (baseVar === "--color-black") return `rgba(0, 0, 0, ${aStr})`;
    return `rgba(var(${baseVar}-rgb), ${aStr})`;
  }

  return null;
}

/**
 * Recursively lowers `color-mix(in ..., <color> <P>%, transparent)` (including nested
 * Tailwind v4 shadow `color-mix(in oklab, color-mix(...), transparent)`) into standard
 * `rgba(...)` using balanced parentheses parsing.
 */
function replaceColorMixCalls(css: string): string {
  const token = "color-mix(";
  let result = "";
  let idx = 0;

  while (idx < css.length) {
    const start = css.indexOf(token, idx);
    if (start === -1) {
      result += css.slice(idx);
      break;
    }

    result += css.slice(idx, start);

    // Find matching closing parenthesis
    let depth = 0;
    let end = start + token.length - 1;
    for (; end < css.length; end++) {
      if (css[end] === "(") depth++;
      else if (css[end] === ")") {
        depth--;
        if (depth === 0) break;
      }
    }

    if (depth !== 0) {
      // Unbalanced — copy verbatim
      result += css.slice(start);
      break;
    }

    const innerRaw = css.slice(start + token.length, end);
    // Recursively resolve any nested color-mix inside arguments first
    const inner = replaceColorMixCalls(innerRaw);
    const args = splitTopLevelCommas(inner);

    // Do not rewrite the `@supports (color: color-mix(in lab, red, red))` feature test itself here
    if (args.length === 3 && /^in\s+/i.test(args[0])) {
      const arg1 = extractColorAndPct(args[1]);
      const arg2 = extractColorAndPct(args[2]);

      let lowered: string | null = null;
      if (arg2.color.toLowerCase() === "transparent") {
        const pct = arg1.pct ?? (arg2.pct !== null ? 100 - arg2.pct : 50);
        lowered = colorTokenToRgba(arg1.color, pct / 100);
      } else if (arg1.color.toLowerCase() === "transparent") {
        const pct = arg2.pct ?? (arg1.pct !== null ? 100 - arg1.pct : 50);
        lowered = colorTokenToRgba(arg2.color, pct / 100);
      }

      if (lowered) {
        result += lowered;
        idx = end + 1;
        continue;
      }
    }

    result += `${token}${inner})`;
    idx = end + 1;
  }

  return result;
}

/**
 * Unwraps `@supports (color: color-mix(in lab, red, red)) { <body...> }` blocks whenever
 * all `color-mix(...)` calls inside `<body...>` have already been lowered to universal `rgba(...)`.
 * This eliminates the Chrome < 111 solid-color fallback trap while preserving `currentcolor`
 * feature-guarded rules untouched.
 */
function unwrapConvertedColorMixSupports(css: string): string {
  const pattern = /@supports\s*\(\s*color\s*:\s*color-mix\(\s*in\s+lab\s*,\s*red\s*,\s*red\s*\)\s*\)\s*\{/gi;
  let result = "";
  let idx = 0;

  while (idx < css.length) {
    pattern.lastIndex = idx;
    const match = pattern.exec(css);
    if (!match) {
      result += css.slice(idx);
      break;
    }

    const start = match.index;
    const bodyStart = start + match[0].length;
    result += css.slice(idx, start);

    // Find matching closing brace for the @supports block
    let depth = 1;
    let pos = bodyStart;
    for (; pos < css.length; pos++) {
      if (css[pos] === "{") depth++;
      else if (css[pos] === "}") {
        depth--;
        if (depth === 0) break;
      }
    }

    if (depth !== 0) {
      result += css.slice(start);
      break;
    }

    const body = css.slice(bodyStart, pos);
    if (!body.includes("color-mix(")) {
      // Every declaration inside has been lowered to universal rgba(...) — unwrap!
      result += body;
    } else {
      // Still contains un-lowerable `color-mix(in oklab, currentcolor ...)` — keep guarded
      result += css.slice(start, pos + 1);
    }

    idx = pos + 1;
  }

  return result;
}

/**
 * Strips CSS Color 4 gradient interpolation modifiers (`in oklab`, `in oklch`, `in srgb`, etc.)
 * which cause Chrome < 111 to reject the entire `linear-gradient(...)` / `--tw-gradient-position`.
 */
function stripGradientInterpolationSpaces(css: string): string {
  return css.replace(
    /\s+in\s+(?:oklab|oklch|srgb-linear|srgb|lab|lch|hsl|hwb)(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?(?=\s*[;,)])/gi,
    "",
  );
}

export function transformCssForLegacyBrowsers(css: string): string {
  if (!css || typeof css !== "string") return css;
  let out = replaceOklchAndOklab(css);
  out = injectRgbCompanionVariables(out);
  out = replaceColorMixCalls(out);
  out = unwrapConvertedColorMixSupports(out);
  out = stripGradientInterpolationSpaces(out);
  return out;
}
