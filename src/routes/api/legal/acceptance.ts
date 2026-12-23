import { createFileRoute } from "@tanstack/react-router";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import {
  createServerSupabase,
  requireUser,
} from "@/lib/google-calendar-server";
import {
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
  hasCurrentLegalAcceptance,
} from "@/lib/legal-acceptance";
import { readCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";

function safeAcceptanceError(error: unknown): { name?: string; code?: string; message: string } {
  if (error instanceof Error) {
    const value = error as Error & { code?: unknown };
    return {
      name: value.name.slice(0, 80),
      ...(typeof value.code === "string" ? { code: value.code.slice(0, 40) } : {}),
      message: value.message.slice(0, 240),
    };
  }
  if (typeof error === "object" && error !== null) {
    const value = error as Record<string, unknown>;
    return {
      ...(typeof value.name === "string" ? { name: value.name.slice(0, 80) } : {}),
      ...(typeof value.code === "string" ? { code: value.code.slice(0, 40) } : {}),
      message: typeof value.message === "string" ? value.message.slice(0, 240) : "Unknown database/client error",
    };
  }
  return { message: typeof error === "string" ? error.slice(0, 240) : "Unknown acceptance error" };
}
function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

async function currentUser(supabase: ReturnType<typeof createServerSupabase>, request: Request) {
  const user = await requireUser(supabase, request);
  return user;
}

export const Route = createFileRoute("/api/legal/acceptance")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await currentUser(supabase, request);
          if (!user) return json({ error: "Sign in to check policy acceptance." }, 401);

          const acceptance = await readCurrentLegalAcceptance(supabase, user.id);
          return json({
            accepted: hasCurrentLegalAcceptance(acceptance),
            acceptance,
          });
        } catch (error) {
          console.error("[legal-acceptance] Could not read current acceptance", safeAcceptanceError(error));
          return json({ error: "Could not verify current policy acceptance." }, 503);
        }
      },

      POST: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await currentUser(supabase, request);
          if (!user) return json({ error: "Sign in to accept Febily's policies." }, 401);

          let raw: string;
          try {
            raw = await readRequestTextLimited(request, 4096);
          } catch (error) {
            return json(
              { error: error instanceof RequestBodyTooLargeError ? "Policy acceptance request is too large." : "Could not read policy acceptance request." },
              error instanceof RequestBodyTooLargeError ? 413 : 400,
            );
          }

          let body: unknown;
          try {
            body = JSON.parse(raw) as unknown;
          } catch {
            return json({ error: "Invalid policy acceptance request." }, 400);
          }

          if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body) ||
            (body as Record<string, unknown>).accepted !== true ||
            (body as Record<string, unknown>).termsAccepted !== true ||
            (body as Record<string, unknown>).privacyAcknowledged !== true ||
            (body as Record<string, unknown>).termsVersion !== CURRENT_TERMS_VERSION ||
            (body as Record<string, unknown>).privacyVersion !== CURRENT_PRIVACY_VERSION
          ) {
            return json({ error: "Explicit acceptance of the current Terms and acknowledgement of the Privacy Policy are required." }, 400);
          }

          // Never accept a client-provided timestamp. PostgreSQL supplies accepted_at.
          // The table grants service_role SELECT/INSERT only; there is no update/delete path.
          const { error: insertError } = await supabase
            .from("legal_policy_acceptances")
            .upsert({
              user_id: user.id,
              terms_version: CURRENT_TERMS_VERSION,
              privacy_version: CURRENT_PRIVACY_VERSION,
            }, {
              onConflict: "user_id,terms_version,privacy_version",
              ignoreDuplicates: true,
            });

          if (insertError) throw insertError;

          const acceptance = await readCurrentLegalAcceptance(supabase, user.id);
          if (!hasCurrentLegalAcceptance(acceptance)) {
            throw new Error("Acceptance row was not readable after insert.");
          }

          return json({
            accepted: true,
            acceptance,
          });
        } catch (error) {
          console.error("[legal-acceptance] Could not save current acceptance", safeAcceptanceError(error));
          return json({ error: "Could not save your policy acceptance. Please try again." }, 503);
        }
      },
    },
  },
});
