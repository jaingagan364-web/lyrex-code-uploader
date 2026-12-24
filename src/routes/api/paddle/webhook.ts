import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { createPaddleWebhookHandler } from "@/lib/paddle-webhook-handler";

function enqueuePaddleWebhookEvent(args: Parameters<
  Parameters<typeof createPaddleWebhookHandler>[0]["enqueueEvent"]
>[0]) {
  const url = process.env["SUPABASE_URL"];
  const secretKey = process.env["SUPABASE_SECRET_KEY"];

  if (!url || !secretKey) {
    throw new Error("Supabase server configuration is missing");
  }

  const supabase = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return supabase.rpc("enqueue_paddle_webhook_event", args).then(({ data, error }) => ({
    data,
    error,
  }));
}

const handlePaddleWebhook = createPaddleWebhookHandler({
  env: process.env,
  enqueueEvent: enqueuePaddleWebhookEvent,
});

export const Route = createFileRoute("/api/paddle/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => handlePaddleWebhook(request),
    },
  },
});
