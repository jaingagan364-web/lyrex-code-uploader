import { createFileRoute } from "@tanstack/react-router";
import LegalLayout from "@/components/LegalLayout";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — Febily" },
      { name: "description", content: "How Febily collects, uses, and protects your information." },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalLayout title="Privacy Policy" updated="December 22, 2026">
      <p>
        Febily ("Febily," "we," "us," or "our") provides AI receptionist services for salons and
        barber shops. This Privacy Policy explains how we collect, use, share, and protect
        information when you visit our website, request a demo, or subscribe to our services.
      </p>

      <h2>1. Information We Collect</h2>
      <ul>
        <li><strong>Website enquiry information:</strong> if you use our Contact Sales form, we collect your name, business name, email address, and phone number. The form submits these fields to Formspree for form processing.</li>
        <li><strong>Account and business profile information:</strong> account email and contact details, plus business information you enter during setup, such as business name and type, business address, phone number, email address, timezone, opening hours, services, staff information, FAQs, and receptionist instructions.</li>
        <li><strong>Call and appointment information:</strong> caller phone numbers, requested services, appointment dates and times, customer names, and call-related metadata. Call audio and speech are processed in real time by Vapi and the telephony, speech, voice, and AI providers configured for the Service. When a caller books, Febily checks the live conversation for the booking read-back and separately asks whether the callback number may be saved only for appointment-related contact. If the caller agrees, the customer's name and callback number are saved in Febily's booking record and in the business's selected Google Calendar event.</li>
        <li><strong>Google Calendar connection information:</strong> the verified connected Google account email, calendar-list metadata (calendar IDs, names, time zones and access roles), the selected calendar identifier, granted OAuth permissions, and an encrypted refresh token. For availability checks, the integration reads event IDs, start and end times, status/transparency and Febily's private booking marker from the selected calendar. It does not request event titles, descriptions, attendee details or locations for those checks. The integration does not access Gmail or Google Drive content.</li>
        <li><strong>Subscription, billing, and usage information:</strong> plan and subscription identifiers, subscription status, billing-period dates, Paddle customer and transaction references, Vapi call identifiers, call type, call start and end times, duration, and provider cost used for subscription metering and billing reconciliation.</li>
        <li><strong>Technical and security data:</strong> IP address, browser/device information, request timestamps, and error or diagnostic data that may be processed by website hosting and infrastructure to provide, secure, and troubleshoot the Service. These records may be subject to provider-specific logging and retention controls.</li>
      </ul>

      <h2>2. How We Use Information</h2>
      <ul>
        <li>To provide, operate, and improve the Febily service.</li>
        <li>To answer calls, book appointments, and sync with your calendar.</li>
        <li>To communicate with you about your account, billing, support, and product updates.</li>
        <li>To monitor service reliability, troubleshoot issues, protect the Service, and improve its operation.</li>
        <li>To comply with legal obligations and enforce our terms.</li>
      </ul>

      <h2>3. How We Share Information</h2>
      <p>
        We do not sell your personal information. We share information with service providers
        that help us operate Febily, including Supabase for account authentication and database
        services; Vercel for website hosting and infrastructure; Vapi and the speech, voice, AI
        model, and telephony providers configured for calls; Google for Calendar integration and
        our support email; Paddle as Merchant of Record for checkout, payment processing, and
        order support; and Formspree for website enquiry-form processing. The exact telephony
        and AI sub-providers can depend on the configuration used for a business. Each provider
        receives information needed for its service, not necessarily every category of information
        described in this Policy. Diagnostic or error-reporting services may also receive limited
        technical information where enabled. We may also disclose information when required by law
        or to protect the Service, users, or our rights.
      </p>

      <p>
        For Contact Sales enquiries, Formspree, Inc. receives the name, business name, email
        address, and phone number entered in the form. Formspree's Privacy Policy says it may
        process information in the United States and other countries where it operates, and its
        Security page says its services are hosted on Amazon Web Services in the United States.
        Formspree describes itself as a service provider for websites using its contact-form
        service. You can review its <a href="https://formspree.io/legal/privacy-policy/" target="_blank" rel="noreferrer">Privacy Policy</a>{" "}
        and <a href="https://formspree.io/security/" target="_blank" rel="noreferrer">Security information</a>.
        Formspree's published Free plan provides a 30-day dashboard archive, but Formspree's
        documentation says submissions older than that window are not automatically deleted.
        Febily has not yet verified the specific account plan, submission-deletion settings,
        or processor agreement for this form. The dashboard archive period should not be treated
        as a deletion period.
      </p>

      <h3>Google Calendar data and Limited Use</h3>
      <p>
        When a business owner connects Google Calendar, Febily uses the connected account's
        verified email and calendar-list metadata to display calendar choices. Google's current
        <code>calendar.events</code> permission allows Febily to view and edit events on all
        calendars the connected Google account can access. Febily's current workflow reads event
        data and creates bookings only in the one calendar selected for that business; metadata
        from other calendars is used only to display choices. The granted permission is broader
        than the event data this workflow currently uses. For availability,
        Febily reads only the event fields needed to identify conflicts and avoid duplicate Febily
        bookings: event ID, start and end, status/transparency, and Febily's private booking
        marker. Febily does not request event titles, descriptions, attendees, or locations for
        availability checks. After a caller confirms an appointment and separately agrees to
        save the callback number, Febily creates an event on the selected calendar with the
        confirmed appointment details, customer name, and callback number.
      </p>
      <p>
        During a receptionist call, the Calendar tool sends the requested service and date and
        the resulting availability or available-time-slot information to Vapi and the voice
        providers configured for that service, so the receptionist can answer the caller.
        The Calendar lookup does not send the Google OAuth token or full calendar event details
        to Vapi. Febily stores the connected Google email and selected calendar identifier and
        stores the refresh token encrypted on its server. You can change the selected calendar
        or disconnect the connection in Setup. Disconnecting stops Febily from using that
        business connection and attempts to revoke the Google authorization; it does not delete
        events already created in your calendar. If revocation cannot be confirmed, Setup offers
        a retry. To ask about deletion of data stored by Febily or its providers, contact
        febilysupport@gmail.com; applicable retention, security, billing, and legal requirements
        may affect what can be removed and when.
      </p>
      <p>
        The use of information received from Google Workspace scopes will adhere to the
        <a href="https://developers.google.com/workspace/workspace-api-user-data-developer-policy" target="_blank" rel="noreferrer"> Google User Data Policy</a>,
        including the Limited Use requirements. Febily uses Google Calendar data only to provide
        the visible calendar and booking features you request. It is not sold, used for
        advertising, retargeting, creditworthiness or lending decisions, or used by Febily to
        develop, train, or improve generalized, non-personalized AI or machine-learning models.
        Transfers to service providers are limited to what is needed to provide those features
        with your consent, for security, or to comply with law. Human access is limited to a
        specific support action with your explicit, documented agreement, aggregated and
        anonymized internal operations, security purposes, or legal compliance.
      </p>

      <h2>4. Data Retention</h2>
      <p>
        We retain account, appointment, billing, and operational metadata for as long as needed
        to provide the Service, resolve disputes, and comply with legal obligations. Under the
        standard Febily assistant configuration, persistent call recordings, generated transcript
        artifacts, detailed pipeline logs, full message-history artifacts, SIP packet captures, and
        video recordings are disabled. These settings do not disable automatically created provider
        call records or all provider delivery and API logs. Under our current Vapi Usage-only
        configuration, call and chat history is available in Vapi for a 14-day history window;
        webhook and API logs follow Vapi's applicable log-history window. History availability is
        not a promise that every provider-held record is deleted when that window ends. Febily does
        not currently have Vapi Zero Data Retention enabled, and provider-held operational metadata
        (which may include call history, duration, cost, latency, billing, security, and service logs)
        is handled under the provider's applicable controls and policies. Febily also stores limited
        call-metering records, including call identifiers, call type, start and end times, duration,
        and provider cost, to calculate subscription usage. The calendar-booking endpoint receives
        a live Vapi conversation artifact to verify the booking read-back and the caller's separate
        permission to save a callback number; the reviewed application flow does not write that
        audio or transcript artifact to Febily's booking or usage records. For a confirmed
        appointment, the customer's name and callback number are stored in the booking record and
        the selected Google Calendar event after the caller agrees. Disconnecting Google Calendar
        removes Febily's saved connection for that business but does not delete existing calendar
        events. Contact febilysupport@gmail.com to ask about current data handling or submit a
        deletion request.
      </p>

      <h2>5. Security</h2>
      <p>
        We use technical and organizational safeguards intended to protect information,
        including encrypted connections, access restrictions, and provider security controls.
        Google Calendar refresh tokens are encrypted by Febily before storage using
        AES-256-GCM. Our infrastructure providers describe additional controls for their own
        services; those controls are subject to their terms and configurations. No system can be
        guaranteed 100% secure.
      </p>

      <h2>6. Your Rights</h2>
      <p>
        Depending on your location, you may have rights to access, correct, delete, or export
        your personal information, and to opt out of certain processing. To exercise these
        rights, email us at <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a>.
      </p>

      <h2>7. Children's Privacy</h2>
      <p>
        Febily accounts are intended for businesses, not for children to create their own accounts.
        A salon or caller may provide limited information about a minor when arranging an
        appointment, so appointment records may include information relating to a child. The
        current booking flow does not provide a separate child or parent/guardian consent process.
        The notices, permissions, and respective responsibilities that apply to appointments
        involving minors must be confirmed before this policy is approved for launch.
      </p>

      <h2>8. Changes to This Policy</h2>
      <p>
        We may update this Privacy Policy from time to time. Material changes will be notified
        via email or on our website.
      </p>

      <h2>9. Contact Us</h2>
      <p>
        Questions? Email <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a>.
      </p>
    </LegalLayout>
  );
}
