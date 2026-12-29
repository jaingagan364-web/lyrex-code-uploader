import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Clock3,
  CreditCard,
  Download,
  LoaderCircle,
  Phone,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { getCurrentLegalAcceptance } from "@/lib/legal-acceptance-client";
import { OwnerAppNavigation } from "@/components/OwnerAppNavigation";

type DashboardData = {
  business?: {
    name: string;
    timezone: string | null;
  };
  subscription?: {
    state: "missing" | "ambiguous" | "active" | "trialing" | "past_due" | "paused" | "needs_attention" | "unrecognized_plan";
    planName: string | null;
    periodEnd: string | null;
  };
  billingManagementAvailable?: boolean;
  usage?: {
    includedMinutes: number;
    usedSeconds: number;
    reservedSeconds: number;
    remainingSeconds: number;
    currentPeriodStart: string;
    currentPeriodEnd: string;
  } | null;
  phoneNumber?: {
    phone_number: string;
    provider: string;
    status: string;
  } | null;
  phoneNumberNeedsReview?: boolean;
  readiness?: {
    receptionistProvisioningStatus: string;
    receptionistProvisioned: boolean;
    calendarStatus: string;
    calendarSelected: boolean;
    calendarIntegrationAvailable: boolean;
    phoneNumberActivationAvailable: boolean;
  };
  calls?: Array<{
    startedAt: string;
    durationSeconds: number;
    callType: string | null;
  }>;
  appointments?: Array<{
    id: string;
    customerName: string | null;
    startsAt: string;
    endsAt: string;
  }>;
  uncertainAppointments?: Array<{
    id: string;
    customerName: string | null;
    startsAt: string;
    endsAt: string;
  }>;
  error?: string;
};

type LoadState = "loading" | "ready" | "signed-out" | "needs-setup" | "needs-review" | "error";

export const Route = createFileRoute("/dashboard")({
  component: BusinessDashboardPage,
});

function secondsLabel(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  if (minutes === 0) return `${remainder}s`;
  if (remainder === 0) return `${minutes}m`;
  return `${minutes}m ${remainder}s`;
}

function minutesLabel(seconds: number) {
  return (Math.max(0, seconds) / 60).toLocaleString("en-US", {
    maximumFractionDigits: 1,
  });
}

function dateLabel(value: string, timezone: string | null | undefined) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone || "UTC",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(date);
  }
}

function BusinessDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const [billingAction, setBillingAction] = useState<"manage" | "cancel" | null>(null);
  const [billingError, setBillingError] = useState("");
  const [needsLegalAcceptance, setNeedsLegalAcceptance] = useState(false);
  const [dataExporting, setDataExporting] = useState(false);
  const [dataExportError, setDataExportError] = useState("");
  const [dataExportMessage, setDataExportMessage] = useState("");
  const [uncertainBookingActionId, setUncertainBookingActionId] = useState<string | null>(null);
  const [uncertainBookingError, setUncertainBookingError] = useState("");
  const [uncertainBookingMessage, setUncertainBookingMessage] = useState("");

  const loadDashboard = useCallback(async () => {
    setState("loading");
    setError("");

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) {
        setData(null);
        setState("signed-out");
        return;
      }
      try {
        setNeedsLegalAcceptance(!await getCurrentLegalAcceptance(accessToken));
      } catch {
        // Keep billing/cancellation access visible if the acceptance status
        // service is temporarily unavailable; all paid/write APIs fail closed.
        setNeedsLegalAcceptance(true);
      }

      const response = await fetch("/api/business/dashboard", {
        method: "GET",
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      const result = (await response.json().catch(() => ({}))) as DashboardData;
      if (!response.ok) {
        if (response.status === 401) {
          setData(null);
          setState("signed-out");
          return;
        }
        // The dashboard API returns 404 only when this signed-in owner has
        // not created a business profile yet. Turn that into the next setup
        // step instead of presenting it as a server failure.
        if (response.status === 404) {
          setData(null);
          setState("needs-setup");
          return;
        }
        if (response.status === 409) {
          setData(null);
          setError(result.error || "Your business profiles need support review before continuing.");
          setState("needs-review");
          return;
        }
        throw new Error(result.error || "Could not load your business dashboard.");
      }

      setData(result);
      setState("ready");
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Your business dashboard is temporarily unavailable.",
      );
      setState("error");
    }
  }, []);

  async function reconcileUncertainBooking(bookingId: string) {
    setUncertainBookingActionId(bookingId);
    setUncertainBookingError("");
    setUncertainBookingMessage("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) throw new Error("Sign in again to review this booking.");
      const response = await fetch("/api/calendar/google/reconcile-booking", {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ bookingId }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({})) as {
        error?: string;
        state?: "confirmed" | "released";
      };
      if (!response.ok) throw new Error(result.error || "This booking could not be reconciled safely.");
      setUncertainBookingMessage(
        result.state === "confirmed"
          ? "The matching Google Calendar event was verified and the booking is now confirmed."
          : "Google Calendar confirmed that this event does not exist. The temporary booking hold was released.",
      );
      await loadDashboard();
    } catch (reconcileError) {
      setUncertainBookingError(
        reconcileError instanceof Error
          ? reconcileError.message
          : "This booking could not be reconciled safely. Its time remains protected.",
      );
    } finally {
      setUncertainBookingActionId(null);
    }
  }

  async function downloadAccountData() {
    setDataExporting(true);
    setDataExportError("");
    setDataExportMessage("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) throw new Error("Sign in again to download your account data.");
      const response = await fetch("/api/account/data-export", {
        method: "GET", headers: { authorization: `Bearer ${accessToken}` }, cache: "no-store",
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error || "Your data export could not be prepared.");
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "febily-account-data.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setDataExportMessage("Your Febily data export is ready.");
    } catch (exportError) {
      setDataExportError(exportError instanceof Error ? exportError.message : "Your data export could not be prepared. Please try again or contact support.");
    } finally {
      setDataExporting(false);
    }
  }

  async function openBillingPortal(action: "manage" | "cancel") {
    setBillingAction(action);
    setBillingError("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) {
        throw new Error("Sign in again to manage your billing.");
      }

      const response = await fetch("/api/paddle/customer-portal", {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({})) as {
        url?: string;
        error?: string;
      };
      if (!response.ok || typeof result.url !== "string") {
        throw new Error(result.error || "Billing management is temporarily unavailable.");
      }

      window.location.assign(result.url);
    } catch (billingLoadError) {
      setBillingError(
        billingLoadError instanceof Error
          ? billingLoadError.message
          : "Billing management is temporarily unavailable.",
      );
      setBillingAction(null);
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const usage = data?.usage ?? null;
  const includedSeconds = usage ? usage.includedMinutes * 60 : 0;
  const accountedSeconds = usage ? usage.usedSeconds + usage.reservedSeconds : 0;
  // Keep small but real usage visible instead of rounding a sub-0.5% value to 0%.
  const percentUsed = includedSeconds > 0
    ? Math.min(100, Number(((accountedSeconds / includedSeconds) * 100).toFixed(1)))
    : 0;
  const planState = data?.subscription?.state;
  const planMessage = planState === "missing"
    ? "No Febily subscription was found for this business."
    : planState === "ambiguous"
      ? "More than one subscription is linked to this business. Contact support before using the receptionist."
      : planState === "unrecognized_plan"
        ? "The Paddle price for this subscription is not mapped to a Febily plan. Contact support before using the receptionist."
        : planState === "past_due"
          ? data?.billingManagementAvailable
            ? "Your subscription payment is past due. Use Manage billing above to review your payment method."
            : "Your subscription payment is past due. Contact Febily Support to review billing."
          : planState === "paused"
            ? data?.billingManagementAvailable
              ? "Your subscription is paused. Use Manage billing above to review its status."
              : "Your subscription is paused. Contact Febily Support to review billing."
            : planState === "needs_attention"
              ? "The subscription billing period is missing or expired. Contact Febily Support before using the receptionist."
              : "";

  return (
    <main className="min-h-screen bg-[#050509] px-4 py-8 text-white sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-6xl">
        <OwnerAppNavigation
          activePage="dashboard"
          signOutDisabled={billingAction !== null}
          navigationDisabled={billingAction !== null}
          signOutDisabledReason={billingAction !== null ? "Wait for the billing portal request to finish before signing out." : undefined}
        />
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-300">
              Business overview
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              {data?.business?.name || "Your dashboard"}
            </h1>
            <p className="mt-2 text-sm text-white/50">
              Your appointments, receptionist calls, and included AI minutes in one place.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadDashboard()}
              disabled={state === "loading"}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/10 px-3.5 text-sm text-white/75 transition hover:bg-white/[0.06] disabled:opacity-50"
            >
              {state === "loading"
                ? <LoaderCircle className="h-4 w-4 animate-spin" />
                : <RefreshCw className="h-4 w-4" />}
              Refresh
            </button>
            {data?.billingManagementAvailable && (
              <>
                <button
                  type="button"
                  onClick={() => void openBillingPortal("manage")}
                  disabled={billingAction !== null}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-3.5 text-sm font-semibold text-white/85 transition hover:bg-white/[0.06] disabled:opacity-50"
                >
                  {billingAction === "manage"
                    ? <LoaderCircle className="h-4 w-4 animate-spin" />
                    : <CreditCard className="h-4 w-4" />}
                  Manage billing
                </button>
                <button
                  type="button"
                  onClick={() => void openBillingPortal("cancel")}
                  disabled={billingAction !== null}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/10 px-3.5 text-sm text-white/65 transition hover:bg-white/[0.06] disabled:opacity-50"
                >
                  {billingAction === "cancel"
                    ? <LoaderCircle className="h-4 w-4 animate-spin" />
                    : null}
                  Cancel subscription
                </button>
              </>
            )}
            <a
              href="/setup"
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-semibold text-black transition hover:bg-white/90"
            >
              <Settings2 className="h-4 w-4" />
              Business setup
            </a>
          </div>
        </header>

        {billingError && (
          <section className="mt-5 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-3 text-sm text-amber-100/90" role="alert">
            {billingError}
          </section>
        )}

        {needsLegalAcceptance && (
          <section className="mt-5 rounded-xl border border-amber-300/25 bg-amber-300/[0.06] p-4 text-sm leading-6 text-amber-100/90">
            <p className="font-semibold">Review Febily's updated policies</p>
            <p className="mt-1">
              Accept the current Terms of Service and acknowledge the Privacy Policy before
              changing business setup or using the receptionist. You can still manage or cancel
              your subscription here.
            </p>
            <a href="/account?returnTo=%2Fdashboard" className="mt-3 inline-flex font-semibold text-white underline underline-offset-4">
              Review and accept policies
            </a>
          </section>
        )}

        {state === "loading" && (
          <div className="mt-10 flex min-h-56 items-center justify-center gap-3 text-sm text-white/50">
            <LoaderCircle className="h-5 w-5 animate-spin" />
            Loading your business data...
          </div>
        )}

        {state === "signed-out" && (
          <section className="mt-10 rounded-2xl border border-white/10 bg-white/[0.035] p-7">
            <h2 className="text-xl font-semibold">Sign in to view your dashboard</h2>
            <p className="mt-2 text-sm text-white/55">
              Your business information and call usage are only available to its signed-in owner.
            </p>
            <a href="/account?mode=signin&returnTo=%2Fdashboard" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black">
              Sign in <ArrowRight className="h-4 w-4" />
            </a>
          </section>
        )}

        {state === "needs-setup" && (
          <section className="mt-10 rounded-2xl border border-white/10 bg-white/[0.035] p-7">
            <h2 className="text-xl font-semibold">Finish setting up your business</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-white/55">
              Your dashboard is ready once you save your salon or barbershop profile. Add your business details and receptionist instructions to continue.
            </p>
            <a
              href="/setup"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black"
            >
              Complete business setup <ArrowRight className="h-4 w-4" />
            </a>
          </section>
        )}

        {state === "needs-review" && (
          <section role="alert" className="mt-10 rounded-2xl border border-amber-300/25 bg-amber-300/[0.06] p-6">
            <h2 className="font-semibold text-amber-100">Business profiles need support review</h2>
            <p className="mt-2 text-sm leading-6 text-amber-100/75">{error}</p>
            <p className="mt-2 text-sm leading-6 text-amber-100/75">
              Febily will not guess which profile to use or change billing and receptionist links automatically.
            </p>
            <a
              href="mailto:febilysupport@gmail.com?subject=Febily%20business%20profile%20review"
              className="mt-4 inline-flex font-semibold text-white underline underline-offset-4"
            >
              Contact Febily Support
            </a>
          </section>
        )}

        {state === "error" && (
          <section className="mt-10 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-6">
            <div className="flex items-center gap-2 text-rose-200">
              <ShieldAlert className="h-5 w-5" />
              <h2 className="font-semibold">Dashboard unavailable</h2>
            </div>
            <p className="mt-2 text-sm text-white/60">{error}</p>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="mt-5 rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold hover:bg-white/[0.06]"
            >
              Try again
            </button>
          </section>
        )}

        {state === "ready" && data && (
          <>
            <section className="mt-8 rounded-2xl border border-white/[0.09] bg-white/[0.035] p-5 sm:p-6" aria-labelledby="setup-readiness-heading">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300">Owner setup</p>
                  <h2 id="setup-readiness-heading" className="mt-2 text-xl font-semibold">Receptionist readiness</h2>
                  <p className="mt-1 text-sm text-white/45">A live status from your saved business, subscription and connection records.</p>
                </div>
                <a href="/setup" className="text-sm text-emerald-200 transition hover:text-white">Manage setup <ArrowRight className="inline h-3.5 w-3.5" /></a>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/[0.08] bg-black/20 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-white/85">Subscription</p>
                    <span className={planState === "active" || planState === "trialing" ? "text-xs text-emerald-200" : "text-xs text-amber-200"}>
                      {planState === "active"
                        ? "Active"
                        : planState === "trialing"
                          ? "Trial"
                          : planState === "past_due"
                            ? "Past due"
                            : planState === "paused"
                              ? "Paused"
                              : "Needs attention"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-white/45">
                    {data.subscription?.planName
                      ? data.subscription.planName + " plan"
                      : planState === "missing"
                        ? "No active Febily plan found"
                        : planState === "ambiguous"
                          ? "Multiple active subscriptions found"
                          : "Plan could not be identified"}
                  </p>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-black/20 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-white/85">AI receptionist</p>
                    <span className={data.readiness?.receptionistProvisioned ? "text-xs text-emerald-200" : "text-xs text-amber-200"}>
                      {data.readiness?.receptionistProvisioned
                        ? "Created"
                        : data.readiness?.receptionistProvisioningStatus === "provisioning"
                          ? "Creating"
                          : data.readiness?.receptionistProvisioningStatus === "failed"
                            ? "Needs retry"
                            : "Not created"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-white/45">
                    {data.readiness?.receptionistProvisioned
                      ? "Your dedicated receptionist is assigned to this business."
                      : "Create your business-specific receptionist to continue."}
                  </p>
                  <a href="/receptionist" className="mt-3 inline-flex text-xs font-semibold text-emerald-200 transition hover:text-white">
                    {data.readiness?.receptionistProvisioned ? "Open receptionist" : "Create receptionist"} <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </a>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-black/20 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-white/85">Google Calendar</p>
                    <span className={
                      data.readiness?.calendarSelected && data.readiness.calendarIntegrationAvailable !== false
                        ? "text-xs text-emerald-200"
                        : "text-xs text-amber-200"
                    }>
                      {data.readiness?.calendarSelected
                        ? data.readiness.calendarIntegrationAvailable === false
                          ? "Saved · unavailable here"
                          : "Connected"
                        : data.readiness?.calendarStatus === "reconnect_required" || data.readiness?.calendarStatus === "revoked"
                          ? "Reconnect"
                          : "Not connected"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-white/45">
                    {data.readiness?.calendarSelected
                      ? data.readiness.calendarIntegrationAvailable === false
                        ? "A calendar connection is saved, but Google Calendar access is disabled on this deployment. Your saved connection is unchanged."
                        : "A calendar is selected for appointment availability and booking."
                      : "Connect Google Calendar and select the calendar for this business."}
                  </p>
                  <a href="/setup" className="mt-3 inline-flex text-xs font-semibold text-emerald-200 transition hover:text-white">
                    {data.readiness?.calendarSelected ? "View calendar settings" : "Connect calendar"} <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </a>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-black/20 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-white/85">Phone number</p>
                    <span className={
                      data.phoneNumberNeedsReview
                        ? "text-xs text-amber-200"
                        : data.phoneNumber && data.readiness?.phoneNumberActivationAvailable
                          ? "text-xs text-emerald-200"
                          : "text-xs text-amber-200"
                    }>
                      {data.phoneNumberNeedsReview
                        ? "Needs review"
                        : data.phoneNumber
                          ? data.readiness?.phoneNumberActivationAvailable
                            ? "Connected"
                            : "Saved · unavailable here"
                          : data.readiness?.phoneNumberActivationAvailable
                            ? "Not connected"
                            : "Activation unavailable here"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-white/45">
                    {data.phoneNumber
                      ? data.readiness?.phoneNumberActivationAvailable
                        ? data.phoneNumber.phone_number
                        : `${data.phoneNumber.phone_number} · saved mapping; phone activation is unavailable on this deployment. Your Vapi number and mapping are unchanged.`
                      : data.phoneNumberNeedsReview
                        ? "Multiple active phone mappings need support review."
                        : data.readiness?.phoneNumberActivationAvailable
                          ? "Import or connect an existing Twilio number in Setup."
                          : "Phone-number activation is disabled or incomplete on this deployment."}
                  </p>
                  <a href="/setup" className="mt-3 inline-flex text-xs font-semibold text-emerald-200 transition hover:text-white">
                    Manage phone number <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </section>

            {planMessage && (
              <section className="mt-8 flex gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-sm text-amber-100/90">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
                <div className="min-w-0">
                  <p>{planMessage}</p>
                  {planState === "missing" ? (
                    <a
                      href="/#pricing"
                      className="mt-3 inline-flex font-semibold text-white underline underline-offset-4"
                    >
                      Choose a plan
                    </a>
                  ) : (planState === "past_due" || planState === "paused") && data.billingManagementAvailable ? (
                    <p className="mt-3 text-xs text-amber-100/75">
                      Use the Manage billing action at the top of this page.
                    </p>
                  ) : (
                    <a
                      href="mailto:febilysupport@gmail.com?subject=Febily%20subscription%20review"
                      className="mt-3 inline-flex font-semibold text-white underline underline-offset-4"
                    >
                      Contact Febily Support
                    </a>
                  )}
                </div>
              </section>
            )}

            <section className="mt-8 grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-white/[0.09] bg-white/[0.035] p-5">
                <div className="flex items-center justify-between text-white/55">
                  <span className="text-sm">Minutes remaining</span>
                  <Clock3 className="h-4 w-4" />
                </div>
                <p className="mt-5 text-3xl font-semibold tabular-nums">
                  {usage ? minutesLabel(usage.remainingSeconds) : "—"}
                  <span className="ml-1 text-base font-medium text-white/40">min</span>
                </p>
                <p className="mt-2 text-xs text-white/40">
                  {usage ? `Out of ${usage.includedMinutes} included this billing period` : "Available after plan verification"}
                </p>
              </div>

              <div className="rounded-2xl border border-white/[0.09] bg-white/[0.035] p-5">
                <div className="flex items-center justify-between text-white/55">
                  <span className="text-sm">Minutes used</span>
                  <Activity className="h-4 w-4" />
                </div>
                <p className="mt-5 text-3xl font-semibold tabular-nums">
                  {usage ? minutesLabel(usage.usedSeconds) : "—"}
                  <span className="ml-1 text-base font-medium text-white/40">min</span>
                </p>
                <p className="mt-2 text-xs text-white/40">
                  {usage ? `${secondsLabel(usage.reservedSeconds)} currently reserved` : "Usage ledger"}
                </p>
              </div>

              <div className="rounded-2xl border border-white/[0.09] bg-white/[0.035] p-5">
                <div className="flex items-center justify-between text-white/55">
                  <span className="text-sm">Phone receptionist</span>
                  <Phone className="h-4 w-4" />
                </div>
                <p className="mt-5 truncate text-2xl font-semibold">
                  {data.phoneNumber?.phone_number || "Not connected"}
                </p>
                <p className="mt-2 text-xs text-white/40">
                  {data.phoneNumberNeedsReview
                    ? "Multiple active numbers need support review"
                    : data.phoneNumber
                      ? data.readiness?.phoneNumberActivationAvailable
                        ? `Connected · ${data.phoneNumber.provider}`
                        : "Saved · activation unavailable here"
                      : data.readiness?.phoneNumberActivationAvailable
                        ? "Connect a number in business setup"
                        : "Phone activation unavailable on this deployment"}
                </p>
              </div>
            </section>

            {usage && (
              <section className="mt-5 rounded-2xl border border-white/[0.09] bg-white/[0.035] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{data.subscription?.planName || "Current plan"} usage</p>
                    <p className="mt-1 text-xs text-white/45">
                      {secondsLabel(usage.usedSeconds)} used · {secondsLabel(usage.reservedSeconds)} reserved
                    </p>
                  </div>
                  <p className="text-sm tabular-nums text-white/60">{percentUsed}% accounted for</p>
                </div>
                <div
                  className="mt-4 h-2 overflow-hidden rounded-full bg-white/10"
                  role="progressbar"
                  aria-label="Included AI minutes accounted for"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percentUsed}
                >
                  <div
                    className="h-full rounded-full bg-emerald-300 transition-[width]"
                    style={{ width: `${percentUsed}%` }}
                  />
                </div>
                <p className="mt-3 text-xs text-white/40">
                  Billing period ends {usage.currentPeriodEnd
                    ? dateLabel(usage.currentPeriodEnd, data.business?.timezone).replace(/^[^,]+, /, "")
                    : "when your subscription renews"}
                </p>
              </section>
            )}

            <section className="mt-8 grid gap-5 lg:grid-cols-2">
              <div className="rounded-2xl border border-white/[0.09] bg-white/[0.035] p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-white/55">
                      <CalendarDays className="h-4 w-4" />
                      <span className="text-xs font-semibold uppercase tracking-[0.16em]">Upcoming appointments</span>
                    </div>
                    <h2 className="mt-2 text-xl font-semibold">Your calendar</h2>
                  </div>
                  <a href="/setup" className="text-xs text-white/50 transition hover:text-white">Manage setup</a>
                </div>
                {(data.uncertainAppointments ?? []).length > 0 && (
                  <div className="mb-5 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-4">
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" />
                      <div>
                        <h3 className="text-sm font-semibold text-amber-100">Bookings needing review</h3>
                        <p className="mt-1 text-xs leading-5 text-white/55">
                          A previous Google Calendar request did not return a verifiable result. These times remain protected.
                          Check the connected calendar to confirm an event or safely release a hold if no event exists.
                        </p>
                      </div>
                    </div>
                    <ul className="mt-3 divide-y divide-white/[0.07]">
                      {(data.uncertainAppointments ?? []).map((appointment) => (
                        <li key={appointment.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-white/85">
                              {appointment.customerName || "Customer"}
                            </p>
                            <p className="mt-1 text-xs text-white/45">
                              {dateLabel(appointment.startsAt, data.business?.timezone)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void reconcileUncertainBooking(appointment.id)}
                            disabled={uncertainBookingActionId !== null}
                            className="inline-flex items-center gap-2 rounded-lg border border-amber-200/20 bg-amber-200/[0.08] px-3 py-2 text-xs font-semibold text-amber-100 transition hover:bg-amber-200/[0.14] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {uncertainBookingActionId === appointment.id
                              ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                              : <RefreshCw className="h-3.5 w-3.5" />}
                            Check Google Calendar
                          </button>
                        </li>
                      ))}
                    </ul>
                    {uncertainBookingError && <p role="alert" className="mt-3 text-xs text-rose-200">{uncertainBookingError}</p>}
                    {uncertainBookingMessage && <p role="status" className="mt-3 text-xs text-emerald-200">{uncertainBookingMessage}</p>}
                  </div>
                )}
                {(data.appointments ?? []).length === 0 ? (
                  <p className="mt-7 rounded-xl border border-dashed border-white/10 p-5 text-sm text-white/40">
                    No upcoming confirmed Febily appointments were found.
                  </p>
                ) : (
                  <ul className="mt-5 divide-y divide-white/[0.07]">
                    {(data.appointments ?? []).map((appointment) => (
                      <li key={appointment.id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-white/90">
                            {appointment.customerName || "Customer"}
                          </p>
                          <p className="mt-1 text-xs text-white/45">
                            {dateLabel(appointment.startsAt, data.business?.timezone)}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full border border-emerald-300/20 bg-emerald-300/[0.06] px-2.5 py-1 text-[11px] text-emerald-200">
                          Confirmed
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-white/[0.09] bg-white/[0.035] p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-white/55">
                      <Phone className="h-4 w-4" />
                      <span className="text-xs font-semibold uppercase tracking-[0.16em]">Recent receptionist calls</span>
                    </div>
                    <h2 className="mt-2 text-xl font-semibold">Call activity</h2>
                  </div>
                  <Sparkles className="h-5 w-5 text-emerald-200/70" />
                </div>
                {(data.calls ?? []).length === 0 ? (
                  <p className="mt-7 rounded-xl border border-dashed border-white/10 p-5 text-sm text-white/40">
                    No completed calls have been recorded yet.
                  </p>
                ) : (
                  <ul className="mt-5 divide-y divide-white/[0.07]">
                    {(data.calls ?? []).map((call, index) => (
                      <li key={`${call.startedAt}-${index}`} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white/90">
                            {call.callType === "inboundPhoneCall" ? "Inbound phone call" : "Receptionist session"}
                          </p>
                          <p className="mt-1 text-xs text-white/45">
                            {dateLabel(call.startedAt, data.business?.timezone)}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm tabular-nums text-white/65">
                          {secondsLabel(call.durationSeconds)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section aria-labelledby="account-data-heading" className="mt-6 rounded-2xl border border-white/[0.09] bg-white/[0.035] p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-5">
                <div className="max-w-2xl">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/45">Privacy and account</p>
                  <h2 id="account-data-heading" className="mt-2 text-xl font-semibold">Your data</h2>
                  <p className="mt-2 text-sm leading-6 text-white/60">
                    Download the account and business records Febily stores, including appointments, subscription references,
                    calendar connection details and receptionist usage. Authentication secrets are never included.
                  </p>
                  <p className="mt-3 text-xs leading-5 text-white/40">
                    The export does not retrieve records held only by Google, Paddle, Vapi, Formspree or Gmail.
                    Account deletion is reviewed through support so active billing, connected services and provider-held
                    records are not left behind.
                  </p>
                  <a href="mailto:febilysupport@gmail.com?subject=Febily%20account%20deletion%20request"
                    className="mt-3 inline-flex text-sm font-medium text-white/75 underline underline-offset-4 transition hover:text-white">
                    Request an account-deletion review
                  </a>
                </div>
                <button type="button" onClick={() => void downloadAccountData()} disabled={dataExporting || state !== "ready"}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-50">
                  {dataExporting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {dataExporting ? "Preparing export..." : "Download my data"}
                </button>
              </div>
              {dataExportMessage && <p role="status" className="mt-4 text-sm text-emerald-200">{dataExportMessage}</p>}
              {dataExportError && <p role="alert" className="mt-4 text-sm text-rose-200">{dataExportError}</p>}
            </section>

            <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-5 text-xs text-white/40">
              <p>Business data is scoped to the signed-in owner account.</p>
              <a href="/receptionist" className="inline-flex items-center gap-2 text-white/65 transition hover:text-white">
                Open receptionist <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </footer>
          </>
        )}
      </div>
    </main>
  );
}
