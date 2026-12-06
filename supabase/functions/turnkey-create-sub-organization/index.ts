import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { Turnkey } from "npm:@turnkey/sdk-server@8.6.0";

const PROJECT_URL = Deno.env.get("SUPABASE_URL") ?? "";
const OWNER_ID = Deno.env.get("TURNKEY_OWNER_USER_ID") ?? "";
const PARENT_ORG_ID = Deno.env.get("TURNKEY_PARENT_ORGANIZATION_ID") ?? "";
const ALLOWED_ORIGIN = "https://msalmon2022.github.io";
const CONFIRMATION = "CREATE_BASE_ACCOUNT_SUB_ORGANIZATION";

function corsHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : "null",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function getPublishableKey(): string {
  const keysJson = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (keysJson) {
    try {
      const keys = JSON.parse(keysJson);
      if (typeof keys.default === "string") return keys.default;
      const first = Object.values(keys).find((v) => typeof v === "string");
      if (typeof first === "string") return first;
    } catch {}
  }
  return Deno.env.get("SUPABASE_ANON_KEY") ?? "";
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 12000) {
    throw new Error("Malformed WebAuthn encoding.");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function validateAttestation(challenge: unknown, attestation: unknown) {
  if (typeof challenge !== "string" || challenge.length < 32 || challenge.length > 256) {
    throw new Error("Invalid WebAuthn challenge.");
  }
  if (!attestation || typeof attestation !== "object" || Array.isArray(attestation)) {
    throw new Error("Missing WebAuthn attestation.");
  }
  const a = attestation as Record<string, unknown>;
  for (const field of ["credentialId", "clientDataJson", "attestationObject"]) {
    if (typeof a[field] !== "string" || !(a[field] as string).length || (a[field] as string).length > 12000) {
      throw new Error("WebAuthn attestation is incomplete.");
    }
  }
  if (!Array.isArray(a.transports) || a.transports.some((v) =>
    typeof v !== "string" ||
    !["AUTHENTICATOR_TRANSPORT_USB", "AUTHENTICATOR_TRANSPORT_NFC",
      "AUTHENTICATOR_TRANSPORT_BLE", "AUTHENTICATOR_TRANSPORT_INTERNAL",
      "AUTHENTICATOR_TRANSPORT_HYBRID"].includes(v)
  )) {
    throw new Error("WebAuthn authenticator transports are invalid.");
  }

  const clientDataBytes = decodeBase64Url(a.clientDataJson as string);
  const clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
  if (clientData?.type !== "webauthn.create") {
    throw new Error("The passkey attestation is not a credential-creation ceremony.");
  }
  if (clientData?.origin !== ALLOWED_ORIGIN || clientData?.crossOrigin === true) {
    throw new Error("The passkey attestation origin does not match this setup site.");
  }
  if (clientData?.challenge !== challenge) {
    throw new Error("The WebAuthn challenge does not match the attested challenge.");
  }
  decodeBase64Url(a.credentialId as string);
  decodeBase64Url(a.attestationObject as string);
  return {
    credentialId: a.credentialId as string,
    clientDataJson: a.clientDataJson as string,
    attestationObject: a.attestationObject as string,
    transports: a.transports as string[],
  };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const cors = corsHeaders(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (origin !== ALLOWED_ORIGIN) {
    return Response.json({ error: "Origin not allowed." }, { status: 403, headers: cors });
  }
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405, headers: cors });
  }
  if (Number(req.headers.get("content-length") ?? "0") > 50000) {
    return Response.json({ error: "Request is too large." }, { status: 413, headers: cors });
  }

  const authorization = req.headers.get("Authorization") ?? "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) {
    return Response.json({ error: "A signed-in Supabase user session is required." }, { status: 401, headers: cors });
  }

  const publishableKey = getPublishableKey();
  if (!PROJECT_URL || !publishableKey) {
    return Response.json({ error: "Supabase Auth environment is not configured." }, { status: 500, headers: cors });
  }

  let authResponse: Response;
  try {
    authResponse = await fetch(PROJECT_URL + "/auth/v1/user", {
      method: "GET",
      headers: { "apikey": publishableKey, "Authorization": "Bearer " + tokenMatch[1] },
    });
  } catch {
    return Response.json({ error: "Could not verify the Supabase session." }, { status: 502, headers: cors });
  }
  if (!authResponse.ok) {
    return Response.json({ error: "Supabase session is invalid or expired." }, { status: 401, headers: cors });
  }
  const user = await authResponse.json();
  if (!user?.id || user.id !== OWNER_ID || !user.email) {
    return Response.json({ error: "This Supabase account is not authorized for provisioning." }, { status: 403, headers: cors });
  }

  if (PARENT_ORG_ID !== "efca9736-cee8-46d6-a90d-a8e7c8338c9f" ||
      OWNER_ID !== "1622cb39-bee0-485c-acb2-23fea270ed85") {
    return Response.json({ error: "Server owner configuration does not match the reviewed project." }, { status: 500, headers: cors });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON request." }, { status: 400, headers: cors });
  }
  if (body.confirmation !== CONFIRMATION) {
    return Response.json({ error: "Explicit creation confirmation is required." }, { status: 400, headers: cors });
  }

  let attestation;
  try {
    attestation = validateAttestation(body.challenge, body.attestation);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Invalid passkey attestation." }, { status: 400, headers: cors });
  }

  const apiPublicKey = Deno.env.get("TURNKEY_API_PUBLIC_KEY") ?? "";
  const apiPrivateKey = Deno.env.get("TURNKEY_API_PRIVATE_KEY") ?? "";
  if (!apiPublicKey || !apiPrivateKey) {
    return Response.json({ error: "Turnkey server credentials are not configured." }, { status: 500, headers: cors });
  }

  try {
    const turnkey = new Turnkey({
      defaultOrganizationId: PARENT_ORG_ID,
      apiBaseUrl: "https://api.turnkey.com",
      apiPrivateKey,
      apiPublicKey,
    });
    const apiClient = turnkey.apiClient();

    // Prevent duplicate creation if a prior request completed but its response was lost.
    const existing = await apiClient.getSubOrgIds({
      organizationId: PARENT_ORG_ID,
      filterType: "EMAIL",
      filterValue: user.email,
    });
    if (Array.isArray(existing.organizationIds) && existing.organizationIds.length > 0) {
      return Response.json({
        ok: false,
        alreadyExists: true,
        resourcesCreatedByThisRequest: false,
        error: "A sub-organization is already associated with this email. No duplicate was created.",
      }, { status: 409, headers: cors });
    }

    const userName = String(user.email).split("@")[0].replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 48) || "wallet-owner";
    const response = await apiClient.createSubOrganization({
      subOrganizationName: "Base Account - " + userName,
      rootUsers: [{
        userName,
        userEmail: user.email,
        apiKeys: [],
        authenticators: [{
          authenticatorName: "Primary passkey",
          challenge: body.challenge as string,
          attestation,
        }],
        oauthProviders: [],
      }],
      rootQuorumThreshold: 1,
      // wallet intentionally omitted: no initial wallet is created.
    });

    if (!response?.subOrganizationId) {
      return Response.json({
        ok: false,
        error: "Turnkey did not return a confirmed sub-organization ID. Check the parent organization before retrying.",
      }, { status: 502, headers: cors });
    }

    return Response.json({
      ok: true,
      subOrganizationId: response.subOrganizationId,
      rootUserIds: response.rootUserIds ?? [],
      walletCreated: false,
      existingWalletImported: false,
      activityStatus: response.activity?.status ?? "submitted",
    }, { status: 200, headers: cors });
  } catch (error) {
    const diagnostic = error instanceof Error ? error.message : "Unknown Turnkey error";
    console.error("Turnkey sub-organization creation failed:", diagnostic);
    return Response.json({
      ok: false,
      error: "Turnkey did not confirm sub-organization creation. Check the Turnkey activity and Supabase Edge Function logs before retrying.",
    }, { status: 502, headers: cors });
  }
});
