/**
 * GitHub Update Service
 * Checks for updates from GitHub releases or repository package.json,
 * notifies users, and coordinates updates.
 */

import {
  CURRENT_VERSION,
  DEFAULT_GITHUB_REPO,
  DEFAULT_GITHUB_REPO_URL,
  isNewerVersion,
  normalizeVersion,
  parseGitHubRepo,
} from "@/shared/config/version";
import { flushAllLocalDataBeforeUpdate } from "./appSync";

export interface GitHubUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  checkedAt: string;
  latestCommitSha?: string;
  error?: string;
  source?: "release" | "raw_package" | "commit" | "cache";
  deploymentVersion?: string;
  deploymentBuildId?: string;
  deploymentPending?: boolean;
  deploymentStatusUnknown?: boolean;
}

export interface UpdateSettings {
  repo: string;
  autoCheck: boolean;
  lastCheckedAt?: string;
  autoInstall: boolean;
}

const SETTINGS_KEY = "restocash_github_update_settings";
const LATEST_CACHE_KEY = "restocash_github_latest_info";

export function isVercelHostedHostname(hostname: string): boolean {
  const normalized = String(hostname || "").trim().toLowerCase();
  return normalized === "vercel.app" || normalized.endsWith(".vercel.app");
}

export function getVercelDeploymentUpdateState(
  currentVersion: string,
  githubVersion: string,
  deployedVersion: string,
): {
  latestVersion: string;
  hasUpdate: boolean;
  deploymentPending: boolean;
} {
  const current = normalizeVersion(currentVersion);
  const github = normalizeVersion(githubVersion || currentVersion);
  const deployed = normalizeVersion(deployedVersion);
  const latestVersion = isNewerVersion(deployed, github) ? deployed : github;

  return {
    latestVersion,
    hasUpdate: isNewerVersion(latestVersion, current),
    deploymentPending: isNewerVersion(latestVersion, deployed),
  };
}

class GitHubUpdateService {
  private listeners: Set<(info: GitHubUpdateInfo) => void> = new Set();
  private isChecking: boolean = false;
  private currentInfo: GitHubUpdateInfo;

  constructor() {
    this.currentInfo = this.loadCachedInfo();
  }

