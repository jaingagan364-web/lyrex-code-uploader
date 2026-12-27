import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const navigation = read("../src/components/OwnerAppNavigation.tsx");
const setup = read("../src/routes/setup.tsx");
const dashboard = read("../src/routes/dashboard.tsx");
const receptionist = read("../src/routes/receptionist.tsx");

test("owner navigation provides Setup, Dashboard, Receptionist and sign out", () => {
  assert.ok(navigation.includes('aria-label="Business navigation"'));
  assert.ok(navigation.includes('{ page: "setup", label: "Setup", href: "/setup" }'));
  assert.ok(navigation.includes('{ page: "dashboard", label: "Dashboard", href: "/dashboard" }'));
  assert.ok(navigation.includes('{ page: "receptionist", label: "Receptionist", href: "/receptionist" }'));
  assert.ok(navigation.includes('supabase.auth.signOut()'));
  assert.ok(navigation.includes('window.location.assign("/")'));
  assert.ok(navigation.includes('aria-current={active ? "page" : undefined}'));
  assert.ok(navigation.includes("navigationDisabled"));
  assert.ok(navigation.includes("tabIndex={navigationDisabled ? -1 : undefined}"));
  assert.ok(navigation.includes("if (navigationDisabled) event.preventDefault()"));
});

test("owner navigation handles sign-out errors and prevents duplicate submissions", () => {
  assert.ok(navigation.includes("if (signingOut || signOutDisabled) return;"));
  assert.ok(navigation.includes("Could not sign out. Check your connection and try again."));
  assert.ok(navigation.includes("} catch {"));
  assert.ok(navigation.includes("disabled={signingOut || signOutDisabled}"));
  assert.ok(navigation.includes('role="alert"'));
});

test("Setup disables sign out during save, calendar and phone operations", () => {
  assert.ok(setup.includes('import { OwnerAppNavigation } from "@/components/OwnerAppNavigation"'));
  assert.ok(setup.includes('activePage="setup"'));
  assert.match(setup, /Already set up\?[\s\S]*?href="\/dashboard"[\s\S]*?Open dashboard/);
  assert.doesNotMatch(setup, /Open your receptionist dashboard/);
  assert.ok(setup.includes("signOutDisabled={saving || vapiPhoneBusy || calendarBusy || profileDirty}"));
  assert.ok(setup.includes("navigationDisabled={saving || vapiPhoneBusy || calendarBusy || profileDirty}"));
});

test("Dashboard disables sign out while a billing portal request is in progress", () => {
  assert.ok(dashboard.includes('import { OwnerAppNavigation } from "@/components/OwnerAppNavigation"'));
  assert.ok(dashboard.includes('activePage="dashboard"'));
  assert.ok(dashboard.includes("signOutDisabled={billingAction !== null}"));
  assert.ok(dashboard.includes("navigationDisabled={billingAction !== null}"));
});

test("Receptionist disables sign out during voice calls and active connection work", () => {
  assert.ok(receptionist.includes('import { OwnerAppNavigation } from "@/components/OwnerAppNavigation"'));
  assert.ok(receptionist.includes('activePage="receptionist"'));
  assert.ok(receptionist.includes("signOutDisabled={isBusy || isInCall}"));
  assert.ok(receptionist.includes("navigationDisabled={isBusy || isInCall}"));
  assert.ok(receptionist.includes("End the voice session before signing out."));
});
