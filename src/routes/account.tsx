import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";

export const Route = createFileRoute("/account")({
  component: AccountPage,
});

function getRequestedCheckoutPlan(): "Starter" | "Growth" | "Premium" | null {
  const requestedPlan = new URLSearchParams(window.location.search).get("plan");
  return requestedPlan === "Starter" || requestedPlan === "Growth" || requestedPlan === "Premium"
    ? requestedPlan
    : null;
}

function getPostAuthDestination(): string {
  const requestedPlan = getRequestedCheckoutPlan();
  return requestedPlan
    ? "/?resumePlan=" + encodeURIComponent(requestedPlan) + "#pricing"
    : "/setup";
}

function AccountPage() {
  useEffect(() => {
    if (!getRequestedCheckoutPlan()) return;
    let active = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (active && !error && data.session) {
        window.location.assign(getPostAuthDestination());
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: (() => {
              const confirmationUrl = new URL("/account", window.location.origin);
              const requestedPlan = getRequestedCheckoutPlan();
              if (requestedPlan) confirmationUrl.searchParams.set("plan", requestedPlan);
              return confirmationUrl.toString();
            })(),
          },
        });

        if (error) throw error;

        if (data.session) {
          window.location.assign(getPostAuthDestination());
          return;
        }

        setMessage("Account created. Check your email for a confirmation link, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) throw error;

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
          {mode === "signup" ? "Create your account" : "Welcome back"}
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
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-white px-4 py-3 font-semibold text-black disabled:opacity-50"
          >
            {loading
              ? "Please wait..."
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

        <p className="mt-6 text-sm text-white/60">
          {mode === "signup"
            ? "Already have an account?"
            : "New to Febily?"}{" "}
          <button
            type="button"
            onClick={() => {
              setMode(mode === "signup" ? "signin" : "signup");
              setMessage("");
            }}
            className="font-medium text-white underline underline-offset-4"
          >
            {mode === "signup" ? "Sign in" : "Create an account"}
          </button>
        </p>
      </section>
    </main>
  );
}