  public getSettings(): UpdateSettings {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const saved = localStorage.getItem(SETTINGS_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          let repo = parseGitHubRepo(parsed.repo);
          // Automatically migrate old default to new repo
          if (
            !repo ||
            repo === "mahmoudhindam9/Restocash" ||
            repo === "mahmoudhindam9-stack/jupa-se"
          ) {
            repo = DEFAULT_GITHUB_REPO;
          }
          return {
            autoCheck: true,
            ...parsed,
            // Legacy saved preferences must not re-enable unattended installation.
            autoInstall: false,
            repo,
          };
        }
      }
    } catch (e) {
      console.warn("Failed to load GitHub update settings:", e);
    }
    return {
      repo: DEFAULT_GITHUB_REPO,
      autoCheck: true,
      autoInstall: false,
    };
  }

  public saveSettings(newSettings: Partial<UpdateSettings>): UpdateSettings {
    const current = this.getSettings();
    const updated: UpdateSettings = {
      ...current,
      ...newSettings,
      repo: newSettings.repo ? parseGitHubRepo(newSettings.repo) : current.repo,
    };
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(updated));
      }
    } catch (e) {
      console.warn("Failed to save GitHub update settings:", e);
    }
    return updated;
  }

  private loadCachedInfo(): GitHubUpdateInfo {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const saved = localStorage.getItem(LATEST_CACHE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          return {
            ...parsed,
            currentVersion: CURRENT_VERSION,
            hasUpdate: isNewerVersion(parsed.latestVersion || CURRENT_VERSION, CURRENT_VERSION),
          };
        }
      }
    } catch (e) {
      console.warn("Failed to load cached update info:", e);
    }

    return {
      currentVersion: CURRENT_VERSION,
      latestVersion: CURRENT_VERSION,
      hasUpdate: false,
      checkedAt: "",
    };
  }

  private isVercelHostedWeb(): boolean {
    if (typeof window === "undefined") return false;
    return isVercelHostedHostname(window.location.hostname);
  }

  private async fetchHostedBuildMeta(): Promise<{
    version: string;
    buildId?: string;
  } | null> {
    if (!this.isVercelHostedWeb()) return null;
    try {
      const response = await fetch(`/build-meta.json?_t=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
      });
      if (!response.ok) return null;
      const meta = await response.json().catch(() => null);
      const version = normalizeVersion(meta?.version);
      if (!version || version === "0.0.0") return null;
      return {
        version,
        buildId: typeof meta?.buildId === "string" ? meta.buildId : undefined,
      };
    } catch {
      return null;
    }
  }

  /**
   * Re-check the deployed Vercel build without querying GitHub again.
   * This lets an already-open browser notice when main has finished deploying.
   */
  public async refreshDeploymentStatus(): Promise<GitHubUpdateInfo> {
    if (!this.isVercelHostedWeb()) return this.getStatus();

    const deployed = await this.fetchHostedBuildMeta();
    if (!deployed) {
      this.saveCachedInfo({
        ...this.currentInfo,
        deploymentStatusUnknown: true,
      });
      return this.getStatus();
    }

    const deploymentState = getVercelDeploymentUpdateState(
      CURRENT_VERSION,
      this.currentInfo.latestVersion || CURRENT_VERSION,
      deployed.version,
    );

    this.saveCachedInfo({
      ...this.currentInfo,
      ...deploymentState,
      deploymentVersion: deployed.version,
      deploymentBuildId: deployed.buildId,
      deploymentStatusUnknown: false,
    });
    return this.getStatus();
  }

  private saveCachedInfo(info: GitHubUpdateInfo): void {
    this.currentInfo = info;
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        localStorage.setItem(LATEST_CACHE_KEY, JSON.stringify(info));
      }
    } catch (e) {
      console.warn("Failed to cache update info:", e);
    }
    this.notify();
  }

  public getStatus(): GitHubUpdateInfo {
    return {
      ...this.currentInfo,
      currentVersion: CURRENT_VERSION,
      hasUpdate: isNewerVersion(this.currentInfo.latestVersion, CURRENT_VERSION),
    };
  }

  public getIsChecking(): boolean {
    return this.isChecking;
  }

  public subscribe(listener: (info: GitHubUpdateInfo) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const status = this.getStatus();
    this.listeners.forEach((listener) => {
      try {
        listener(status);
      } catch (err) {
        console.error("Error in update listener:", err);
      }
    });

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("restocash_update_status", {
          detail: status,
        }),
      );
    }
  }

  /**
   * Check GitHub for updates
   * @param force - If false, skips if checked within the last 15 minutes
   */
  public async checkForUpdates(force: boolean = true): Promise<GitHubUpdateInfo> {
    if (this.isChecking) {
      return this.getStatus();
    }

    const settings = this.getSettings();
    const repo = settings.repo.trim() || DEFAULT_GITHUB_REPO;

    // Check throttle if not forced
    if (!force && this.currentInfo.checkedAt) {
      const last = new Date(this.currentInfo.checkedAt).getTime();
      const now = Date.now();
      if (!isNaN(last) && now - last < 15 * 60 * 1000) {
        return this.getStatus();
      }
    }

    this.isChecking = true;
    this.notify();

    const timestamp = new Date().toISOString();
    let resultInfo: GitHubUpdateInfo = {
      currentVersion: CURRENT_VERSION,
      latestVersion: CURRENT_VERSION,
      hasUpdate: false,
      checkedAt: timestamp,
    };

    try {
      // 1. Try fetching latest release from GitHub API
      let releaseSuccess = false;
      try {
        const releaseRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
          cache: "no-store",
          headers: {
            Accept: "application/vnd.github.v3+json",
          },
        });

        if (releaseRes.ok) {
          const release = await releaseRes.json();
          const remoteVersion = normalizeVersion(release.tag_name || release.name || "");
          if (remoteVersion && remoteVersion !== "0.0.0") {
            const hasUpdate = isNewerVersion(remoteVersion, CURRENT_VERSION);
            resultInfo = {
              currentVersion: CURRENT_VERSION,
              latestVersion: remoteVersion,
              hasUpdate,
              releaseName: release.name || release.tag_name,
              releaseNotes: release.body || "تحديث وإصلاحات جديدة على النظام.",
              releaseUrl: release.html_url || `https://github.com/${repo}/releases`,
              publishedAt: release.published_at,
              checkedAt: timestamp,
              source: "release",
            };
            releaseSuccess = true;
          }
        }
      } catch (relErr) {
        console.warn("GitHub releases check attempt failed, falling back to package.json:", relErr);
      }

      // 2. Fallback: Check raw package.json directly from main/master branch
      if (!releaseSuccess) {
        const branches = ["main", "master"];
        for (const branch of branches) {
          try {
            const pkgRes = await fetch(
              `https://raw.githubusercontent.com/${repo}/${branch}/package.json?_t=${Date.now()}`,
            );
            if (pkgRes.ok) {
              const pkgData = await pkgRes.json();
              if (pkgData?.version) {
                const remoteVersion = normalizeVersion(pkgData.version);
                const hasUpdate = isNewerVersion(remoteVersion, CURRENT_VERSION);
                resultInfo = {
                  currentVersion: CURRENT_VERSION,
                  latestVersion: remoteVersion,
                  hasUpdate,
                  releaseName: `Restocash v${remoteVersion}`,
                  releaseNotes: `نسخة ${remoteVersion} من فرع ${branch}. تتضمن أحدث التحسينات ومزامنة الأكواد.`,
                  releaseUrl: `https://github.com/${repo}/tree/${branch}`,
                  publishedAt: timestamp,
                  checkedAt: timestamp,
                  source: "raw_package",
                };
                releaseSuccess = true;
                break;
              }
            }
          } catch (e) {
            // Next branch
          }
        }
      }

      // 3. Check tags if no release or package.json version was found
      if (!releaseSuccess) {
        try {
          const tagsRes = await fetch(`https://api.github.com/repos/${repo}/tags?per_page=5`, {
            cache: "no-store",
            headers: { Accept: "application/vnd.github.v3+json" },
          });
          if (tagsRes.ok) {
            const tags = await tagsRes.json();
            if (Array.isArray(tags) && tags.length > 0) {
              const latestTag = tags[0];
              const tagVersion = normalizeVersion(latestTag.name);
              if (tagVersion && tagVersion !== "0.0.0") {
                const hasUpdate = isNewerVersion(tagVersion, CURRENT_VERSION);
                resultInfo = {
                  currentVersion: CURRENT_VERSION,
                  latestVersion: tagVersion,
                  hasUpdate,
                  releaseName: `إصدار ${latestTag.name}`,
                  releaseNotes: `نسخة من وسم ${latestTag.name} في مستودع ${repo}.`,
                  releaseUrl: `https://github.com/${repo}/releases/tag/${latestTag.name}`,
                  publishedAt: timestamp,
                  checkedAt: timestamp,
                  source: "release",
                };
                releaseSuccess = true;
              }
            }
          }
        } catch (tErr) {
          console.warn("Tags check failed:", tErr);
        }
      }

      // 4. Always fetch latest commit SHA on main/default branch so zero-touch sync detects new GitHub pushes
      // even when package.json version stays identical
      try {
        const commitRes = await fetch(`https://api.github.com/repos/${repo}/commits?per_page=1`, {
          cache: "no-store",
          headers: { Accept: "application/vnd.github.v3+json" },
        });
        if (commitRes.ok) {
          const commits = await commitRes.json();
          if (Array.isArray(commits) && commits.length > 0) {
            const latestCommit = commits[0];
            const commitSha = String(latestCommit?.sha || "").trim();
            const commitMsg = latestCommit?.commit?.message || "مزامنة المستودع";
            const commitAuthor = latestCommit?.commit?.author?.name || "mahmoudhindam9-stack";
            const commitDate = latestCommit?.commit?.author?.date;

            if (commitSha) {
              resultInfo.latestCommitSha = commitSha;
            }

            if (!releaseSuccess) {
              resultInfo = {
                currentVersion: CURRENT_VERSION,
                latestVersion: CURRENT_VERSION,
                hasUpdate: false,
                latestCommitSha: commitSha || undefined,
                releaseName: `المستودع متصل (${repo})`,
                releaseNotes: `تم التحقق من الاتصال بنجاح. آخر تعديل: "${commitMsg}" بواسطة ${commitAuthor}.`,
                releaseUrl: `https://github.com/${repo}`,
                publishedAt: commitDate || timestamp,
                checkedAt: timestamp,
                source: "commit",
              };
              releaseSuccess = true;
            }
          }
        }
      } catch (cErr) {
        console.warn("Commits check failed:", cErr);
      }

      if (!releaseSuccess) {
        // If no endpoint could be reached, record error
        resultInfo = {
          ...this.currentInfo,
          checkedAt: timestamp,
          error: `تعذر الاتصال بمستودع GitHub (${repo})، يرجى التأكد من الرابط وصلاحية الوصول`,
        };
      }

      // On Vercel, GitHub releases and the live website deploy are separate events.
      // Never tell browser users that an update is ready until build-meta.json confirms it.
      if (this.isVercelHostedWeb()) {
        const deployed = await this.fetchHostedBuildMeta();
        if (deployed) {
          const deploymentState = getVercelDeploymentUpdateState(
            CURRENT_VERSION,
            resultInfo.latestVersion || CURRENT_VERSION,
            deployed.version,
          );
          resultInfo = {
            ...resultInfo,
            ...deploymentState,
            deploymentVersion: deployed.version,
            deploymentBuildId: deployed.buildId,
            deploymentStatusUnknown: false,
          };
        } else if (resultInfo.hasUpdate) {
          resultInfo = {
            ...resultInfo,
            deploymentStatusUnknown: true,
          };
        }
      }
    } catch (err: any) {
      console.error("Error checking for updates:", err);
      resultInfo = {
        ...this.currentInfo,
        checkedAt: timestamp,
        error: err?.message || "حدث خطأ أثناء فحص التحديثات",
      };
    } finally {
      this.isChecking = false;
      this.saveCachedInfo(resultInfo);
      this.saveSettings({ lastCheckedAt: timestamp });
    }

    return resultInfo;
  }

  /**
   * Detects whether the app is running inside the standalone desktop wrapper (run-local-server.mjs)
   */
  public async detectDesktopServer(): Promise<{
    isDesktop: boolean;
    buildId?: string;
    commitSha?: string | null;
    version?: string;
    isUpdating?: boolean;
    lastError?: string | null;
  }> {
    if (typeof window === "undefined") return { isDesktop: false };
    try {
      const res = await fetch(`/api/health?_t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return { isDesktop: false };
      const data = await res.json();
      if (data?.mode === "offline-desktop" || data?.mode === "windows-exe") {
        return {
          isDesktop: true,
          buildId: data.buildId ? String(data.buildId) : undefined,
          commitSha: data.commitSha ?? null,
          version: data.version ? String(data.version) : undefined,
          isUpdating: Boolean(data.isUpdating),
          lastError: data.lastError ?? null,
        };
      }
    } catch {
      // Not a standalone desktop server
    }
    return { isDesktop: false };
  }

  /**
   * Performs a 100% data-safe system update:
   * 1. Flushes all local ERP/POS/Warehouse data to localStorage, desktop external disk vault, and Supabase
   * 2. On standalone desktop installations, asks the local server (/api/check-update) to download & rebuild the latest GitHub code FIRST
   * 3. Clears ONLY static HTTP asset caches (NEVER touches localStorage or IndexedDB user data)
   * 4. Reloads cleanly into the fresh build
   */
  public async performUpdate(options?: {
    skipDesktopRebuild?: boolean;
  }): Promise<{ success: boolean; message: string }> {
    try {
      const desktop = await this.detectDesktopServer();

      // A packaged desktop app has its own local updater and external data vault.
      if (desktop.isDesktop) {
        await flushAllLocalDataBeforeUpdate();

        if (!options?.skipDesktopRebuild) {
          try {
            const rebuildRes = await fetch(`/api/check-update?force=1&_t=${Date.now()}`, {
              cache: "no-store",
            });
            const rebuildData = await rebuildRes.json().catch(() => ({}));
            if (!rebuildRes.ok || rebuildData?.error) {
              const detail = rebuildData?.error || rebuildData?.message || "HTTP " + rebuildRes.status;
              return {
                success: false,
                message:
                  "تعذر تنزيل أو تثبيت تحديث النسخة المكتبية (" +
                  detail +
                  "). تم حفظ جميع بياناتك بأمان.",
              };
            }

            if (rebuildData?.installerStarted) {
              return {
                success: true,
                message:
                  rebuildData.message ||
                  "تم تجهيز المثبت والتحقق من ملف التحديث. سيعاد تشغيل البرنامج بعد التثبيت.",
              };
            }

            if (rebuildData?.updated !== true) {
              const detail =
                rebuildData?.message ||
                rebuildData?.reason ||
                "لم يؤكد الخادم المحلي اكتمال التحديث.";
              return {
                success: false,
                message: "لم يتم تطبيق التحديث (" + detail + "). بياناتك محفوظة كما هي.",
              };
            }
          } catch (desktopErr: any) {
            return {
              success: false,
              message: `تعذر الاتصال بالخادم المحلي لتحديث البرنامج (${desktopErr?.message || "offline"}). جميع بياناتك محفوظة بأمان.`,
            };
          }
        }
      } else if (this.isVercelHostedWeb()) {
        // Browser clients cannot replace the Vercel deployment from JavaScript.
        // They may refresh only after Vercel has published the GitHub main build.
        const deployed = await this.fetchHostedBuildMeta();
        if (!deployed) {
          return {
            success: false,
            message:
              "تعذر التحقق من إصدار موقع Vercel المنشور. لم يتم مسح الكاش أو إعادة تحميل الصفحة.",
          };
        }

        const deploymentState = getVercelDeploymentUpdateState(
          CURRENT_VERSION,
          this.getStatus().latestVersion || CURRENT_VERSION,
          deployed.version,
        );
        if (deploymentState.deploymentPending) {
          this.saveCachedInfo({
            ...this.currentInfo,
            ...deploymentState,
            deploymentVersion: deployed.version,
            deploymentBuildId: deployed.buildId,
            deploymentStatusUnknown: false,
          });
          return {
            success: false,
            message: `GitHub يحتوي على الإصدار v${deploymentState.latestVersion}، لكن Vercel ما زال ينشر v${deployed.version}. لم يُنشر تحديث main بعد؛ لن أعيد تحميل النسخة القديمة أو أبلغك بنجاح غير حقيقي.`,
          };
        }

        if (!deploymentState.hasUpdate) {
          return {
            success: false,
            message:
              `موقع Vercel ما زال على الإصدار v${deployed.version}، وهو نفس الإصدار المفتوح حالياً. لم يتم العثور على نشر أحدث لإعادة تحميله.`,
          };
        }

        this.saveCachedInfo({
            ...this.currentInfo,
            deploymentVersion: deployed.version,
            deploymentBuildId: deployed.buildId,
            deploymentPending: true,
            deploymentStatusUnknown: false,
          });
          return {
            success: false,
            message: `GitHub يحتوي على الإصدار v${latestVersion}، لكن Vercel ما زال ينشر v${deployed.version}. لم يُنشر تحديث main بعد؛ لن أعيد تحميل النسخة القديمة أو أبلغك بنجاح غير حقيقي.`,
          };
        }

        if (!isNewerVersion(deployed.version, CURRENT_VERSION)) {
          return {
            success: false,
            message:
              `موقع Vercel ما زال على الإصدار v${deployed.version}، وهو نفس الإصدار المفتوح حالياً. لم يتم العثور على نشر أحدث لإعادة تحميله.`,
          };
        }

        this.saveCachedInfo({
          ...this.currentInfo,
          deploymentVersion: deployed.version,
          deploymentBuildId: deployed.buildId,
          deploymentPending: false,
          deploymentStatusUnknown: false,
        });
        await flushAllLocalDataBeforeUpdate();
      } else {
        return {
          success: false,
          message:
            "تحديث المتصفح من GitHub متاح فقط على موقع Vercel المنشور. استخدم زر التحديث داخل نسخة Windows للنسخة المكتبية.",
        };
      }

      // Clear only static asset caches. User data in localStorage and IndexedDB is preserved.
      if (typeof window !== "undefined" && "caches" in window) {
        try {
          const cacheKeys = await window.caches.keys();
          await Promise.all(cacheKeys.map((key) => window.caches.delete(key)));
        } catch (error) {
          console.warn("Could not clear static asset caches:", error);
        }
      }

      // Ask the active worker to check for the newly deployed Vercel assets.
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        try {
          const registrations = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations.map((registration) => registration.update().catch(() => {})));
        } catch (error) {
          console.warn("Service worker update check failed:", error);
        }
      }

      if (typeof window !== "undefined" && window.localStorage) {
        localStorage.setItem("restocash_last_updated_at", new Date().toISOString());
      }

      setTimeout(() => {
        if (typeof window !== "undefined") {
          window.location.reload();
        }
      }, 800);

      return {
        success: true,
        message:
          "تم التأكد من نشر الإصدار الجديد على Vercel، وحُفظت بياناتك. جاري تحميل ملفات الإصدار المنشور...",
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || "تعذر إكمال عملية التحديث.",
      };
    }
  }

  /**
   * Background GitHub polling and automatic application are disabled.
   * Explicit updates remain available from the system-update screen.
   */
  public startZeroTouchAutoUpdate(): () => void {
    return () => {};
  }
}

export const githubUpdateService = new GitHubUpdateService();

