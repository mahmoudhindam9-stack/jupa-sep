/**
 * Safe client-side image upload & compression utility for Employee photos and Inventory Item photos.
 * Resizes images to a crisp, lightweight square-bounded JPEG/WebP Data URL (~15-35KB) so photos
 * persist smoothly in localStorage, desktop external vault, and Supabase Realtime sync.
 */

export const MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB raw file guard

export function isSafeImageSrc(src?: string | null): boolean {
  if (!src || typeof src !== "string") return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith("data:image/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/")
  );
}

export async function compressImageFileToDataUrl(
  file: File,
  options: { maxDimension?: number; quality?: number } = {},
): Promise<string> {
  if (!file) {
    throw new Error("لم يتم اختيار ملف صورة.");
  }
  if (!file.type || !file.type.startsWith("image/")) {
    throw new Error("يرجى اختيار ملف صورة صالح (PNG, JPG, WebP).");
  }
  if (file.size > MAX_UPLOAD_IMAGE_BYTES) {
    throw new Error("حجم الصورة كبير جداً (الحد الأقصى 8 ميجابايت).");
  }

  const maxDimension = options.maxDimension ?? 320;
  const quality = options.quality ?? 0.78;

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("تعذر قراءة ملف الصورة."));
    reader.readAsDataURL(file);
  });

  if (typeof window === "undefined" || typeof document === "undefined") {
    return rawDataUrl;
  }

  try {
    const compressed = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || maxDimension;
          const h = img.naturalHeight || img.height || maxDimension;
          const scale = Math.min(1, maxDimension / Math.max(w, h));
          const targetW = Math.max(1, Math.round(w * scale));
          const targetH = Math.max(1, Math.round(h * scale));

          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          const output = canvas.toDataURL("image/jpeg", quality);
          resolve(output && output.startsWith("data:image/") ? output : rawDataUrl);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => reject(new Error("ملف الصورة غير صالح أو تالف."));
      img.src = rawDataUrl;
    });
    return compressed;
  } catch {
    return rawDataUrl;
  }
}
