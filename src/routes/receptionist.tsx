import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type VapiClient from "@vapi-ai/web";
import { supabase } from "@/lib/supabase";
import { getCurrentLegalAcceptance } from "@/lib/legal-acceptance-client";
import { OwnerAppNavigation } from "@/components/OwnerAppNavigation";

type Phase =
  | "checking"
  | "signed-out"
  | "idle"
  | "loading"
  | "provisioning"
  | "connecting"
  | "in-call"
  | "ending"
  | "error";

type TokenResponse = {
  token?: string;
  assistantId?: string;
  error?: string;
  databaseProjectRef?: string | null;
  subscriptionDiagnostics?: Array<{
    paddleSubscriptionSuffix: string | null;
    currentPeriodEnd: string | null;
    businessLinkMatches: boolean;
  }>;
  provisioningStatus?: string;
  maxDurationSeconds?: number;
  reservationId?: string;
  businessLocalDate?: string;
  businessLocalDateTime?: string;
  includedMinutes?: number;
  remainingSeconds?: number;
};

type ProvisionResponse = {
  success?: boolean;
  provisioningStatus?: string;
  message?: string;
  error?: string;
};

type ReceptionistCapabilities = {
  voiceSessionEnabled?: boolean;
  receptionistProvisioningEnabled?: boolean;
  receptionistProfileSyncEnabled?: boolean;
  canProvisionReceptionist?: boolean;
  assistantMigrationEnabled?: boolean;
  canMigrateAssistant?: boolean;
  receptionistProvisioningStatus?: string | null;
  error?: string;
};

type SyncProfileResponse = {
  success?: boolean;
  message?: string;
  error?: string;
};

type TranscriptLine = {
  id: number;
  role: "user" | "assistant";
  text: string;
};

