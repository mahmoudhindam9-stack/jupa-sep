import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

function getPublishableKey(): string | null {
  const legacy =
    Deno.env.get("SUPABASE_ANON_KEY") ||
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (legacy) return legacy;

  const keyMap = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (!keyMap) return null;
  try {
    const parsed = JSON.parse(keyMap);
    return parsed.default || Object.values(parsed)[0] || null;
  } catch {
    return null;
  }
}

function normalizePhone(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  // The current business operates in Egypt; convert a local 01xxxxxxxxx number to E.164 digits.
  if (digits.startsWith("0")) digits = "20" + digits.slice(1);
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed." }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const bearer = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!bearer) return jsonResponse({ success: false, error: "Authentication required." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const publishableKey = getPublishableKey();
    if (!supabaseUrl || !publishableKey) {
      return jsonResponse({ success: false, error: "Supabase authentication is not configured." }, 503);
    }

    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const { data: userData, error: userError } = await userClient.auth.getUser(bearer[1]);
    const user = userData?.user;
    if (userError || !user?.id) {
      return jsonResponse({ success: false, error: "Your session is invalid or expired." }, 401);
    }

    // The profiles table has a self-read RLS policy; authorization is checked server-side.
    const { data: profile, error: profileError } = await userClient
      .from("profiles")
      .select("role, permissions")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError || !profile) {
      return jsonResponse({ success: false, error: "No authorized profile was found for this account." }, 403);
    }

    const role = String(profile.role || "").toLowerCase();
    const permissions = profile.permissions && typeof profile.permissions === "object"
      ? profile.permissions as Record<string, unknown>
      : {};
    const canManageMall =
      role === "admin" ||
      role === "super_admin" ||
      permissions.mall_manage_shops === true ||
      permissions.page_mall_contracts === true;

    if (!canManageMall) {
      return jsonResponse({ success: false, error: "You do not have permission to send mall WhatsApp messages." }, 403);
    }

    const payload = await req.json().catch(() => ({}));
    if (payload?.action !== "test") {
      return jsonResponse({
        success: false,
        error: "This first release is test-only. Production and tenant campaigns are not enabled.",
      }, 400);
    }

    const mode = (Deno.env.get("WHATSAPP_MODE") || "test").trim().toLowerCase();
    if (mode !== "test") {
      return jsonResponse({ success: false, error: "The deployed sender is restricted to test mode." }, 403);
    }

    const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
    const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "1446627538536338";
    const graphVersion = Deno.env.get("WHATSAPP_GRAPH_API_VERSION") || "v27.0";
    if (!/^v\d+\.\d+$/.test(graphVersion)) {
      return jsonResponse({ success: false, error: "Invalid Graph API version configuration." }, 500);
    }
    if (!accessToken || !phoneNumberId) {
      return jsonResponse({
        success: false,
        error: "WhatsApp test credentials are not configured in Supabase Edge Function Secrets.",
      }, 503);
    }

    const recipient = normalizePhone(payload?.to);
    if (!recipient) {
      return jsonResponse({ success: false, error: "Enter a valid phone number with country code." }, 400);
    }

    const allowedRecipients = (Deno.env.get("WHATSAPP_TEST_RECIPIENTS") || "")
      .split(",")
      .map((entry) => normalizePhone(entry))
      .filter((entry): entry is string => Boolean(entry));

    if (allowedRecipients.length === 0) {
      return jsonResponse({
        success: false,
        error: "Add at least one Meta-approved test recipient to WHATSAPP_TEST_RECIPIENTS in Supabase Secrets.",
      }, 503);
    }
    if (!allowedRecipients.includes(recipient)) {
      return jsonResponse({
        success: false,
        error: "This recipient is not on the Meta test-recipient allowlist. Add and verify it in Meta first.",
      }, 403);
    }

    // Meta's pre-approved hello_world template is used only for the initial connection test.
    const graphResponse = await fetch(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          type: "template",
          template: {
            name: "hello_world",
            language: { code: "en_US" },
          },
        }),
      },
    );

    const result = await graphResponse.json().catch(() => ({}));
    if (!graphResponse.ok) {
      const metaError = result?.error || {};
      return jsonResponse({
        success: false,
        error: String(metaError.message || "Meta rejected the test message."),
        metaCode: metaError.code ?? null,
        metaSubcode: metaError.error_subcode ?? null,
      }, 502);
    }

    const messageId = result?.messages?.[0]?.id || null;
    return jsonResponse({
      success: true,
      mode: "test",
      recipient,
      messageId,
      apiStatus: "accepted",
      note: "Meta accepted the request. This is not a delivery confirmation; delivery status requires a configured webhook.",
    });
  } catch (error) {
    console.error("WhatsApp test send failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonResponse({ success: false, error: "Unexpected WhatsApp test error." }, 500);
  }
});
