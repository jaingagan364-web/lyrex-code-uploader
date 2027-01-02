import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { acceptCurrentLegalPolicies, getCurrentLegalAcceptance } from "@/lib/legal-acceptance-client";


export const Route = createFileRoute("/account")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...search,
    mode: search.mode === "signin" ? ("signin" as const) : ("signup" as const),
  }),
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

function getAccountConfirmationUrl(): string {
  const confirmationUrl = new URL("/account", window.location.origin);
  // Distinguish an email-verification return from an ordinary account-page
  // visit so the confirmed user is taken through the policy gate even when
  // signup did not originate from a plan or protected-page link.
  confirmationUrl.searchParams.set("emailConfirmation", "1");
  const requestedPlan = getRequestedCheckoutPlan();
  if (requestedPlan) confirmationUrl.searchParams.set("plan", requestedPlan);
  const returnTo = getRequestedReturnTo();
  if (returnTo) confirmationUrl.searchParams.set("returnTo", returnTo);
  return confirmationUrl.toString();
}

function AccountPage() {
  const requestedMode = Route.useSearch().mode;
  const [mode, setMode] = useState<"signup" | "signin" | "reset" | "update-password" | "change-email">(requestedMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [legalAcceptancePending, setLegalAcceptancePending] = useState(false);
  const [acceptedCurrentPolicies, setAcceptedCurrentPolicies] = useState(false);
  const [signupConfirmationPending, setSignupConfirmationPending] = useState(false);
  const [resendingConfirmation, setResendingConfirmation] = useState(false);

  useEffect(() => {
    setMode(requestedMode);
  }, [requestedMode]);

  useEffect(() => {
    let active = true;
    const authListener = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY" && active) {
        setMode("update-password");
        setPassword("");
        setConfirmPassword("");
        setMessage("Choose a new password to finish resetting your account.");
      }
    });

    async function initialiseAccountPage() {
      const searchParams = new URLSearchParams(window.location.search);
      const recoveryRequested = searchParams.get("recovery") === "1";
      const emailConfirmationRequested = searchParams.get("emailConfirmation") === "1";
      const changeEmailRequested = searchParams.get("changeEmail") === "1";
      const emailChangeCallback = searchParams.get("emailChange") === "1";
      const { data, error } = await supabase.auth.getSession();
      if (!active) return;

      if (recoveryRequested) {
        if (error || !data.session) {
          setMode("signin");
          setMessage("This password reset link is invalid or expired. Request a new one.");
          return;
        }
        setMode("update-password");
        setConfirmPassword("");
        setMessage("Choose a new password to finish resetting your account.");
        return;
      }

      if (error || !data.session) {
        if (changeEmailRequested || emailChangeCallback) {
          setMode("signin");
          setMessage("Sign in to your existing Febily account before changing its email address.");
          return;
        }
        if (emailConfirmationRequested) {
          setMode("signin");
          setSignupConfirmationPending(true);
          setMessage("We could not start a signed-in session from this confirmation link. Try signing in if your email is confirmed, or request another confirmation link below.");
        }
        return;
      }
      if (changeEmailRequested || emailChangeCallback) {
        setMode("change-email");
        setEmail("");
        setMessage(emailChangeCallback
          ? "Email confirmation link opened. If Supabase sent confirmations to both addresses, open each message in your Gmail inbox. Then sign in with the updated address."
          : "Change the email on this existing account. Your business and account history stay attached to the same account.");
        return;
      }

      if (
        !emailConfirmationRequested &&
        !getRequestedCheckoutPlan() &&
        !getRequestedReturnTo()
      ) {
        return;
      }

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

    void initialiseAccountPage();
    return () => {
      active = false;
      authListener.data.subscription.unsubscribe();
    };
  }, []);

  async function resendSignupConfirmation() {
    if (!email.trim() || resendingConfirmation) return;
    setResendingConfirmation(true);
    setMessage("");

    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          emailRedirectTo: getAccountConfirmationUrl(),
        },
      });
      if (error) {
        setMessage("Could not resend the confirmation email. Check the address and try again.");
        return;
      }
      setMessage("If an unconfirmed Febily account exists for this email, a new confirmation link has been sent.");
    } catch {
      setMessage("Could not resend the confirmation email. Check your connection and try again.");
    } finally {
      setResendingConfirmation(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((mode === "signup" || mode === "update-password") && password !== confirmPassword) {
      setMessage("Your passwords do not match.");
      return;
    }
    setLoading(true);
    setMessage("");

    try {
      if (mode === "change-email") {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !sessionData.session) {
          throw new Error("Sign in to your existing Febily account before changing its email address.");
        }
        const newEmail = email.trim().toLowerCase();
        if (!newEmail || newEmail === sessionData.session.user.email?.toLowerCase()) {
          throw new Error("Enter a different email address for this account.");
        }
        const emailChangeUrl = new URL("/account", window.location.origin);
        emailChangeUrl.searchParams.set("emailChange", "1");
        const { error } = await supabase.auth.updateUser(
          { email: newEmail },
          { emailRedirectTo: emailChangeUrl.toString() },
        );
        if (error) throw error;
        setMessage("Confirmation email sent. Depending on your Supabase security settings, you may receive confirmation links for both the current and new address. Open all required links in the same Gmail inbox. Your business remains on this same Febily account.");
        return;
      }

      if (mode === "reset") {
        const recoveryUrl = new URL("/account", window.location.origin);
        recoveryUrl.searchParams.set("recovery", "1");
        const requestedPlan = getRequestedCheckoutPlan();
        const returnTo = getRequestedReturnTo();
        if (requestedPlan) recoveryUrl.searchParams.set("plan", requestedPlan);
        if (returnTo) recoveryUrl.searchParams.set("returnTo", returnTo);

        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: recoveryUrl.toString(),
        });
        if (error) throw error;
        setMessage("If an account exists for this email, a password reset link has been sent.");
        return;
      }

      if (mode === "update-password") {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;

        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !sessionData.session) {
          throw new Error("Your password was updated, but your reset session expired. Please sign in again.");
        }

        const accepted = await getCurrentLegalAcceptance(sessionData.session.access_token);
        if (!accepted) {
          setMode("signin");
          setLegalAcceptancePending(true);
          setAcceptedCurrentPolicies(false);
          setMessage("Please review and accept the current Terms of Service and Privacy Policy to continue.");
          return;
        }

        window.location.assign(getPostAuthDestination());
        return;
      }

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
            emailRedirectTo: getAccountConfirmationUrl(),
          },
        });

        if (error) throw error;

        if (data.session) {
          await acceptCurrentLegalPolicies(data.session.access_token);
          window.location.assign(getPostAuthDestination());
          return;
        }

        setAcceptedCurrentPolicies(false);
        setPassword("");
        setConfirmPassword("");
        setSignupConfirmationPending(true);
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
            : mode === "change-email"
              ? "Change account email"
              : mode === "signup"
              ? "Create your account"
              : mode === "reset"
                ? "Reset your password"
                : mode === "update-password"
                  ? "Choose a new password"
                  : "Welcome back"}
        </h1>

        <p className="mt-2 text-sm leading-6 text-white/60">
          {mode === "change-email"
            ? "Use a Gmail plus address to keep messages in the same inbox without creating another Febily account."
            : mode === "reset"
              ? "We'll send a secure password reset link to your email address."
              : mode === "update-password"
              ? "Choose a new password for your Febily account."
              : "Manage your salon or barbershop's personalized AI receptionist."}
        </p>

        <form onSubmit={handleSubmit} className="mt-7 space-y-4">
          {mode !== "update-password" && !legalAcceptancePending && (
            <label className="block text-sm">
              {mode === "change-email" ? "New email address" : "Email"}
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
                placeholder={mode === "change-email" ? "hmmshut+febily@gmail.com" : "you@example.com"}
                disabled={legalAcceptancePending || loading}
              />
            </label>
          )}

          {mode !== "reset" && mode !== "change-email" && !legalAcceptancePending && (
            <label className="block text-sm">
              {mode === "update-password" ? "New password" : "Password"}
              <input
                type="password"
                autoComplete={
                  mode === "signup" || mode === "update-password"
                    ? "new-password"
                    : "current-password"
                }
                minLength={6}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
                placeholder="At least 6 characters"
                disabled={legalAcceptancePending || loading}
              />
            </label>
          )}

          {(mode === "signup" || mode === "update-password") && (
            <label className="block text-sm">
              Confirm {mode === "update-password" ? "new password" : "password"}
              <input
                type="password"
                autoComplete="new-password"
                minLength={6}
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
                placeholder="Enter the password again"
                disabled={legalAcceptancePending || loading}
              />
            </label>
          )}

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
                  : mode === "signin"
                    ? "Sign in"
                    : mode === "reset"
                      ? "Send reset link"
                      : mode === "change-email"
                        ? "Send email confirmation"
                        : "Update password"}
          </button>
        </form>

        {message && (
          <p role="status" className="mt-5 break-words text-sm text-emerald-300">
            {message}
          </p>
        )}


        {mode === "change-email" && (
          <p className="mt-6 text-sm text-white/60">
            <a href="/dashboard" className="font-medium text-white underline underline-offset-4">
              Cancel and return to Dashboard
            </a>
          </p>
        )}

        {signupConfirmationPending && (
          <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <p className="text-sm leading-6 text-white/65">
              Didn’t receive the confirmation email, or has the link expired?
            </p>
            <button
              type="button"
              onClick={() => void resendSignupConfirmation()}
              disabled={loading || resendingConfirmation || !email.trim()}
              className="mt-3 text-sm font-semibold text-emerald-200 underline underline-offset-4 hover:text-white disabled:opacity-50"
            >
              {resendingConfirmation ? "Sending..." : "Resend confirmation email"}
            </button>
          </div>
        )}

        {!legalAcceptancePending && mode !== "update-password" && mode !== "change-email" && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-white/60">
            {mode === "signin" && (
              <button
                type="button"
                onClick={() => {
                  setMode("reset");
                  setPassword("");
                  setConfirmPassword("");
                  setMessage("");
                }}
                className="font-medium text-white underline underline-offset-4"
              >
                Forgot password?
              </button>
            )}
            <p>
              {mode === "signup"
                ? "Already have an account?"
                : mode === "reset"
                  ? "Remember your password?"
                  : "New to Febily?"}{" "}
              <button
                type="button"
                onClick={() => {
                  setMode(mode === "signin" ? "signup" : "signin");
                  setAcceptedCurrentPolicies(false);
                  setPassword("");
                  setConfirmPassword("");
                  setMessage("");
                }}
                className="font-medium text-white underline underline-offset-4"
              >
                {mode === "signup" ? "Sign in" : mode === "reset" ? "Back to sign in" : "Create an account"}
              </button>
            </p>
          </div>
        )}
      </section>
    </main>
  );
}
