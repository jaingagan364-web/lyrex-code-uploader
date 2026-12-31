import { createFileRoute } from "@tanstack/react-router";
import LegalLayout from "@/components/LegalLayout";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — Febily" },
      { name: "description", content: "How Febily collects, uses, shares, and protects information." },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalLayout title="Privacy Policy" updated="December 31, 2026">
      <p>
        Febily ("Febily," "we," "us," or "our") is the brand name under which an AI receptionist
        service is offered to salons and barber shops. Use of the Febily name identifies the
        service; it does not represent that Febily is a separately incorporated company. This
        Policy explains how information is handled when you visit our website, contact us,
        subscribe to the Service, connect a calendar, or call a business using Febily.
      </p>

      <h2>1. Information We Collect</h2>
      <ul>
        <li><strong>Website enquiry information:</strong> when you use our Contact Sales form, we collect the name, business name, email address, and phone number you submit. Formspree processes the form submission for us.</li>
        <li><strong>Account and business profile information:</strong> account email and contact details, the versions of the Terms of Service and Privacy Policy accepted in the server-side account record, together with the acceptance time recorded by our server, plus business information entered during setup, such as business name and type, business address, phone number, email address, timezone, opening hours, services, staff information, FAQs, and receptionist instructions.</li>
        <li><strong>Call and appointment information:</strong> caller phone numbers, requested services, appointment dates and times, customer names, and call-related metadata. Call audio and speech are transmitted to and processed in real time by Vapi and the telephony, speech-to-text, voice, and AI providers configured for the receptionist. For a booking, the caller provides a name and callback number and confirms the service, date, time, and complete number in a read-back. The name is used as an appointment detail in Febily's booking record and the Febily Appointments event. The flow then separately asks whether the callback number may be saved for appointment-related contact. A clear affirmative reply is required; if the caller does not agree, the current flow does not create the appointment or save the contact details. After consent, the booking record and Febily Appointments event contain the confirmed appointment details, customer name, and callback number.</li>
        <li><strong>Google Calendar connection information:</strong> the verified connected Google account email, calendar-list metadata (calendar IDs, names, time zones and access roles), the selected salon availability-calendar ID, the Febily-created appointments-calendar ID, granted OAuth permissions, and an encrypted refresh token. For availability checks, the integration requests only free/busy time ranges from the selected salon calendar and the Febily Appointments calendar; it does not retrieve event resources or content from the selected salon calendar. Confirmed appointment details are written to the Febily-created calendar. When reconciling a possible retry or duplicate, it retrieves only the exact Febily-created appointment event identified by its deterministic booking key and verifies Febily's private booking markers. The integration does not access Gmail or Google Drive content.</li>
        <li><strong>Subscription, billing, and usage information:</strong> plan and subscription identifiers, subscription status, billing-period dates, Paddle customer and transaction references, and a short-lived keyed digest of account email used to associate a Paddle customer created during checkout with the authenticated Febily account. The digest is eligible for customer matching for 24 hours; the checkout intent is then retained for up to seven additional days for delayed webhook processing and deleted after that retention period. Any matching digest copied into the webhook event is removed when the event is processed or finally quarantined. We also process Vapi call identifiers, call type, call start and end times, duration, and provider cost for subscription metering and billing reconciliation.</li>
        <li><strong>Technical and security data:</strong> IP address, browser/device information, request timestamps, and error or diagnostic data processed by website hosting and infrastructure to provide, secure, and troubleshoot the Service. Provider-side request, deployment, and security logs may have separate retention controls.</li>
      </ul>

      <h2>2. How We Use Information</h2>
      <ul>
        <li>To provide and operate the AI receptionist, appointment booking, and calendar integration features.</li>
        <li>To create and administer accounts, subscriptions, usage metering, billing records, and customer support.</li>
        <li>To protect the Service, prevent misuse, investigate errors, maintain security, and troubleshoot service problems.</li>
        <li>To respond to enquiries, privacy requests, disputes, and legal obligations.</li>
        <li>To communicate important account, billing, security, and service notices.</li>
      </ul>
      <p>
        Febily does not sell caller or appointment information. We do not use Google Calendar
        data for advertising, retargeting, creditworthiness or lending decisions, or to develop
        or train generalized, non-personalized AI or machine-learning models.
      </p>

      <h2>3. How We Share Information</h2>
      <p>
        We share information only with providers involved in delivering the relevant feature or
        operating the Service. These currently include Supabase for account authentication and
        database services; Vercel for website hosting and infrastructure; Vapi and the speech,
        voice, AI-model, and telephony providers configured for calls; Google for Calendar
        integration and support email; Paddle as Merchant of Record for checkout, payment
        processing, subscriptions, and buyer order support; and Formspree for website enquiry
        form processing. The exact AI, speech, voice, and telephony providers can vary with the
        configured Vapi assistant. We do not claim that every provider receives every category
        of information. Providers may also process information for security, fraud prevention,
        legal compliance, or support under their applicable terms.
      </p>
      <p>
        Vapi's published Terms of Service state that Vapi uses content handled through its
        platform to improve service performance and call-improvement features, including speech
        recognition accuracy, end-of-turn detection, interruption detection, and latency
        reduction. Vapi states that this processing is conducted in a manner that does not
        identify the business or caller or disclose the business's proprietary information, and
        that it does not share such content with third-party services for their independent
        model-training purposes. The configured model, speech-to-text, voice, and telephony
        providers can vary and may have their own terms and data practices. See Vapi's{" "}
        <a href="https://vapi.ai/terms-of-service" target="_blank" rel="noreferrer">published Terms of Service</a>.
      </p>
      <p>
        For Contact Sales enquiries, Formspree receives the name, business name, email address,
        and phone number entered in the form. Formspree's public information describes processing
        in the United States and other countries where it operates. Its own privacy and security
        practices are described in its{" "}
        <a href="https://formspree.io/legal/privacy-policy/" target="_blank" rel="noreferrer">Privacy Policy</a>{" "}
        and <a href="https://formspree.io/security/" target="_blank" rel="noreferrer">Security information</a>.
        Febily does not make a fixed deletion-time promise for Formspree submissions in this Policy.
      </p>
      <p>
        Depending on the location of a provider and your location, information may be processed
        or stored in a country different from the country where it was collected. Where applicable
        law requires safeguards for an international transfer, the relevant transfer mechanism
        must be in place before the transfer occurs. Contact us for questions about the providers
        used for the Service.
      </p>
      <p>
        When a salon uses Febily to answer its business phone calls, the salon generally decides
        which services it offers and how it uses appointment information about its customers.
        Febily processes caller and booking information to provide the receptionist and booking
        features to that salon. Febily separately uses account, subscription, billing, security,
        and service-operation information to run and protect its own Service. The legal roles of
        the salon and Febily depend on the actual processing and applicable law; this description
        does not remove obligations that either party has under law.
      </p>

      <h3>Google Calendar data and Limited Use</h3>
      <p>
        When a business owner connects Google Calendar, Febily uses the connected account's
        verified email and calendar-list metadata to display available calendar choices. For
        availability and conflict detection, Febily requests only free/busy time ranges from the
        salon calendar selected by the owner and from a separate secondary calendar created by
        Febily. It does not retrieve event resources, titles, descriptions, attendees, or locations
        from the selected salon calendar. Febily creates a secondary calendar named for the
        business (for example, “Apex Style Studio — Febily Appointments”) and writes confirmed
        appointments only to that Febily-created calendar. The <code>calendar.events.freebusy</code>
        permission is used to check busy periods; <code>calendar.app.created</code> is used to
        create the secondary calendar and manage events on calendars created by Febily; and
        <code>calendar.calendarlist.readonly</code> is used to display subscribed calendar choices.
        When reconciling a possible retry or duplicate, Febily retrieves only the exact
        Febily-created appointment identified by its deterministic booking key and verifies its
        private booking markers. After a caller confirms an appointment and separately agrees to
        save the callback number, the Febily Appointments event contains the confirmed appointment
        details, customer name, and callback number.
      </p>
      <p>
        During a receptionist call, the Calendar tool sends the requested service and date and
        the resulting availability or available-time-slot information to Vapi and the voice
        providers configured for that service so the receptionist can answer the caller. The
        Calendar lookup does not send the Google OAuth token or full calendar event details to
        Vapi. Febily stores the connected Google email, selected availability-calendar identifier, Febily Appointments calendar identifier, and stores
        the refresh token encrypted on its server. You can change the selected calendar or
        disconnect the connection in Setup. Disconnecting stops Febily from using that business
        connection and attempts to revoke the Google authorization; it does not delete events
        already created in your calendar. If revocation cannot be confirmed, Setup offers a retry.
      </p>
      <p>
        The use of information received from Google Workspace scopes will adhere to the{" "}
        <a href="https://developers.google.com/workspace/workspace-api-user-data-developer-policy" target="_blank" rel="noreferrer">Google User Data Policy</a>,
        including the Limited Use requirements. Google user data is used only to provide the
        requested calendar and booking features. It is not sold, used for advertising,
        retargeting, creditworthiness or lending decisions, or used by Febily to develop, train,
        or improve generalized, non-personalized AI or machine-learning models. Human access to
        Google user data is limited to providing or maintaining the requested user-facing feature,
        a specific support action for which you have given explicit, documented agreement,
        security purposes, or compliance with law. Aggregated and anonymised information may be
        used for internal operations. Service-provider access is limited to what is necessary to
        deliver the requested feature, maintain security, or comply with law, and must comply
        with Google's Limited Use requirements.
      </p>

      <h2>4. Data Retention</h2>
      <p>
        Febily keeps information for the period reasonably needed for the purpose for which it
        was collected, including providing the Service, maintaining accounts and appointments,
        metering subscriptions, handling support and disputes, protecting security, and meeting
        legal or accounting obligations. Different categories can have different retention
        periods. Account and business-profile data is generally kept while the account is active
        and for a reasonable period afterwards for support, security, dispute, and legal purposes.
        Booking and callback details are kept while needed to provide the appointment and related
        business record; the salon's Google Calendar event is stored in the connected Google
        account and is not deleted by disconnecting Febily.
      </p>
      <p>
        The standard Febily assistant configuration disables persistent call recordings,
        generated transcript artifacts, detailed pipeline logs, full message-history artifacts,
        SIP packet captures, and video recordings. These settings do not disable real-time
        audio/speech processing and do not prevent all provider call records, delivery logs, or
        API/webhook logs. In the Vapi Usage Only configuration last confirmed for Febily, call
        and chat/session history is available in Vapi for a 14-day history window. Vapi creates
        webhook and API request logs independently of the assistant's artifact settings; under
        its current documentation, those logs follow the longer of the call and chat history
        windows. A history-availability window is not a promise that every related provider
        record is deleted when the window ends. Febily does not have Vapi Zero Data Retention
        enabled in that configuration.
      </p>
      <p>
        Febily stores limited call-metering records, including call identifiers, call type,
        start and end times, duration, and provider cost, to calculate subscription usage and
        reconcile billing. The calendar-booking endpoint receives a live Vapi conversation
        artifact to verify the booking read-back and the caller's separate permission to save a
        callback number; the reviewed application flow does not write that audio or transcript
        artifact to Febily's booking or usage records. Contact{" "}
        <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a> to ask about
        information held by Febily or to submit a request. Some information may need to be
        retained for security, billing, disputes, or legal obligations, and deletion from
        third-party systems or backups may not be immediate.
      </p>

      <h2>5. Security</h2>
      <p>
        We use technical and organisational safeguards intended to protect information,
        including encrypted connections, access restrictions, and provider security controls.
        Google Calendar refresh tokens are encrypted by Febily before storage using
        AES-256-GCM. Our infrastructure providers describe additional controls for their own
        services; those controls are subject to their terms and configurations. No system can be
        guaranteed 100% secure. If a security incident affects information, we will investigate
        and provide notices to affected people or authorities when required by applicable law.
      </p>

      <h2>6. Your Rights</h2>
      <p>
        Depending on your location and the role Febily plays in the relevant processing, you may
        have rights to access, correct, delete, or export personal information, or to object to
        or opt out of certain processing. A signed-in account owner can download a JSON copy of
        selected account and business records held in Febily's application database from the
        Dashboard's Your data section. This export can include account contact fields, business
        profile and receptionist settings, subscription references stored by Febily, appointment
        and caller contact details stored in Febily's booking records, Google Calendar connection
        metadata, receptionist phone mappings, call usage/reservation metadata, and Terms/Privacy
        acceptance records. The export excludes authentication secrets and encrypted Google
        refresh tokens.
      </p>
      <p>
        This Dashboard export is not a complete export from every provider. It does not retrieve
        Google Calendar event content, Paddle invoices or payment methods, Vapi-held call/chat
        history or recordings, Formspree submissions, Gmail or Google Groups messages, provider
        backups, or infrastructure logs. You may need to make a separate request to the salon or
        relevant provider for information they hold. Downloading an export does not delete your
        account or erase provider-held records.
      </p>
      <p>
        To request correction, deletion, or other action about your Febily account or information
        processed by Febily, email{" "}
        <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a> with enough
        information for us to understand the request. We may ask for reasonable information to
        verify your identity and protect the account. If your request relates to appointment
        information controlled by a salon, we may refer you to that salon or coordinate with it
        where appropriate and legally permitted. Some information may need to be retained for
        billing, security, disputes, or legal obligations. We will handle requests within the time
        and manner required by applicable law. A request does not itself confirm that deletion
        from Febily or a third-party provider has been completed.
      </p>

      <h2>7. Children's Privacy</h2>
      <p>
        Febily accounts are intended for adults acting on behalf of salons and barber shops; they
        are not intended for children to create their own accounts. A caller may request an
        appointment for a minor, and a booking record may therefore contain limited information
        about a child. The current booking flow does not provide a separate parent/guardian
        identity-verification or consent workflow. The salon using Febily must determine whether
        a parent or legal guardian must make or approve the booking and must obtain any permission
        required by the law that applies to the salon and caller. Only information needed to
        arrange the appointment should be collected. Febily should not be used to collect
        unnecessary sensitive information about a child.
      </p>

      <h2>8. Changes to This Policy</h2>
      <p>
        We may update this Policy as the Service or applicable requirements change. We will
        update the date shown above and provide notice of material changes through the website
        or account email where appropriate. Where a change requires fresh consent or another
        notice by law, we will obtain or provide it before applying the change.
      </p>

      <h2>9. Contact Us</h2>
      <p>
        For privacy questions and requests, contact the Febily Privacy Contact at{" "}
        <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a>. Please do not
        email passwords, one-time codes, payment-card details, API credentials, or downloaded
        account-export files.
      </p>
    </LegalLayout>
  );
}
