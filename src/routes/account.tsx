import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { acceptCurrentLegalPolicies, getCurrentLegalAcceptance } from "@/lib/legal-acceptance-client";


export const Route = createFileRoute("/account")({
  component: AccountPage,
});

function getRequestedCheckoutPlan(): "Starter" | "Growth" | "Premium" | null {
  const requestedPlan = new URLSearchParams(window.location.search).get("plan");
  return requestedPlan === "Starter" || requestedPlan === "Growth" || requestedPlan === "Premium"
    ? requestedPlan
    : null;
}

function getRequestedReturnTo(): "/setup" | "/dashboard" | "/receptionist" | null {
  const returnTo = new URLSearchParams(window.location.search).get("returnTo");
  return returnTo === "/setup" || returnTo === "/dashboard" || returnTo === "/receptionist"
    ? returnTo
    : null;
}

function getPostAuthDestination(): string {
  const requestedPlan = getRequestedCheckoutPlan();
  if (requestedPlan) return "/?resumePlan=" + encodeURIComponent(requestedPlan) + "#pricing";
  return getRequestedReturnTo() ?? "/setup";
}

function AccountPage() {
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [legalAcceptancePending, setLegalAcceptancePending] = useState(false);
  const [acceptedCurrentPolicies, setAcceptedCurrentPolicies] = useState(false);

  useEffect(() => {
    if (!getRequestedCheckoutPlan() && !getRequestedReturnTo()) return;
    let active = true;

    async function checkExistingSession() {
      const { data, error } = await supabase.auth.getSession();
      if (!active || error || !data.session) return;

      try {
        const accepted = await getCurrentLegalAcceptance(data.session.access_token);
        if (!active) return;
        if (accepted) {
          window.location.assign(getPostAuthDestination());
          return;
        }
        setMode("signin");
        setLegalAcceptancePending(true);
        setMessage("Please review and accept the current Terms of Service and Privacy Policy to continue.");
      } catch (acceptanceError) {
        if (!active) return;
        setMode("signin");
        setLegalAcceptancePending(true);
        setMessage(acceptanceError instanceof Error
          ? acceptanceError.message
          : "Could not verify current policy acceptance. Please try again.");
      }
    }

    void checkExistingSession();
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      if (legalAcceptancePending) {
        if (!acceptedCurrentPolicies) {
          setMessage("Please agree to the Terms of Service and acknowledge the Privacy Policy to continue.");
          return;
        }
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !sessionData.session) {
          setLegalAcceptancePending(false);
          throw new Error("Your sign-in session expired. Please sign in again.");
        }
        await acceptCurrentLegalPolicies(sessionData.session.access_token);
        window.location.assign(getPostAuthDestination());
        return;
      }

      if (mode === "signup") {
        if (!acceptedCurrentPolicies) {
          setMessage("Please agree to the Terms of Service and acknowledge the Privacy Policy before creating an account.");
          return;
        }

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: (() => {
              const confirmationUrl = new URL("/account", window.location.origin);
              const requestedPlan = getRequestedCheckoutPlan();
              if (requestedPlan) confirmationUrl.searchParams.set("plan", requestedPlan);
              const returnTo = getRequestedReturnTo();
              if (returnTo) confirmationUrl.searchParams.set("returnTo", returnTo);
              return confirmationUrl.toString();
            })(),
          },
        });

        if (error) throw error;

        if (data.session) {
          await acceptCurrentLegalPolicies(data.session.access_token);
          window.location.assign(getPostAuthDestination());
          return;
        }

        setAcceptedCurrentPolicies(false);
        setMessage("Account created. Check your email for a confirmation link, then sign in. We'll ask you to accept the current policies after your email is confirmed.");
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) throw error;

        const accepted = await getCurrentLegalAcceptance(data.session.access_token);
        if (!accepted) {
          setLegalAcceptancePending(true);
          setAcceptedCurrentPolicies(false);
          setMessage("Please review and accept the current Terms of Service and Privacy Policy to continue.");
          return;
        }

        window.location.assign(getPostAuthDestination());
        return;
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#030306] px-5 py-12 text-white">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.03] p-7">
        <a href="/" className="text-sm text-white/60 hover:text-white">
          ← Back to Febily
        </a>

        <h1 className="mt-7 text-3xl font-semibold">
          {legalAcceptancePending
            ? "Accept updated policies"
            : mode === "signup"
              ? "Create your account"
              : "Welcome back"}
        </h1>

        <p className="mt-2 text-sm leading-6 text-white/60">
          Manage your salon or barbershop's personalized AI receptionist.
        </p>

        <form onSubmit={handleSubmit} className="mt-7 space-y-4">
          <label className="block text-sm">
            Email
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
              placeholder="you@example.com"
              disabled={legalAcceptancePending}
            />
          </label>

          <label className="block text-sm">
            Password
            <input
              type="password"
              autoComplete={
                mode === "signup" ? "new-password" : "current-password"
              }
              minLength={6}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
              placeholder="At least 6 characters"
              disabled={legalAcceptancePending}
            />
          </label>

          {(mode === "signup" || legalAcceptancePending) && (
            <label className="flex items-start gap-3 text-sm leading-6 text-white/75">
              <input
                type="checkbox"
                required
                checked={acceptedCurrentPolicies}
                onChange={(event) => setAcceptedCurrentPolicies(event.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-white"
              />
              <span>
                I agree to the{" "}
                <a href="/terms" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-white">
                  Terms of Service
                </a>{" "}
                and acknowledge the{" "}
                <a href="/privacy" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-white">
                  Privacy Policy
                </a>.
              </span>
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-white px-4 py-3 font-semibold text-black disabled:opacity-50"
          >
            {loading
              ? "Please wait..."
              : legalAcceptancePending
                ? "Accept and continue"
                : mode === "signup"
                  ? "Create account"
                  : "Sign in"}
          </button>
        </form>

        {message && (
          <p role="status" className="mt-5 break-words text-sm text-emerald-300">
            {message}
          </p>
        )}

        {!legalAcceptancePending && (
          <p className="mt-6 text-sm text-white/60">
            {mode === "signup"
              ? "Already have an account?"
              : "New to Febily?"}{" "}
            <button
              type="button"
              onClick={() => {
                setMode(mode === "signup" ? "signin" : "signup");
                setAcceptedCurrentPolicies(false);
                setMessage("");
              }}
              className="font-medium text-white underline underline-offset-4"
            >
              {mode === "signup" ? "Sign in" : "Create an account"}
            </button>
          </p>
        )}
      </section>
    </main>
  );
}
