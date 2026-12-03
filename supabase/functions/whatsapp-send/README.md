# WhatsApp Cloud API test sender

This Edge Function is intentionally test-only.

## Supabase Edge Function Secrets

Set these values in the Supabase Dashboard under Edge Functions → Secrets:

- `WHATSAPP_MODE=test`
- `WHATSAPP_ACCESS_TOKEN` — a newly generated Meta test token. Never commit it or share it in chat.
- `WHATSAPP_PHONE_NUMBER_ID` — optional override; defaults to Meta's test sender Phone Number ID `1446627538536338` so the sender number can be changed later without a code edit.
- Meta test Messaging Account ID: `1712337006903087` (reference only; the send endpoint does not need it).
- `WHATSAPP_GRAPH_API_VERSION=v27.0`
- `WHATSAPP_TEST_RECIPIENTS` — comma-separated numbers already added and verified in Meta's API Setup test recipients, in international format. Example: `2010XXXXXXXXX`.

The function only sends Meta's pre-approved `hello_world` template to the explicit allowlist. It does not accept arbitrary message text, does not send to mall tenants as a campaign, and refuses production mode.

## Authentication

The function requires a valid Supabase user JWT and checks the caller's row in `public.profiles`. Only admins/super admins or users with mall management permission may call it. The profile lookup uses the existing self-read RLS policy.

## Test

From the app's mall administration page, open "اختبار WhatsApp API", enter one of the Meta-approved test recipient numbers, and send the test template.

A successful API response means Meta accepted the message request. It does not prove delivery; delivery receipts require a separately configured and signature-verified Meta webhook.

No database schema, RLS policies, or migration history is changed by this integration.
