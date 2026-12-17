import { toast } from "sonner";

let initialBuildId: string | null = null;
let isChecking = false;

export function initAutoUpdateChecker(intervalMs = 45000): () => void {
  if (typeof window === "undefined") return () => {};

  const checkVersion = async () => {
    if (isChecking) return;
    isChecking = true;
    try {
      const res = await fetch(`/build-meta.json?t=${Date.now()}`, {
        cache: "no-store",
        headers: { Pragma: "no-cache" },
      });
      if (!res.ok) {
        isChecking = false;
        return;
      }
      const data = await res.json();
      const remoteBuildId = String(data?.buildId || "").trim();
      const remoteVersion = String(data?.version || "").trim();

      if (!remoteBuildId) {
        isChecking = false;
        return;
      }

      if (!initialBuildId) {
        initialBuildId = remoteBuildId;
        isChecking = false;
        return;
      }

      if (remoteBuildId !== initialBuildId) {
        console.warn(`[AutoUpdate] New build detected! Local: ${initialBuildId}, Remote: ${remoteBuildId}`);
        toast.info(
          `✨ تم رصد تحديث جديد للنظام (الإصدار ${remoteVersion || "الحديث"}). جاري التحديث الفوري...`,
          { duration: 4000 },
        );
        setTimeout(() => {
          window.location.reload();
        }, 1500);
      }
    } catch {
      // Ignore network/offline errors during background check
    } finally {
      isChecking = false;
    }
  };

  // Initial check after 5 seconds
  const initialTimer = setTimeout(() => {
    void checkVersion();
  }, 5000);

  // Periodic check
  const intervalTimer = setInterval(() => {
    void checkVersion();
  }, intervalMs);

  return () => {
    clearTimeout(initialTimer);
    clearInterval(intervalTimer);
  };
}
