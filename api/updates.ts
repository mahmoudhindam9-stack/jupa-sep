/**
 * Legacy compatibility route (`/api/updates`) delegating directly to the
 * unified `/api/update/manifest` (GET) and `/api/update/publish` (POST) handlers.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import manifestHandler from "./update/manifest.js";
import publishHandler from "./update/publish.js";

export {
  APP_UPDATE_ROW_ID,
  validateAppUpdateManifest,
  verifyUpdateSignature,
  verifySignedPublishRequest,
  computePublishSignature,
} from "./update/_shared.js";
export type { AppUpdateAsset, AppUpdateManifest } from "./update/_shared.js";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "POST") {
    return publishHandler(req, res);
  }
  return manifestHandler(req, res);
}