function getSafeVapiErrorSummary(value: unknown): string | null {
  const record = typeof value === "object" && value !== null
    ? value as Record<string, unknown>
    : null;
  const nestedError = typeof record?.error === "object" && record.error !== null
    ? record.error as Record<string, unknown>
    : null;
  const raw = value instanceof Error
    ? value.message
    : typeof value === "string"
      ? value
      : typeof record?.message === "string"
        ? record.message
        : typeof record?.error === "string"
          ? record.error
          : typeof nestedError?.message === "string"
            ? nestedError.message
            : null;
  if (!raw?.trim()) return null;

  return raw
    .replace(/Bearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted token]")
    .replace(/([?&](?:token|authorization|api[_-]?key)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180) || null;
}

export const Route = createFileRoute("/receptionist")({
  component: ReceptionistPage,
});

function ReceptionistPage() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [message, setMessage] = useState("");
  const [muted, setMuted] = useState(false);
  const [canProvision, setCanProvision] = useState(false);
  const [canMigrateAssistant, setCanMigrateAssistant] = useState(false);
  const [assistantMigrationEnabled, setAssistantMigrationEnabled] = useState(false);
  const [canSyncProfile, setCanSyncProfile] = useState(false);
  const [voiceSessionEnabled, setVoiceSessionEnabled] = useState(false);
  const [receptionistProvisioningEnabled, setReceptionistProvisioningEnabled] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const vapiRef = useRef<VapiClient | null>(null);
  const isMountedRef = useRef(true);
  const transcriptIdRef = useRef(0);
  const callStartFailureRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    let cancelled = false;

    void supabase.auth.getSession().then(async ({ data, error }) => {
      if (cancelled) return;
      const accessToken = data.session?.access_token;
      if (error || !accessToken) {
        setPhase("signed-out");
        return;
      }
      try {
        const accepted = await getCurrentLegalAcceptance(accessToken);
        if (cancelled) return;
        if (!accepted) {
          window.location.assign("/account?returnTo=%2Freceptionist");
          setPhase("signed-out");
          return;
        }
        const capabilitiesResponse = await fetch("/api/vapi/provision", {
          method: "GET",
          headers: { authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        });
        const capabilities = (await capabilitiesResponse.json().catch(() => ({}))) as ReceptionistCapabilities;
        if (!capabilitiesResponse.ok) {
          throw new Error(capabilities.error || "Could not check receptionist availability.");
        }
        if (cancelled) return;

        setVoiceSessionEnabled(capabilities.voiceSessionEnabled === true);
        setCanSyncProfile(capabilities.receptionistProfileSyncEnabled === true);
        setReceptionistProvisioningEnabled(capabilities.receptionistProvisioningEnabled === true);
        setCanProvision(capabilities.canProvisionReceptionist === true);
        setAssistantMigrationEnabled(capabilities.assistantMigrationEnabled === true);
        setCanMigrateAssistant(capabilities.canMigrateAssistant === true);
        setPhase("idle");
      } catch {
        if (cancelled) return;
        setPhase("error");
        setMessage("Could not verify receptionist availability. Refresh the page and try again.");
      }
    });

    return () => {
      cancelled = true;
      isMountedRef.current = false;
      const client = vapiRef.current;
      vapiRef.current = null;
      if (client) {
        client.removeAllListeners();
        void client.stop();
      }
    };
  }, []);

  async function startCall() {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      setMessage("Return to this tab before starting the receptionist. No voice session or minute reservation was started.");
      return;
    }
    if (!voiceSessionEnabled) {
      setMessage("Voice sessions are disabled in this environment. No call will start and no AI minutes will be reserved.");
      return;
    }
    if (
      vapiRef.current ||
      phase === "loading" ||
      phase === "connecting" ||
      phase === "in-call" ||
      phase === "ending"
    ) {
      return;
    }

    setPhase("loading");
    setMessage("");
    setTranscript([]);
    setMuted(false);

    let reservedReservationId: string | null = null;
    let authenticatedAccessToken: string | null = null;
    let callHasStarted = false;
    let stopRequestedByError = false;
    let tabWasHiddenBeforeConnection = false;
    const trackStartupVisibility = () => {
      if (!callHasStarted && document.visibilityState === "hidden") {
        tabWasHiddenBeforeConnection = true;
      }
    };
    document.addEventListener("visibilitychange", trackStartupVisibility);
    const removeStartupVisibilityListener = () => {
      document.removeEventListener("visibilitychange", trackStartupVisibility);
    };

    const releaseUnusedReservation = async () => {
      if (!reservedReservationId || !authenticatedAccessToken || callHasStarted) return;

      try {
        await fetch("/api/vapi/session-cancel", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + authenticatedAccessToken,
          },
          body: JSON.stringify({ reservationId: reservedReservationId }),
        });
      } catch (releaseError) {
        console.error("[febily-vapi] Could not release an unused minute reservation", releaseError);
      }

      reservedReservationId = null;
    };

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError || !sessionData.session?.access_token) {
        removeStartupVisibilityListener();
        if (isMountedRef.current) setPhase("signed-out");
        return;
      }

      authenticatedAccessToken = sessionData.session.access_token;
      const response = await fetch("/api/vapi/token", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: "{}",
      });

      const result = (await response.json().catch(() => ({}))) as TokenResponse;
      if (!response.ok) {
        if (
          receptionistProvisioningEnabled &&
          (result.provisioningStatus === "pending" ||
            result.provisioningStatus === "failed")
        ) {
          setCanProvision(true);
        }
        const subscriptionDetails = result.subscriptionDiagnostics?.map((item, index) => {
          const suffix = item.paddleSubscriptionSuffix
            ? `Paddle ID ending ${item.paddleSubscriptionSuffix}`
            : "No Paddle subscription ID";
          const expiry = item.currentPeriodEnd
            ? `expires ${item.currentPeriodEnd}`
            : "no period-end date";
          const link = item.businessLinkMatches
            ? "linked to this business"
            : "business link mismatch";
          return `Record ${index + 1}: ${suffix}, ${expiry}, ${link}.`;
        }) ?? [];
        const databaseDetails = result.databaseProjectRef
          ? [`Preview server Supabase project: ${result.databaseProjectRef}`]
          : [];
        throw new Error(
          [result.error || "Your receptionist is not ready to launch yet.", ...databaseDetails, ...subscriptionDetails].join(" | "),
        );
      }
      if (!result.token || !result.assistantId) {
        throw new Error("The secure voice session response was incomplete.");
      }
      if (
        typeof result.maxDurationSeconds !== "number" ||
        result.maxDurationSeconds !== 600 ||
        typeof result.reservationId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(result.reservationId)
      ) {
        throw new Error("Febily could not reserve your remaining session allowance. No voice session was started.");
      }
      reservedReservationId = result.reservationId;
      if (
        typeof result.businessLocalDate !== "string" ||
        !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(result.businessLocalDate) ||
        typeof result.businessLocalDateTime !== "string" ||
        !result.businessLocalDateTime.trim()
      ) {
        throw new Error("Febily could not determine the business-local date and time. No voice session was started.");
      }
      setCanSyncProfile(true);

      // Load the SDK only after an authenticated user explicitly starts a call.
      // The browser receives a short-lived, assistant-restricted public JWT,
      // never the private Vapi API key.
      const { default: Vapi } = await import("@vapi-ai/web");
      if (!isMountedRef.current) {
        removeStartupVisibilityListener();
        await releaseUnusedReservation();
        return;
      }

      const client = new Vapi(result.token);
      vapiRef.current = client;
      callStartFailureRef.current = null;

      client.on("call-start-failed", (event) => {
        const stage =
          typeof event?.stage === "string" && event.stage.trim()
            ? event.stage.trim()
            : "call setup";

        const errorValue = event?.error as unknown;
        const errorRecord =
          typeof errorValue === "object" && errorValue !== null
            ? errorValue as Record<string, unknown>
            : null;
        const errorSummary = getSafeVapiErrorSummary(errorValue);
        const stackFirstLine =
          typeof event?.errorStack === "string"
            ? event.errorStack.split(/\\r?\\n/).find((line) => line.trim())?.trim() ?? ""
            : "";
        const stackMessage = getSafeVapiErrorSummary(stackFirstLine);
        const reason = errorSummary || stackMessage || "Vapi could not complete the browser call setup.";

        callStartFailureRef.current = `Vapi failed during ${stage}: ${reason}`;
        console.error("[febily-vapi] Browser call setup failed", {
          stage,
          reason,
          errorName: typeof errorRecord?.name === "string" ? errorRecord.name : undefined,
          errorCode: typeof errorRecord?.code === "string" || typeof errorRecord?.code === "number"
            ? errorRecord.code
            : undefined,
        });
      });

      client.on("call-start", () => {
        callHasStarted = true;
        removeStartupVisibilityListener();
        if (!isMountedRef.current) return;
        setPhase("in-call");
        setMessage("Connected. You can speak with your Febily receptionist.");
      });

      client.on("call-end", () => {
        removeStartupVisibilityListener();
        // If the provider ends before assistant.started, release the unused
        // reservation. The helper is a no-op once the call has been activated.
        void releaseUnusedReservation();
        stopRequestedByError = false;
        client.removeAllListeners();
        if (vapiRef.current === client) vapiRef.current = null;
        if (!isMountedRef.current) return;
        setPhase("idle");
        setMuted(false);
        setCanSyncProfile(true);
        setMessage("The voice session has ended.");
      });

      client.on("message", (event) => {
        if (!isMountedRef.current || event?.type !== "transcript") return;
        if (event.transcriptType && event.transcriptType !== "final") return;
        if (
          (event.role !== "user" && event.role !== "assistant") ||
          typeof event.transcript !== "string" ||
          !event.transcript.trim()
        ) {
          return;
        }
        transcriptIdRef.current += 1;
        setTranscript((current) =>
          [
            ...current,
            {
              id: transcriptIdRef.current,
              role: event.role,
              text: event.transcript.trim(),
            },
          ].slice(-24),
        );
      });

      client.on("error", (event) => {
        // Preserve the provider's actual, sanitized startup error so owners
        // can diagnose failures without exposing tokens or authorization data.
        const providerError = getSafeVapiErrorSummary(event);
        if (providerError && !callStartFailureRef.current) {
          callStartFailureRef.current = "Vapi browser error: " + providerError;
        }

        // Do not clear the client reference until the provider confirms stop.
        if (stopRequestedByError) return;
        stopRequestedByError = true;
        if (isMountedRef.current) {
          setPhase("ending");
          setMessage("The voice connection failed. Stopping the session...");
        }

        void (async () => {
          try {
            await client.stop();
            if (vapiRef.current === client) {
              client.removeAllListeners();
              vapiRef.current = null;
              removeStartupVisibilityListener();
              await releaseUnusedReservation();
              if (isMountedRef.current) {
                setMuted(false);
                setCanSyncProfile(true);
                setPhase("error");
                const diagnostics = [
                  callStartFailureRef.current,
                  tabWasHiddenBeforeConnection
                    ? "The tab was switched away before the receptionist connected; keep this tab in front until you hear the greeting."
                    : null,
                ].filter(Boolean);
                setMessage([
                  "The voice connection failed and was stopped.",
                  ...diagnostics,
                ].join(" "));
              }
            }
          } catch {
            stopRequestedByError = false;
            if (isMountedRef.current && vapiRef.current === client) {
              setMuted(false);
              setPhase("error");
              setMessage("The voice connection failed and we could not confirm it ended. Keep this page open and retry ending the session.");
            }
          }
        })();
      });

      setPhase("connecting");
      if (
        typeof result.maxDurationSeconds !== "number" ||
        result.maxDurationSeconds !== 600 ||
        typeof result.reservationId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(result.reservationId)
      ) {
        throw new Error("Febily could not reserve the remaining session allowance. No voice session was started.");
      }

      // This is intentionally variableValues-only. Vapi rejects other
      // assistantOverrides on restricted public JWTs. Each saved business
      // assistant is capped server-side at 600 seconds, and the database
      // reserves a full 600 seconds before a browser session can start.
      const call = await client.start(result.assistantId, {
        variableValues: {
          febilyUsageReservationId: result.reservationId,
          febilyBusinessLocalDate: result.businessLocalDate,
          febilyBusinessLocalDateTime: result.businessLocalDateTime,
        },
      });
      if (!call && isMountedRef.current) {
        throw new Error(
          callStartFailureRef.current ||
            "Vapi could not create a browser voice session. Check the Preview origin allowlist and Vapi call-start logs.",
        );
      }
    } catch (error) {
      removeStartupVisibilityListener();
      await releaseUnusedReservation();
      const client = vapiRef.current;
      vapiRef.current = null;
      if (client) {
        client.removeAllListeners();
        void client.stop();
      }
      if (!isMountedRef.current) return;
      setPhase("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not start the voice session. Please try again.",
      );
    }
  }

  async function createReceptionist() {
    if (!receptionistProvisioningEnabled || phase === "provisioning") return;

    setPhase("provisioning");
    setMessage("Creating your business-specific receptionist...");
    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        setPhase("signed-out");
        return;
      }

      const response = await fetch("/api/vapi/provision", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: "{}",
      });
      const result = (await response.json().catch(() => ({}))) as ProvisionResponse;
      if (!response.ok) {
        throw new Error(result.error || "Could not create your receptionist.");
      }

      setCanProvision(false);
      setCanSyncProfile(true);
      setPhase("idle");
      setMessage(
        result.message ||
          "Your dedicated receptionist has been created. Live calendar booking is not connected yet.",
      );
    } catch (error) {
      setPhase("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not create your receptionist. Please try again.",
      );
      setCanProvision(true);
    }
  }

  async function migrateExistingReceptionist() {
    if (!assistantMigrationEnabled || !canMigrateAssistant || phase === "provisioning") return;
    if (!window.confirm(
      "Create and verify a new Apex/business-specific assistant in the current Staging Vapi organization? The existing assistant will not be deleted. Febily will switch the business mapping only after the new assistant passes verification. No call will be placed."
    )) {
      return;
    }

    setPhase("provisioning");
    setMessage("Migrating the existing receptionist to the new Staging Vapi organization...");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        setPhase("signed-out");
        return;
      }

      const response = await fetch("/api/vapi/provision", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: JSON.stringify({ migration: true }),
      });
      const result = (await response.json().catch(() => ({}))) as ProvisionResponse;
      if (!response.ok) {
        throw new Error(result.error || "Could not migrate the existing receptionist.");
      }

      setCanMigrateAssistant(false);
      setPhase("idle");
      setMessage(
        result.message ||
          "The new Staging assistant was verified and linked. The previous assistant was left untouched.",
      );
    } catch (error) {
      setPhase("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not migrate the existing receptionist. Its previous mapping has been preserved.",
      );
      setCanMigrateAssistant(true);
    }
  }

  async function syncReceptionistProfile() {
    if (!canSyncProfile) {
      setMessage("Assistant profile sync is disabled in this environment. Your saved business details have not been changed.");
      return;
    }
    if (phase === "in-call" || phase === "connecting" || phase === "ending") {
      return;
    }

    setPhase("loading");
    setMessage("Updating your receptionist with the latest saved business details...");
    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        setPhase("signed-out");
        return;
      }

      const response = await fetch("/api/vapi/sync-profile", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: "{}",
      });
      const result = (await response.json().catch(() => ({}))) as SyncProfileResponse;
      if (!response.ok) {
        throw new Error(result.error || "Could not sync the receptionist profile.");
      }

      setPhase("idle");
      setMessage(
        result.message ||
          "The existing receptionist was updated with the saved business profile.",
      );
    } catch (error) {
      setPhase("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not sync the receptionist profile. Please try again.",
      );
    }
  }

  async function endCall() {
    const client = vapiRef.current;
    if (!client) {
      setPhase("idle");
      return;
    }
    setPhase("ending");
    setMessage("Ending the voice session...");

    try {
      await client.stop();
      // Vapi normally emits call-end from stop(). If it resolves without that
      // event, complete the local transition rather than leaving the owner in
      // an indefinite "Ending" state.
      if (vapiRef.current === client) {
        client.removeAllListeners();
        vapiRef.current = null;
        setMuted(false);
        setCanSyncProfile(true);
        setPhase("idle");
        setMessage("The voice session has ended.");
      }
    } catch {
      // Keep the client reference and navigation lock. The owner can retry
      // stopping the same session; do not offer a fresh call or let them leave
      // while the provider's ended state is unconfirmed.
      if (isMountedRef.current && vapiRef.current === client) {
        setPhase("error");
        setMessage("We could not confirm the voice session ended. Keep this page open and retry ending the session.");
      }
    }
  }

  function toggleMute() {
    const client = vapiRef.current;
    if (!client || phase !== "in-call") return;
    const nextMuted = !client.isMuted();
    client.setMuted(nextMuted);
    setMuted(nextMuted);
  }

  const isBusy =
    phase === "checking" ||
    phase === "loading" ||
    phase === "provisioning" ||
    phase === "connecting";
  const isInCall =
    phase === "in-call" ||
    phase === "ending" ||
    (phase === "error" && vapiRef.current !== null);

  return (
    <main className="min-h-screen bg-[#050509] px-5 py-12 text-white">
      <section className="mx-auto w-full max-w-3xl">
        <OwnerAppNavigation
          activePage="receptionist"
          signOutDisabled={isBusy || isInCall}
          navigationDisabled={isBusy || isInCall}
          signOutDisabledReason={
            isInCall
              ? phase === "error"
                ? "The voice session has not been confirmed as ended. Retry ending it before leaving."
                : "End the voice session before signing out."
              : isBusy
                ? "Wait for the receptionist to finish connecting before signing out."
                : undefined
          }
        />

        <div className="mt-8 rounded-3xl border border-white/10 bg-white/[0.035] p-6 shadow-2xl sm:p-9">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-300">
                Febily receptionist
              </p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight">
                Your AI receptionist
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-white/60">
                {voiceSessionEnabled
                  ? "Start a private browser voice session with the assistant assigned to your business."
                  : "Review the receptionist assigned to your business. Live voice sessions are not enabled in this Preview."}
              </p>
            </div>
            <span
              className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-white/70"
              aria-live="polite"
            >
              {phase === "in-call"
                ? "Connected"
                : phase === "connecting"
                  ? "Connecting"
                  : phase === "loading"
                    ? "Checking access"
                    : phase === "ending"
                      ? "Ending"
                      : phase === "signed-out"
                        ? "Sign in required"
                        : phase === "error"
                          ? "Needs attention"
                          : phase === "checking"
                            ? "Checking session"
                            : !voiceSessionEnabled
                              ? "Preview only"
                              : "Ready to start"}
            </span>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            {isInCall ? (
              <>
                {phase === "in-call" && (
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"
                  >
                    {muted ? "Unmute microphone" : "Mute microphone"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={endCall}
                  disabled={phase === "ending"}
                  className="rounded-xl bg-rose-500 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                >
                  {phase === "ending"
                    ? "Ending..."
                    : phase === "error"
                      ? "Retry ending session"
                      : "End session"}
                </button>
              </>
            ) : phase === "checking" ? (
              <span
                className="inline-flex min-h-11 items-center rounded-xl border border-white/10 bg-white/[0.04] px-5 py-3 text-sm font-semibold text-white/50"
                role="status"
              >
                Checking availability...
              </span>
            ) : !voiceSessionEnabled ? (
              <span
                className="inline-flex min-h-11 items-center rounded-xl border border-white/10 bg-white/[0.04] px-5 py-3 text-sm font-semibold text-white/55"
                aria-disabled="true"
              >
                Voice sessions disabled
              </span>
            ) : (
              <button
                type="button"
                onClick={startCall}
                disabled={isBusy || phase === "signed-out"}
                className="rounded-xl bg-emerald-400 px-5 py-3 text-sm font-semibold text-black hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {phase === "loading"
                  ? "Checking access..."
                  : phase === "connecting"
                    ? "Connecting..."
                    : phase === "provisioning"
                      ? "Creating receptionist..."
                      : "Start voice session"}
              </button>
            )}
            {voiceSessionEnabled && !isInCall && (
              <p className="w-full text-xs leading-5 text-white/50">
                Keep this tab in the foreground until you hear the receptionist say hello. Switching tabs during connection can interrupt microphone or audio startup.
              </p>
            )}
            {canProvision && receptionistProvisioningEnabled && phase !== "signed-out" && !isInCall && (
              <button
                type="button"
                onClick={createReceptionist}
                disabled={isBusy}
                className="rounded-xl border border-emerald-300/40 px-5 py-3 text-sm font-semibold text-emerald-200 hover:bg-emerald-300/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {phase === "provisioning"
                  ? "Creating receptionist..."
                  : "Create my receptionist"}
              </button>
            )}
            {canMigrateAssistant && assistantMigrationEnabled && phase !== "signed-out" && !isInCall && (
              <button
                type="button"
                onClick={migrateExistingReceptionist}
                disabled={isBusy}
                className="rounded-xl border border-emerald-300/40 px-5 py-3 text-sm font-semibold text-emerald-200 hover:bg-emerald-300/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {phase === "provisioning"
                  ? "Migrating receptionist..."
                  : "Migrate receptionist to new Vapi organization"}
              </button>
            )}
            {canSyncProfile && phase !== "signed-out" && !isInCall && (
              <button
                type="button"
                onClick={syncReceptionistProfile}
                disabled={isBusy}
                className="rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {phase === "loading"
                  ? "Updating profile..."
                  : "Sync saved business details"}
              </button>
            )}
            {phase === "signed-out" && (
              <a
                href="/account?mode=signin&returnTo=%2Freceptionist"
                className="rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"
              >
                Sign in to Febily
              </a>
            )}
          </div>

          {!voiceSessionEnabled && phase !== "checking" && phase !== "signed-out" && (
            <div
              className="mt-5 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-sm leading-6 text-amber-100/90"
              role="status"
            >
              <p className="font-semibold">Voice sessions are disabled in this environment.</p>
              <p className="mt-1">
                You can review your receptionist here, but a call will not start and no AI minutes
                will be reserved from this Preview.
              </p>
            </div>
          )}

          {!canSyncProfile && phase !== "checking" && phase !== "signed-out" && (
            <div
              className="mt-3 rounded-xl border border-white/10 bg-black/20 p-4 text-sm leading-6 text-white/65"
              role="status"
            >
              Assistant profile sync is unavailable in this environment. You can still edit and
              save business details in Setup; those changes will not be pushed to Vapi from this Preview.
            </div>
          )}

          {message && (
            <p
              className="mt-5 rounded-xl border border-white/10 bg-black/25 p-4 text-sm leading-6 text-white/80"
              role="status"
              aria-live="polite"
            >
              {message}
            </p>
          )}

          <div className="mt-8 rounded-2xl border border-white/10 bg-black/25 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Conversation transcript</h2>
              <span className="text-xs text-white/40">
                {voiceSessionEnabled ? "Visible only during this browser session" : "Unavailable in this Preview"}
              </span>
            </div>
            {!voiceSessionEnabled ? (
              <p className="mt-4 text-sm leading-6 text-white/45">
                A live transcript appears here during an enabled browser voice session. Voice sessions
                are disabled in this Preview, so no conversation can be started here.
              </p>
            ) : transcript.length === 0 ? (
              <p className="mt-4 text-sm text-white/45">
                Your conversation will appear here after the receptionist starts
                speaking.
              </p>
            ) : (
              <ol className="mt-4 space-y-3" aria-live="polite">
                {transcript.map((line) => (
                  <li key={line.id} className="text-sm leading-6">
                    <span className="mr-2 font-semibold text-emerald-300">
                      {line.role === "assistant" ? "Febily" : "You"}
                    </span>
                    <span className="text-white/80">{line.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="mt-6 space-y-2 text-xs leading-5 text-white/45">
            {voiceSessionEnabled ? (
              <p>
                Access is checked by Febily's server on every launch. The browser
                receives only a short-lived token restricted to the assistant
                assigned to your business.
              </p>
            ) : (
              <p>
                Preview-only: browser voice sessions are turned off here. This page will not start
                a call, open an audio stream, or reserve AI minutes.
              </p>
            )}
            <p>
              This is the website voice-session layer. Live voice sessions,
              phone-number activation, and per-business Calendar booking must be
              configured and verified before customer production use.
            </p>
          </div>
        </div>

        <p className="mt-5 text-center text-sm text-white/50">
          Need to review or update your business details?{" "}
          <a href="/setup" className="text-white underline underline-offset-4">
            Open business setup
          </a>
        </p>
      </section>
    </main>
  );
}
