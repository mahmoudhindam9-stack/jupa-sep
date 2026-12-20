import { supabase } from "@/integrations/supabase/client";
import { getOrCreateSyncDeviceId, resolveCentralSyncGatewayUrl } from "@/shared/services/centralSyncClient";

type GatewayEnvelope<T> = {
  ok: boolean;
  data?: T;
  error?: string;
};

async function requestGateway<T>(params: {
  method: "GET" | "POST";
  query?: Record<string, string>;
  body?: Record<string, unknown>;
}): Promise<T> {
  const gatewayUrl = resolveCentralSyncGatewayUrl();
  if (!gatewayUrl) {
    throw new Error("بوابة Vercel للمزامنة غير مهيأة على هذا الجهاز.");
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session?.access_token) {
    throw new Error("يجب تسجيل الدخول إلى حساب Supabase لإتمام العملية عبر بوابة Vercel.");
  }

  const query = new URLSearchParams(params.query || {});
  const url =
    params.method === "GET" && query.toString().length > 0
      ? `${gatewayUrl}?${query.toString()}`
      : gatewayUrl;
  const response = await fetch(url, {
    method: params.method,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
      "X-Device-Id": getOrCreateSyncDeviceId(),
    },
    ...(params.method === "POST"
      ? {
          body: JSON.stringify({
            ...(params.body || {}),
            deviceId: getOrCreateSyncDeviceId(),
          }),
        }
      : {}),
    cache: "no-store",
  });

  const text = await response.text().catch(() => "");
  let envelope: GatewayEnvelope<T> | null = null;
  try {
    envelope = text ? (JSON.parse(text) as GatewayEnvelope<T>) : null;
  } catch {
    throw new Error(`استجابة غير صالحة من بوابة Vercel (HTTP ${response.status}).`);
  }
  if (!response.ok || !envelope?.ok) {
    throw new Error(
      envelope?.error || `تعذر تنفيذ طلب بوابة Vercel (HTTP ${response.status}).`,
    );
  }
  return envelope.data as T;
}

export async function readCentralProfile(userId: string): Promise<Record<string, any> | null> {
  const rows = await requestGateway<Record<string, any>[]>({
    method: "GET",
    query: { mode: "profile", userId: String(userId || "").trim() },
  });
  return Array.isArray(rows) ? rows[0] || null : null;
}

export async function readCentralProfiles(): Promise<Record<string, any>[]> {
  const rows = await requestGateway<Record<string, any>[]>({
    method: "GET",
    query: { mode: "profiles" },
  });
  return Array.isArray(rows) ? rows : [];
}

export async function invokeCentralManagedUserRpc<T = any>(
  rpcName: string,
  rpcArgs: Record<string, unknown>,
): Promise<T> {
  return requestGateway<T>({
    method: "POST",
    body: { mode: "user_rpc", rpcName, rpcArgs },
  });
}

export async function updateCentralProfileEmail(
  userId: string,
  email: string,
): Promise<Record<string, any> | null> {
  return requestGateway<Record<string, any> | null>({
    method: "POST",
    body: {
      mode: "profile_email",
      userId: String(userId || "").trim(),
      email: String(email || "").trim().toLowerCase(),
    },
  });
}
