import { useState } from "react";
import { supabase } from "@/lib/supabase";

type OwnerPage = "setup" | "dashboard" | "receptionist";

type OwnerAppNavigationProps = {
  activePage: OwnerPage;
  signOutDisabled?: boolean;
  navigationDisabled?: boolean;
  signOutDisabledReason?: string;
};

const LINKS: Array<{ page: OwnerPage; label: string; href: string }> = [
  { page: "setup", label: "Setup", href: "/setup" },
  { page: "dashboard", label: "Dashboard", href: "/dashboard" },
  { page: "receptionist", label: "Receptionist", href: "/receptionist" },
];

export function OwnerAppNavigation({
  activePage,
  signOutDisabled = false,
  navigationDisabled = false,
  signOutDisabledReason,
}: OwnerAppNavigationProps) {
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");

  async function handleSignOut() {
    if (signingOut || signOutDisabled) return;
    setSigningOut(true);
    setError("");

    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        setError("Could not sign out. Check your connection and try again.");
        setSigningOut(false);
        return;
      }
      window.location.assign("/");
    } catch {
      setError("Could not sign out. Check your connection and try again.");
      setSigningOut(false);
    }
  }

  return (
    <div className="mb-6 border-b border-white/[0.08] pb-4">
      <nav aria-label="Business navigation" className="flex flex-wrap items-center justify-between gap-3">
        <a href="/" aria-disabled={navigationDisabled || undefined} tabIndex={navigationDisabled ? -1 : undefined} onClick={(event) => { if (navigationDisabled) event.preventDefault(); }} className={`text-sm font-semibold tracking-wide text-white/85 transition hover:text-white ${navigationDisabled ? "pointer-events-none opacity-40" : ""}`}>
          FEBILY
        </a>
        <div className="flex flex-wrap items-center gap-1.5">
          {LINKS.map((link) => {
            const active = link.page === activePage;
            return (
              <a
                key={link.page}
                href={link.href}
                aria-current={active ? "page" : undefined}
                aria-disabled={navigationDisabled || undefined}
                tabIndex={navigationDisabled ? -1 : undefined}
                onClick={(event) => { if (navigationDisabled) event.preventDefault(); }}
                className={
                  `${active
                    ? "rounded-lg border border-emerald-300/25 bg-emerald-300/[0.08] px-3 py-2 text-sm font-semibold text-emerald-200"
                    : "rounded-lg px-3 py-2 text-sm text-white/60 transition hover:bg-white/[0.06] hover:text-white"} ${navigationDisabled ? "pointer-events-none opacity-40" : ""}`
                }
              >
                {link.label}
              </a>
            );
          })}
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut || signOutDisabled}
            title={signOutDisabled ? signOutDisabledReason : undefined}
            className="rounded-lg border border-white/10 px-3 py-2 text-sm text-white/65 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </nav>
      {signOutDisabled && signOutDisabledReason && (
        <p className="mt-2 text-right text-xs text-white/40">{signOutDisabledReason}</p>
      )}
      {error && (
        <p role="alert" aria-live="polite" className="mt-2 text-right text-xs text-rose-200">
          {error}
        </p>
      )}
    </div>
  );
}
