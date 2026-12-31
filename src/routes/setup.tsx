import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { getCurrentLegalAcceptance } from "@/lib/legal-acceptance-client";
import { OwnerAppNavigation } from "@/components/OwnerAppNavigation";

export const Route = createFileRoute("/setup")({
  component: SetupPage,
});
function parseOpeningHoursField(value: string) {
  const text = value.trim();
  if (!text) return {};

  if (text.startsWith("{")) {
    const parsed = JSON.parse(text);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      throw new Error("Opening hours must be a JSON object.");
    }
    return parsed;
  }

  const entries = text.split(/\r?\n/).filter(Boolean).map((line) => {
    const i = line.indexOf(":");
    if (i <= 0 || !line.slice(i + 1).trim()) {
      throw new Error(
        "Use one entry per line, e.g. Monday: 9 AM - 5 PM."
      );
    }
    return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
  });

  return Object.fromEntries(entries);
}

function parseListField(value: string) {
  const text = value.trim();
  if (!text) return [];

  if (text.startsWith("[") || text.startsWith("{")) {
    return JSON.parse(text);
  }

  return text.split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-•]\s*/, ""))
    .filter(Boolean);
}

function parseFaqsField(value: string) {
  const text = value.trim();
  if (!text) return [];

  if (text.startsWith("[") || text.startsWith("{")) {
    return JSON.parse(text);
  }

  return text.split(/\r?\n/).filter(Boolean).map((line) => {
    const i = line.indexOf("|");
    if (i <= 0 || !line.slice(i + 1).trim()) {
      throw new Error("Enter each FAQ as question | answer.");
    }
    return {
      question: line.slice(0, i).trim(),
      answer: line.slice(i + 1).trim(),
    };
  });
}
function SetupPage() {
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [businessProfileConflict, setBusinessProfileConflict] = useState(false);
  const [businessProfileLoadFailed, setBusinessProfileLoadFailed] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [businessType, setBusinessType] = useState("salon");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [timezone, setTimezone] = useState("");
  const [instructions, setInstructions] = useState("");
  const [openingHours, setOpeningHours] = useState("");
const [services, setServices] = useState("");
const [staff, setStaff] = useState("");
const [faqs, setFaqs] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [profileDirty, setProfileDirty] = useState(false);
  const [legalAcceptanceRequired, setLegalAcceptanceRequired] = useState(false);
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"success" | "error">("success");
  const [calendarStatus, setCalendarStatus] = useState<"loading" | "not_connected" | "pending_selection" | "connected" | "reconnect_required" | "error" | "unavailable">("loading");
  const [calendarEmail, setCalendarEmail] = useState("");
  const [calendarDisconnectPending, setCalendarDisconnectPending] = useState(false);
  const [calendars, setCalendars] = useState<Array<{ id: string; name: string; primary: boolean; timeZone: string | null; selected: boolean; available?: boolean }>>([]);
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [calendarMessage, setCalendarMessage] = useState("");
  const [calendarConsentAcknowledged, setCalendarConsentAcknowledged] = useState(false);
  const [vapiPhoneNumberId, setVapiPhoneNumberId] = useState("");
  const [connectedVapiPhone, setConnectedVapiPhone] = useState<{ vapi_phone_number_id: string; phone_number: string; provider: string } | null>(null);
  const [phoneNumberActivationAvailable, setPhoneNumberActivationAvailable] = useState(false);
  const [vapiPhoneBusy, setVapiPhoneBusy] = useState(false);
  const [vapiPhoneMessage, setVapiPhoneMessage] = useState("");
  const [twilioPhoneNumber, setTwilioPhoneNumber] = useState("");
  const [twilioAccountSid, setTwilioAccountSid] = useState("");
  const [twilioApiKey, setTwilioApiKey] = useState("");
  const [twilioApiSecret, setTwilioApiSecret] = useState("");
  const [confirmTwilioVoiceRouting, setConfirmTwilioVoiceRouting] = useState(false);

  async function loadCalendarConnection() {
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        setCalendarStatus("not_connected");
        return;
      }
      const headers = { authorization: `Bearer ${sessionData.session.access_token}` };
      const statusResponse = await fetch("/api/calendar/google/status", { headers });
      const status = await statusResponse.json().catch(() => ({})) as {
        connected?: boolean;
        pendingSelection?: boolean;
        accountEmail?: string | null;
        connectionStatus?: string;
        integrationAvailable?: boolean;
        error?: string;
      };
      if (!statusResponse.ok) throw new Error(status.error || "Could not check Google Calendar status.");
      setCalendarEmail(status.connectionStatus === "revoked" ? "" : (status.accountEmail ?? ""));
      setCalendarDisconnectPending(status.connectionStatus === "revoked");
      if (status.integrationAvailable === false) {
        setCalendarStatus("unavailable");
        setCalendars([]);
        setCalendarMessage("Google Calendar is not enabled on this Netlify deployment. Your saved connection has not been changed.");
        return;
      }
      if (!status.connected && !status.pendingSelection) {
        setCalendarStatus(
          status.connectionStatus === "reconnect_required" || status.connectionStatus === "revoked"
            ? "reconnect_required"
            : "not_connected",
        );
        setCalendars([]);
        return;
      }
      setCalendarStatus(status.pendingSelection ? "pending_selection" : "connected");
      const calendarsResponse = await fetch("/api/calendar/google/calendars", { headers });
      const calendarResult = await calendarsResponse.json().catch(() => ({})) as {
        calendars?: Array<{ id: string; name: string; primary: boolean; timeZone: string | null; selected: boolean; available?: boolean }>;
        error?: string;
        reconnectRequired?: boolean;
        integrationUnavailable?: boolean;
      };
      if (!calendarsResponse.ok) {
        if (calendarResult.integrationUnavailable) {
          setCalendarStatus("unavailable");
          setCalendars([]);
          setCalendarMessage(calendarResult.error || "Google Calendar is unavailable on this deployment. Your saved connection has not been changed.");
          return;
        }
        if (calendarResult.reconnectRequired) {
          setCalendarStatus("reconnect_required");
          setCalendarMessage("Reconnect Google Calendar to restore access.");
          return;
        }
        throw new Error(calendarResult.error || "Could not load calendars.");
      }
      setCalendars(calendarResult.calendars ?? []);
      setCalendarMessage(status.pendingSelection
        ? "Choose a writable calendar for this business to finish connecting Google Calendar."
        : "");
    } catch (error) {
      setCalendarMessage(error instanceof Error ? error.message : "Could not load Google Calendar.");
      // A failed status/list request is not proof that no connection exists.
      // Keep it distinct so owners are offered Reconnect rather than Connect.
      setCalendarStatus("error");
    }
  }

  async function loadVapiPhoneNumber() {
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) return;
      const response = await fetch("/api/vapi/phone-number", {
        headers: { authorization: "Bearer " + sessionData.session.access_token },
      });
      const result = await response.json().catch(() => ({})) as {
        phoneNumber?: { vapi_phone_number_id: string; phone_number: string; provider: string } | null;
        phoneNumberActivationAvailable?: boolean;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || "Could not check phone connection.");
      setConnectedVapiPhone(result.phoneNumber ?? null);
      setPhoneNumberActivationAvailable(result.phoneNumberActivationAvailable === true);
    } catch (error) {
      setVapiPhoneMessage(error instanceof Error ? error.message : "Could not check Vapi phone connection.");
    }
  }

  async function connectGoogleCalendar() {
    if (!calendarConsentAcknowledged) {
      setCalendarMessage("Review and confirm the Google Calendar data-use notice before continuing.");
      return;
    }
    if (!businessId) {
      setCalendarMessage("Save your business details first, then connect its calendar.");
      return;
    }
    setCalendarBusy(true);
    setCalendarMessage("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        window.location.href = "/account";
        return;
      }
      const response = await fetch("/api/calendar/google/connect", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: "{}",
      });
      const result = await response.json().catch(() => ({})) as { authorizationUrl?: string; error?: string };
      if (!response.ok || !result.authorizationUrl) {
        throw new Error(result.error || "Could not start Google Calendar connection.");
      }
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      setCalendarMessage(error instanceof Error ? error.message : "Could not connect Google Calendar.");
      setCalendarBusy(false);
    }
  }

  async function selectGoogleCalendar(calendarId: string) {
    setCalendarBusy(true);
    setCalendarMessage("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        window.location.href = "/account";
        return;
      }
      const response = await fetch("/api/calendar/google/select", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: JSON.stringify({ calendarId }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not select this calendar.");
      setCalendars((current) => current.map((item) => ({ ...item, selected: item.id === calendarId })));
      setCalendarStatus("connected");
      setCalendarMessage("Google Calendar connected and selected for this business.");
    } catch (error) {
      setCalendarMessage(error instanceof Error ? error.message : "Could not select this calendar.");
    } finally {
      setCalendarBusy(false);
    }
  }

  async function disconnectGoogleCalendar() {
    if (!window.confirm("Disconnect Google Calendar from Febily? Febily will revoke its saved Google access and remove the connection. Existing calendar events will not be deleted.")) {
      return;
    }

    setCalendarBusy(true);
    setCalendarMessage("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        window.location.href = "/account";
        return;
      }
      const response = await fetch("/api/calendar/google/disconnect", {
        method: "DELETE",
        headers: { authorization: `Bearer ${sessionData.session.access_token}` },
      });
      const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string; message?: string; cleanupPending?: boolean };
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Could not finish disconnecting Google Calendar.");
      }

      setCalendarEmail("");
      setCalendarDisconnectPending(false);
      setCalendarStatus("not_connected");
      setCalendars([]);
      setCalendarMessage(result.message || "Google Calendar disconnected. Existing Google Calendar events were not deleted.");
    } catch (error) {
      setCalendarMessage(error instanceof Error ? error.message : "Could not disconnect Google Calendar.");
      await loadCalendarConnection();
    } finally {
      setCalendarBusy(false);
    }
  }

  async function disconnectVapiPhoneNumber() {
    if (!connectedVapiPhone) return;
    if (!window.confirm("Disconnect this phone number from Febily? New inbound calls will no longer be routed to this Febily receptionist. The number stays in your Vapi account, and any Vapi/telephony charges are managed separately.")) {
      return;
    }

    setVapiPhoneBusy(true);
    setVapiPhoneMessage("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        window.location.href = "/account";
        return;
      }
      const response = await fetch("/api/vapi/phone-number", {
        method: "DELETE",
        headers: { authorization: "Bearer " + sessionData.session.access_token },
      });
      const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string; message?: string };
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Could not disconnect this phone number.");
      }

      setConnectedVapiPhone(null);
      setVapiPhoneMessage(result.message || "Phone number disconnected from Febily.");
    } catch (error) {
      setVapiPhoneMessage(error instanceof Error ? error.message : "Could not disconnect this phone number.");
      await loadVapiPhoneNumber();
    } finally {
      setVapiPhoneBusy(false);
    }
  }

  async function connectVapiPhoneNumber(phoneNumberIdOverride?: string) {
    if (connectedVapiPhone && !phoneNumberIdOverride) {
      setVapiPhoneMessage("This business already has an active Febily phone number.");
      return;
    }
    const id = (phoneNumberIdOverride ?? vapiPhoneNumberId).trim();
    if (!id) {
      setVapiPhoneMessage("Paste the Vapi Phone Number ID, not the public phone number.");
      return;
    }

    setVapiPhoneBusy(true);
    setVapiPhoneMessage("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        window.location.href = "/account";
        return;
      }

      const response = await fetch("/api/vapi/phone-number", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + sessionData.session.access_token,
        },
        body: JSON.stringify({ phoneNumberId: id }),
      });
      const result = await response.json().catch(() => ({})) as {
        success?: boolean;
        phoneNumber?: string;
        provider?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok || !result.success || !result.phoneNumber) {
        throw new Error(result.error || "Could not connect this Vapi phone number.");
      }

      setConnectedVapiPhone({
        vapi_phone_number_id: id,
        phone_number: result.phoneNumber,
        provider: result.provider ?? "Unknown",
      });
      setVapiPhoneNumberId("");
      setVapiPhoneMessage(result.message || "Vapi phone number connected.");
    } catch (error) {
      setVapiPhoneMessage(error instanceof Error ? error.message : "Could not connect this Vapi phone number.");
      // A failed repair may have safely disabled a mapping after an upstream
      // verification failure. Refresh the authoritative active mapping state.
      await loadVapiPhoneNumber();
    } finally {
      setVapiPhoneBusy(false);
    }
  }

  async function importTwilioPhoneNumber() {
    if (connectedVapiPhone) {
      setVapiPhoneMessage("Disconnect the current Febily phone mapping before importing another number.");
      return;
    }
    if (!twilioPhoneNumber.trim() || !twilioAccountSid.trim() || !twilioApiKey.trim() || !twilioApiSecret) {
      setVapiPhoneMessage("Enter your existing Twilio number, Account SID, API Key SID and API Key Secret.");
      return;
    }
    if (!confirmTwilioVoiceRouting) {
      setVapiPhoneMessage("Confirm that Vapi may configure incoming voice routing before importing this number.");
      return;
    }

    setVapiPhoneBusy(true);
    setVapiPhoneMessage("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) {
        window.location.href = "/account";
        return;
      }

      const response = await fetch("/api/vapi/import-twilio-number", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + sessionData.session.access_token,
        },
        body: JSON.stringify({
          phoneNumber: twilioPhoneNumber,
          twilioAccountSid: twilioAccountSid,
          twilioApiKey: twilioApiKey,
          twilioApiSecret: twilioApiSecret,
          confirmVoiceRoutingChange: confirmTwilioVoiceRouting,
        }),
      });
      const result = await response.json().catch(() => ({})) as {
        success?: boolean;
        phoneNumberId?: string;
        phoneNumber?: string;
        status?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok || !result.success || !result.phoneNumberId) {
        throw new Error(result.error || "Could not import this Twilio number.");
      }

      setVapiPhoneNumberId(result.phoneNumberId);
      setVapiPhoneMessage(
        result.message ||
        (result.status === "active"
          ? "Twilio number imported. Connect it to this Febily business using the Vapi Phone Number ID below."
          : "Twilio import is still activating. Connect the number after Vapi marks it active."),
      );
    } catch (error) {
      setVapiPhoneMessage(error instanceof Error ? error.message : "Could not import this Twilio number.");
    } finally {
      // Do not keep Twilio credentials in component state after an import
      // attempt. They are sent only to the authenticated server endpoint.
      setTwilioApiKey("");
      setTwilioApiSecret("");
      setTwilioAccountSid("");
      setTwilioPhoneNumber("");
      setConfirmTwilioVoiceRouting(false);
      setVapiPhoneBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;

    const calendarParams = new URLSearchParams(window.location.search);
    const calendarParam = calendarParams.get("calendar");
    const calendarReason = calendarParams.get("calendar_reason");
    const returnedCalendarMessage = calendarParam === "choose"
      ? "Google authorization succeeded. Choose the separate calendar this business should use."
      : calendarParam === "connected"
        ? "Google Calendar connected. Choose which calendar this business should use."
      : calendarParam === "error" && calendarReason === "booking_operation_in_progress"
        ? "A customer appointment is currently being created. Let that booking finish, then connect Google Calendar again."
      : calendarParam === "error" && calendarReason === "calendar_already_assigned"
        ? "This Google Calendar is already assigned to another Febily business. Choose a different calendar for this business."
        : calendarParam === "error" && calendarReason === "existing_google_account_must_be_disconnected"
          ? "A different Google account is already connected. Disconnect the existing Google Calendar connection first, then connect the other account."
          : calendarParam === "error" && calendarReason === "google_disconnect_cleanup_pending"
            ? "Google disconnect cleanup is still pending. Retry Google disconnect before reconnecting."
            : calendarParam === "error" && calendarReason === "google_connection_attempt_superseded"
              ? "This Google Calendar connection attempt was superseded by a disconnect. Start the connection again."
              : calendarParam === "error" && calendarReason === "google_account_grant_revocation_pending"
            ? "This Google account is being disconnected by another Febily action. Retry after the disconnect finishes."
            : calendarParam === "error" && calendarReason === "google_account_grant_attempt_superseded"
              ? "This Google connection attempt began before a completed account-wide disconnect. Start a new connection."
              : calendarParam === "error"
          ? "Google Calendar could not be connected. Check the OAuth configuration and try again."
          : calendarParam === "cancelled"
            ? "Google Calendar connection was cancelled."
            : "";
    async function loadBusiness() {
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !sessionData.session?.access_token) {
          window.location.href = "/account";
          return;
        }
        const { data: auth, error: authError } = await supabase.auth.getUser(sessionData.session.access_token);
        if (authError || !auth.user) {
          window.location.href = "/account";
          return;
        }
        const accepted = await getCurrentLegalAcceptance(sessionData.session.access_token);
        setLegalAcceptanceRequired(!accepted);

        const { data, error } = await supabase
          .from("businesses")
        .select(
         "id,business_name,business_type,phone,email,address,timezone,receptionist_instructions,opening_hours,services,staff,faqs"
          )
          .eq("owner_id", auth.user.id)
          .limit(2);

        if (error) throw error;
        if (cancelled) return;

        if ((data?.length ?? 0) > 1) {
          setBusinessProfileConflict(true);
          return;
        }

        const business = data?.[0];
        if (business) {
          setBusinessId(business.id);
          setBusinessName(business.business_name ?? "");
          setBusinessType(business.business_type ?? "salon");
          setPhone(business.phone ?? "");
          setEmail(business.email ?? "");
          setAddress(business.address ?? "");
          setTimezone(business.timezone ?? "");
          setInstructions(business.receptionist_instructions ?? "");
          setOpeningHours(
  business.opening_hours && typeof business.opening_hours === "object"
    ? Object.entries(business.opening_hours as Record<string, unknown>)
        .map(([day, hours]) => `${day}: ${String(hours)}`)
        .join("\n")
    : String(business.opening_hours ?? "")
);

setServices(
  business.services == null
    ? ""
    : Array.isArray(business.services) && business.services.every((item: unknown) => typeof item === "string")
      ? business.services.join("\n")
      : JSON.stringify(business.services, null, 2)
);

setStaff(
  business.staff == null
    ? ""
    : Array.isArray(business.staff) && business.staff.every((item: unknown) => typeof item === "string")
      ? business.staff.join("\n")
      : JSON.stringify(business.staff, null, 2)
);

setFaqs(
  business.faqs == null
    ? ""
    : JSON.stringify(business.faqs, null, 2)
);

          // Only check business-scoped integrations after the owner profile exists.
          // A brand-new account should not see a false Calendar connection error.
          void loadCalendarConnection().then(() => {
            // Preserve an actionable OAuth return message after status refresh.
            if (returnedCalendarMessage) setCalendarMessage(returnedCalendarMessage);
          });
          void loadVapiPhoneNumber();
        } else {
          setCalendarStatus("not_connected");
          setCalendarEmail("");
          setCalendars([]);
          setCalendarMessage(
            returnedCalendarMessage || "Save your business details first, then connect its Google Calendar.",
          );
          setConnectedVapiPhone(null);
          setPhoneNumberActivationAvailable(false);
          setVapiPhoneMessage("");
        }
      } catch (error) {
       if (!cancelled) {
  const detail =
    typeof error === "object" &&
    error !== null &&
    "message" in error
      ? String(error.message)
      : error instanceof Error
        ? error.message
        : String(error);

  setBusinessProfileLoadFailed(true);
  setMessageTone("error");
  setMessage(`Could not load your business details: ${detail}`);
}
        
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadBusiness();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!profileDirty) return;

    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [profileDirty]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileDirty || saving) return;
    if (legalAcceptanceRequired) {
      window.location.assign("/account?returnTo=%2Fsetup");
      return;
    }
    setSaving(true);
    setMessage("");
    setMessageTone("success");

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError || !sessionData.session?.access_token) {
        window.location.href = "/account";
        return;
      }

      const payload = {
        business_name: businessName.trim(),
        business_type: businessType,
        phone: phone.trim() || null,
        email: email.trim() || null,
        address: address.trim() || null,
        timezone: timezone.trim(),
        receptionist_instructions: instructions.trim() || null,
        opening_hours: parseOpeningHoursField(openingHours),
services: parseListField(services),
staff: parseListField(staff),
faqs: parseFaqsField(faqs),
        updated_at: new Date().toISOString(),
      };

      const response = await fetch("/api/business/setup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: JSON.stringify(payload),
      });

      const result = (await response.json().catch(() => ({}))) as {
        businessId?: string;
        message?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(result.error || "Could not save your business details.");
      }

      if (result.businessId) {
        setBusinessId(result.businessId);
        // The profile now exists; load its integrations without forcing a page refresh.
        void loadCalendarConnection();
        void loadVapiPhoneNumber();
      }
      setProfileDirty(false);
      setMessageTone("success");
      setMessage(result.message || "Business details saved.");
    } catch (error) {
      setMessageTone("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not save your business details."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#030306] px-5 py-12 text-white">
      <section className="mx-auto max-w-xl rounded-2xl border border-white/10 bg-white/[0.03] p-7">
        <OwnerAppNavigation
          activePage="setup"
          signOutDisabled={saving || vapiPhoneBusy || calendarBusy || profileDirty}
          navigationDisabled={saving || vapiPhoneBusy || calendarBusy || profileDirty}
          signOutDisabledReason={
            profileDirty
              ? "Save your business details before leaving Setup."
              : saving || vapiPhoneBusy || calendarBusy
                ? "Finish the current save or connection action before signing out."
                : undefined
          }
        />

        <h1 className="mt-7 text-3xl font-semibold">
          {businessType === "barbershop"
            ? "Set up your barbershop"
            : businessType === "other"
              ? "Set up your business"
              : "Set up your salon"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-white/60">
          Add your business details and receptionist instructions so Febily can represent your business accurately.
        </p>

        {legalAcceptanceRequired && (
          <section className="mt-5 rounded-xl border border-amber-300/25 bg-amber-300/[0.06] p-4 text-sm leading-6 text-amber-100/90">
            <p className="font-semibold">Please review Febily's updated policies</p>
            <p className="mt-1">
              Accept the current Terms of Service and acknowledge the Privacy Policy before
              saving business changes, connecting services, or using the receptionist. You can
              still disconnect an existing Google Calendar or phone connection.
            </p>
            <a href="/account?returnTo=%2Fsetup" className="mt-3 inline-flex font-semibold text-white underline underline-offset-4">
              Review and accept policies
            </a>
          </section>
        )}

        {loading ? (
          <p className="mt-6 text-sm text-white/70">
            Loading your business details...
          </p>
        ) : businessProfileConflict ? (
          <section role="alert" className="mt-7 rounded-xl border border-amber-300/25 bg-amber-300/[0.06] p-5 text-sm leading-6 text-amber-100/90">
            <h2 className="font-semibold">Business profile needs support</h2>
            <p className="mt-2">
              More than one business profile is linked to this account. Febily will not choose one automatically or risk changing the wrong business.
            </p>
            <a
              href="mailto:febilysupport@gmail.com?subject=Febily%20business%20profile%20review"
              className="mt-4 inline-flex font-semibold text-white underline underline-offset-4"
            >
              Contact Febily Support
            </a>
          </section>
        ) : businessProfileLoadFailed ? (
          <section role="alert" className="mt-7 rounded-xl border border-rose-300/25 bg-rose-300/[0.06] p-5 text-sm leading-6 text-rose-100/90">
            <h2 className="font-semibold">Business details could not be loaded</h2>
            <p className="mt-2">
              Your existing profile has not been changed. Retry loading it before making edits or saving anything.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex rounded-lg border border-white/20 px-4 py-2 font-semibold text-white transition hover:bg-white/[0.06]"
            >
              Retry loading profile
            </button>
          </section>
        ) : (
          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            <div className="border-b border-white/10 pb-2">
              <h2 className="text-base font-semibold">Business profile</h2>
              <p className="mt-1 text-xs leading-5 text-white/50">
                Add the contact details customers use to identify and reach your business.
              </p>
            </div>
            <label className="block text-sm">
              Business name *
              <input
                required
                value={businessName}
                onChange={(e) => { setBusinessName(e.target.value); setProfileDirty(true); }}
                disabled={saving}
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
                placeholder="Your salon or barbershop"
              />
            </label>

            <label className="block text-sm">
              Business type *
              <select
                value={businessType}
                onChange={(e) => { setBusinessType(e.target.value); setProfileDirty(true); }}
                disabled={saving}
                className="mt-2 w-full rounded-xl border border-white/15 bg-[#101014] px-4 py-3 outline-none focus:border-emerald-400"
              >
                <option value="salon">Salon</option>
                <option value="barbershop">Barbershop</option>
                <option value="other">Other</option>
              </select>
            </label>

            <label className="block text-sm">
              Business phone
              <input
                type="tel"
                value={phone}
                onChange={(e) => { setPhone(e.target.value); setProfileDirty(true); }}
                disabled={saving}
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
                placeholder="+1..."
              />
            </label>

            <label className="block text-sm">
              Business email
              <input
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setProfileDirty(true); }}
                disabled={saving}
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
                placeholder="Your business email"
              />
            </label>

            <label className="block text-sm">
              Business address
              <input
                value={address}
                onChange={(e) => { setAddress(e.target.value); setProfileDirty(true); }}
                disabled={saving}
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
                placeholder="Street, city, state"
              />
            </label>

            <label className="block text-sm">
              Business time zone *
              <input
                required
                list="febily-business-timezones"
                aria-describedby="business-timezone-help"
                value={timezone}
                onChange={(e) => { setTimezone(e.target.value); setProfileDirty(true); }}
                disabled={saving}
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
                placeholder="Choose a time zone, e.g. America/New_York"
              />
              <datalist id="febily-business-timezones">
                <option value="America/New_York" label="Eastern Time" />
                <option value="America/Chicago" label="Central Time" />
                <option value="America/Denver" label="Mountain Time" />
                <option value="America/Phoenix" label="Arizona" />
                <option value="America/Los_Angeles" label="Pacific Time" />
                <option value="America/Anchorage" label="Alaska Time" />
                <option value="Pacific/Honolulu" label="Hawaii Time" />
              </datalist>
              <p id="business-timezone-help" className="mt-2 text-xs leading-5 text-white/50">
                Choose the time zone where your business operates. You can also enter another valid IANA time zone; abbreviations such as EST or PST are not accepted.
              </p>
            </label>

            <div className="border-b border-white/10 pb-2 pt-3">
              <h2 className="text-base font-semibold">Receptionist knowledge</h2>
              <p className="mt-1 text-xs leading-5 text-white/50">
                Tell Febily how your business works, including opening hours, services, staff and common questions.
              </p>
            </div>
            <label className="block text-sm">
              Receptionist instructions
              <textarea
                value={instructions}
                onChange={(e) => { setInstructions(e.target.value); setProfileDirty(true); }}
                disabled={saving}
                rows={4}
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
                placeholder="Services, booking rules, and how the receptionist should greet callers"
              />
            </label>

            <label className="block text-sm">
  Opening hours
  <textarea
    value={openingHours}
    onChange={(e) => { setOpeningHours(e.target.value); setProfileDirty(true); }}
                disabled={saving}
    rows={4}
    className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
    placeholder={"Monday: 9 AM - 5 PM\nTuesday: 9 AM - 5 PM\nWednesday: Closed"}
  />
</label>

<label className="block text-sm">
  Services and prices
  <textarea
    value={services}
    onChange={(e) => { setServices(e.target.value); setProfileDirty(true); }}
                disabled={saving}
    rows={4}
    className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
    placeholder={"Haircut - $25 - 30 minutes\nBeard trim - $15 - 15 minutes"}
  />
  <p className="mt-2 text-xs text-white/50">
    For appointment booking, include the real duration for every service, e.g. Haircut - $25 - 30 minutes. Febily will not guess missing durations.
  </p>
</label>

<label className="block text-sm">
  Staff members
  <textarea
    value={staff}
    onChange={(e) => { setStaff(e.target.value); setProfileDirty(true); }}
                disabled={saving}
    rows={3}
    className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
    placeholder={"John - Barber\nSarah - Stylist"}
  />
</label>

<label className="block text-sm">
  Frequently asked questions
  <textarea
    value={faqs}
    onChange={(e) => { setFaqs(e.target.value); setProfileDirty(true); }}
                disabled={saving}
    rows={4}
    className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400"
    placeholder={"Do you accept walk-ins? | Yes, subject to availability."}
  />
</label>

            <div className="border-b border-white/10 pb-2 pt-3">
              <h2 className="text-base font-semibold">Connections</h2>
              <p className="mt-1 text-xs leading-5 text-white/50">
                Connect the calendar and phone routing used by your receptionist. These integrations are checked separately from your saved business profile.
              </p>
            </div>
            <section className="rounded-2xl border border-white/10 bg-black/20 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">Google Calendar</h2>
                  <p className="mt-1 text-sm text-white/60">
                    Connect the calendar owned by this business. Febily keeps each business connection separate.
                  </p>
                </div>
                <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-white/70">
                  {calendarStatus === "loading"
                    ? "Checking"
                    : calendarStatus === "connected"
                      ? "Connected"
                      : calendarStatus === "pending_selection"
                        ? "Choose calendar"
                        : calendarStatus === "reconnect_required"
                        ? "Reconnect required"
                        : calendarStatus === "error"
                          ? "Connection error"
                          : calendarStatus === "unavailable"
                            ? "Unavailable on this deployment"
                            : "Not connected"}
                </span>
              </div>
              {calendarEmail && (
                <p className="mt-3 text-sm text-emerald-300">{calendarEmail}</p>
              )}
              {(calendarStatus === "connected" || calendarStatus === "pending_selection") && calendars.length > 0 && (
                <label className="mt-4 block text-sm">
                  Calendar used for this business
                  <select
                    value={calendars.find((item) => item.selected)?.id ?? ""}
                    onChange={(event) => void selectGoogleCalendar(event.target.value)}
                    disabled={legalAcceptanceRequired || calendarBusy}
                    className="mt-2 w-full rounded-xl border border-white/15 bg-[#101014] px-4 py-3 outline-none focus:border-emerald-400 disabled:opacity-50"
                  >
                    {calendarStatus === "pending_selection" && (
                      <option value="" disabled>Choose a calendar for this business</option>
                    )}
                    {calendars.map((calendar) => (
                      <option key={calendar.id} value={calendar.id} disabled={calendar.available === false}>
                        {calendar.name}{calendar.primary ? " (Primary)" : ""}
                        {calendar.available === false ? " — Already assigned to another Febily business" : ""}
                        {calendar.timeZone ? ` — ${calendar.timeZone}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-6 text-white/70">
                <p className="font-semibold text-white">Google Calendar access</p>
                <p className="mt-1">
                  Febily uses your calendar to check availability and create confirmed appointments
                  for this business.
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>
                    <strong className="text-white/85">Data accessed:</strong> your Google account
                    email and calendar-list metadata. For availability, Febily requests only busy time
                    ranges from the salon calendar you select and from a separate secondary calendar
                    created by Febily. Febily does not read event content from your selected salon
                    calendar. Febily creates appointments and reads exact booking details only in its
                    own “Febily Appointments” calendar, including private markers needed to reconcile
                    an uncertain retry without creating duplicates.
                  </li>
                  <li>
                    <strong className="text-white/85">Permission scope:</strong> Google's{" "}
                    <code>calendar.events.freebusy</code> permission checks availability without
                    exposing event details. <code>calendar.app.created</code> lets Febily create a
                    secondary calendar and manage events on calendars it created. The
                    <code>calendar.calendarlist.readonly</code> permission displays your subscribed
                    calendar choices. Febily does not write appointments into your existing salon
                    calendar.
                  </li>
                  <li>
                    <strong className="text-white/85">Sharing and storage:</strong> Febily sends the
                    requested service/date and availability to Vapi and its configured voice service—not
                    Google credentials or your salon-calendar event content. We store your account email,
                    selected availability calendar, Febily appointments calendar ID, and encrypted refresh
                    token. A confirmed appointment contains customer details only when the caller agrees
                    to save them.
                  </li>
                </ul>
                <p className="mt-2">
                  Google Calendar data is not used for advertising, sale, credit or lending decisions,
                  or generalized AI training. See the <a href="/privacy" className="text-emerald-300 underline">Privacy Policy</a>{" "}
                  for sharing, retention and deletion details.
                </p>
                <label className="mt-3 flex items-start gap-3 rounded-lg border border-white/10 p-3 text-sm text-white/80">
                  <input
                    type="checkbox"
                    checked={calendarConsentAcknowledged}
                    onChange={(event) => setCalendarConsentAcknowledged(event.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0 accent-emerald-400"
                  />
                  <span>
                    I authorize Febily to use this Google Calendar data for availability checks and
                    confirmed bookings, and to share the requested service/date and availability with
                    its configured voice service.
                  </span>
                </label>
              </div>
              {calendarStatus !== "unavailable" && (
              <div className="mt-4 flex flex-wrap gap-3">
                {calendarStatus !== "pending_selection" && (
                <button
                  type="button"
                  onClick={connectGoogleCalendar}
                  disabled={!businessId || legalAcceptanceRequired || calendarBusy || calendarStatus === "loading" || !calendarConsentAcknowledged || profileDirty || calendarDisconnectPending}
                  className="rounded-xl border border-emerald-300/40 px-4 py-2.5 text-sm font-semibold text-emerald-200 hover:bg-emerald-300/10 disabled:opacity-50"
                >
                  {calendarBusy
                    ? "Please wait..."
                    : calendarStatus === "not_connected"
                      ? "Connect Google Calendar"
                      : "Reconnect Google Calendar"}
                </button>
                )}
                {(calendarEmail || calendarDisconnectPending) && calendarStatus !== "pending_selection" && (
                  <button
                    type="button"
                    onClick={() => void disconnectGoogleCalendar()}
                    disabled={calendarBusy}
                    className="rounded-xl border border-red-300/30 px-4 py-2.5 text-sm font-semibold text-red-200 hover:bg-red-300/10 disabled:opacity-50"
                  >
                    {calendarBusy ? "Please wait..." : calendarDisconnectPending && !calendarEmail ? "Retry Google disconnect" : "Disconnect Google Calendar"}
                  </button>
                )}
              </div>
              )}
              {calendarStatus !== "unavailable" && calendarDisconnectPending && (
                <p className="mt-3 text-xs leading-5 text-amber-200/80">
                  Google access is disabled in Febily, but disconnect cleanup is not complete. Retry Google disconnect before reconnecting.
                </p>
              )}
              {profileDirty && (
                <p className="mt-3 text-xs leading-5 text-amber-200/80">
                  Save your business details before connecting or reconnecting Google Calendar.
                </p>
              )}
              {calendarMessage && (
                <p
                  role={calendarStatus === "error" ? "alert" : "status"}
                  className={`mt-3 text-sm leading-6 ${!businessId || calendarStatus === "unavailable" ? "text-amber-200" : calendarStatus === "error" ? "text-rose-300" : "text-emerald-300"}`}
                >
                  {calendarMessage}
                </p>
              )}
              <p className="mt-3 text-xs leading-5 text-white/45">
                Calendar connection allows Febily to read availability and create events only in the calendar you select. Appointment booking remains disabled until calendar access and booking safeguards are tested.
              </p>
            </section>

            <section className="rounded-2xl border border-white/10 bg-black/20 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">Vapi phone number</h2>
                  <p className="mt-1 text-sm text-white/60">
                    Connect one existing Vapi-managed number or a Twilio number imported into this Vapi organization. Febily reserves the customer's included minutes before it starts the AI receptionist.
                  </p>
                </div>
                <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-white/70">
                  {!businessId
                    ? "Setup required"
                    : connectedVapiPhone
                      ? phoneNumberActivationAvailable
                        ? "Connected"
                        : "Saved · unavailable here"
                      : phoneNumberActivationAvailable
                        ? "Not connected"
                        : "Activation unavailable here"}
                </span>
              </div>

              {profileDirty && (
                <p className="mt-3 rounded-lg border border-amber-300/15 bg-amber-300/5 px-3 py-2 text-xs leading-5 text-amber-200/80">
                  Save your business details before importing, connecting or repairing phone routing. Disconnect remains available.
                </p>
              )}

              {!businessId ? (
                <p role="status" className="mt-3 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-3 text-xs leading-5 text-amber-100/85">
                  Save your business details first. Phone-number connection options are checked after the business profile has been created.
                </p>
              ) : !phoneNumberActivationAvailable ? (
                <p role="status" className="mt-3 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-3 text-xs leading-5 text-amber-100/85">
                  {connectedVapiPhone
                    ? "This phone-number mapping is saved, but phone activation is unavailable on this deployment. Your existing Vapi number and saved mapping have not been changed. You can still disconnect the Febily mapping."
                    : "Phone-number activation is unavailable on this deployment. Importing or connecting a number is disabled here."}
                </p>
              ) : null}

              {connectedVapiPhone ? (
                <div className={phoneNumberActivationAvailable
                  ? "mt-4 rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-3"
                  : "mt-4 rounded-xl border border-white/10 bg-black/20 p-3"}>
                  <p className="text-sm font-medium text-emerald-200">{connectedVapiPhone.phone_number}</p>
                  <p className="mt-1 text-xs text-white/50">Provider: {connectedVapiPhone.provider}</p>
                  <button
                    type="button"
                    onClick={() => void connectVapiPhoneNumber(connectedVapiPhone.vapi_phone_number_id)}
                    disabled={!phoneNumberActivationAvailable || legalAcceptanceRequired || vapiPhoneBusy || profileDirty}
                    className="mt-4 rounded-xl border border-emerald-300/40 px-4 py-2.5 text-sm font-semibold text-emerald-200 hover:bg-emerald-300/10 disabled:opacity-50"
                  >
                    {vapiPhoneBusy ? "Verifying routing..." : "Repair inbound routing"}
                  </button>
                  <p className="mt-2 text-xs leading-5 text-white/45">
                    Re-check this number and restore Febily-managed dynamic assistant selection. This does not place a call.
                  </p>
                  <button
                    type="button"
                    onClick={() => void disconnectVapiPhoneNumber()}
                    disabled={vapiPhoneBusy}
                    className="mt-3 rounded-xl border border-red-300/30 px-4 py-2.5 text-sm font-semibold text-red-200 hover:bg-red-300/10 disabled:opacity-50"
                  >
                    {vapiPhoneBusy ? "Disconnecting..." : "Disconnect from Febily"}
                  </button>
                </div>
              ) : (
                <>
                  <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-3">
                    <h3 className="text-sm font-semibold text-white">Import an existing Twilio number</h3>
                    <p className="mt-1 text-xs leading-5 text-white/55">
                      Use a number you already own in Twilio. This does not buy or rent a number. Febily sends the API key to Vapi for import and does not save it.
                    </p>
                    <label className="mt-3 block text-sm">
                      Existing Twilio phone number
                      <input
                        type="tel"
                        value={twilioPhoneNumber}
                        onChange={(event) => setTwilioPhoneNumber(event.target.value)}
                        disabled={!phoneNumberActivationAvailable || vapiPhoneBusy}
                        autoComplete="off"
                        className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400 disabled:opacity-50"
                        placeholder="+1 541 320 0014"
                      />
                    </label>
                    <label className="mt-3 block text-sm">
                      Twilio Account SID
                      <input
                        value={twilioAccountSid}
                        onChange={(event) => setTwilioAccountSid(event.target.value)}
                        disabled={!phoneNumberActivationAvailable || vapiPhoneBusy}
                        autoComplete="off"
                        spellCheck={false}
                        className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 font-mono text-sm outline-none focus:border-emerald-400 disabled:opacity-50"
                        placeholder="AC..."
                      />
                    </label>
                    <label className="mt-3 block text-sm">
                      Twilio API Key SID
                      <input
                        value={twilioApiKey}
                        onChange={(event) => setTwilioApiKey(event.target.value)}
                        disabled={!phoneNumberActivationAvailable || vapiPhoneBusy}
                        autoComplete="off"
                        spellCheck={false}
                        className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 font-mono text-sm outline-none focus:border-emerald-400 disabled:opacity-50"
                        placeholder="SK..."
                      />
                    </label>
                    <label className="mt-3 block text-sm">
                      Twilio API Key Secret
                      <input
                        type="password"
                        value={twilioApiSecret}
                        onChange={(event) => setTwilioApiSecret(event.target.value)}
                        disabled={!phoneNumberActivationAvailable || vapiPhoneBusy}
                        autoComplete="new-password"
                        spellCheck={false}
                        className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 font-mono text-sm outline-none focus:border-emerald-400 disabled:opacity-50"
                        placeholder="Paste the API Key Secret"
                      />
                    </label>
                    <label className="mt-3 flex items-start gap-3 rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-xs leading-5 text-white/75">
                      <input
                        type="checkbox"
                        checked={confirmTwilioVoiceRouting}
                        onChange={(event) => setConfirmTwilioVoiceRouting(event.target.checked)}
                        disabled={!phoneNumberActivationAvailable || vapiPhoneBusy}
                        className="mt-1"
                      />
                      <span>
                        I own or am authorised to manage this Twilio number, and I allow Vapi to configure its incoming voice route for Febily. I understand this changes the number's voice webhook; existing Twilio Studio/Flex or other voice flows may be replaced. SMS routing is left unchanged.
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => void importTwilioPhoneNumber()}
                      disabled={!phoneNumberActivationAvailable || legalAcceptanceRequired || vapiPhoneBusy || profileDirty || !twilioPhoneNumber.trim() || !twilioAccountSid.trim() || !twilioApiKey.trim() || !twilioApiSecret || !confirmTwilioVoiceRouting}
                      className="mt-3 rounded-xl border border-sky-300/40 px-4 py-2.5 text-sm font-semibold text-sky-200 hover:bg-sky-300/10 disabled:opacity-50"
                    >
                      {vapiPhoneBusy ? "Importing..." : "Import existing Twilio number"}
                    </button>
                    <p className="mt-2 text-xs leading-5 text-white/40">
                      Create a Standard API Key in the Twilio Console and use its SID (starts with SK) and Secret. Vapi's API accepts these fields; its older import guide still shows the Auth Token flow. Do not enter your Twilio master Auth Token here. Vapi stores the provider credential on its imported-number resource; Febily does not retain it.
                    </p>
                  </div>

                  <label className="mt-4 block text-sm">
                    Vapi Phone Number ID
                    <input
                      value={vapiPhoneNumberId}
                      onChange={(event) => setVapiPhoneNumberId(event.target.value)}
                      disabled={!phoneNumberActivationAvailable || vapiPhoneBusy}
                      className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 outline-none focus:border-emerald-400 disabled:opacity-50"
                      placeholder="Paste the ID shown in Vapi → Phone Numbers"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void connectVapiPhoneNumber()}
                    disabled={!phoneNumberActivationAvailable || legalAcceptanceRequired || vapiPhoneBusy || profileDirty || !vapiPhoneNumberId.trim()}
                    className="mt-4 rounded-xl border border-emerald-300/40 px-4 py-2.5 text-sm font-semibold text-emerald-200 hover:bg-emerald-300/10 disabled:opacity-50"
                  >
                    {vapiPhoneBusy ? "Connecting..." : "Connect Vapi phone number"}
                  </button>
                </>
              )}

              {vapiPhoneMessage && (
                <p role="status" className="mt-3 break-words text-sm leading-6 text-emerald-300">
                  {vapiPhoneMessage}
                </p>
              )}
              <p className="mt-3 text-xs leading-5 text-white/45">
                {phoneNumberActivationAvailable ? (
                  <>
                    After importing a Twilio number above, its Vapi Phone Number ID is filled in here. You can also paste an ID for a number that was imported manually in Vapi. Febily verifies the number&apos;s organization, provider, current assignment, assistant ownership and usage webhook before activating the business mapping. A connected call can use up to 10 minutes from the business&apos;s current Febily allowance.
                  </>
                ) : (
                  <>
                    Phone-number import, connection and routing repair are unavailable on this deployment. Your saved number and mapping remain unchanged unless you choose to disconnect the Febily mapping. When activation is enabled, Febily verifies number ownership and routing before it activates the connection.
                  </>
                )}
              </p>
              <p className="mt-2 text-xs leading-5 text-white/45">
                Disconnecting stops Febily from routing new calls to this receptionist. It does not delete the number from Vapi or cancel provider/telephony charges.
              </p>
            </section>

            {profileDirty && (
              <p role="status" className="text-xs leading-5 text-amber-200/80">
                You have unsaved business details. Save them before leaving this page.
              </p>
            )}
            <button
              type="submit"
              disabled={saving || legalAcceptanceRequired || !profileDirty}
              className="w-full rounded-xl bg-white px-4 py-3 font-semibold text-black disabled:opacity-50"
            >
              {saving ? "Saving..." : profileDirty ? "Save changes" : businessId ? "No changes to save" : "Enter details to enable save"}
            </button>
          </form>
        )}

        {message && (
          <p
            role={messageTone === "error" ? "alert" : "status"}
            aria-live={messageTone === "error" ? "assertive" : "polite"}
            className={`mt-5 break-words text-sm ${messageTone === "error" ? "text-rose-300" : "text-emerald-300"}`}
          >
            {message}
          </p>
        )}

        <p className="mt-6 text-center text-sm text-white/60">
          Already set up?{" "}
          <a
            href="/dashboard"
            aria-disabled={profileDirty || saving || undefined}
            tabIndex={profileDirty || saving ? -1 : undefined}
            onClick={(event) => {
              if (profileDirty || saving) event.preventDefault();
            }}
            className={profileDirty || saving
              ? "font-medium text-white underline underline-offset-4 opacity-40 pointer-events-none"
              : "font-medium text-white underline underline-offset-4"}
          >
            Open dashboard
          </a>
        </p>
      </section>
    </main>
  );
}
