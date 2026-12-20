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
    <LegalLayout title="Privacy Policy" updated="December 20, 2026">
      <p>
        Febily ("Febily," "we," "us," or "our") provides AI receptionist services for salons and
        barber shops. This Privacy Policy explains how we collect, use, share, and protect
        information when you visit our website, request a demo, or subscribe to our services.
      </p>

      <h2>1. Information We Collect</h2>
      <ul>
        <li><strong>Website enquiry information:</strong> if you use our Contact Sales form, we collect your name, business name, email address, and phone number. The form submits these fields to Formspree for form processing.</li>
        <li><strong>Account & contact information:</strong> name, business name, email, phone number, and billing details you submit through our forms or checkout.</li>
        <li><strong>Call data:</strong> caller phone numbers, appointment details, timestamps, duration, and technical or usage metadata. Call audio and speech are processed in real time by our telephony and AI providers. Febily's standard assistant configuration disables saved call recordings, generated transcripts, detailed call logs, retained full message histories, SIP packet captures, and video recordings. The browser receptionist may display a live transcript during an active session.</li>
        <li><strong>Technical and security data:</strong> IP address, browser/device information, request timestamps, and error or diagnostic data that may be processed by website hosting and infrastructure to provide, secure, and troubleshoot the Service. These records may be subject to provider-specific logging and retention controls.</li>
        <li><strong>Integration data:</strong> calendar availability and appointment details from services you connect (e.g., Google Calendar).</li>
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
        We do not sell your personal information. We share limited information with trusted
        service providers who help us operate the platform, including hosting, database,
        telephony and AI infrastructure, payment processing, calendar integrations, customer
        support, and Formspree for website enquiry-form processing. We share information with
        these providers only as needed for their services, and when required by law. Diagnostic
        or error-reporting services may also receive limited technical information where enabled.
      </p>

      <p>
        For Contact Sales enquiries, Formspree, Inc. receives the name, business name, email
        address, and phone number entered in the form. Formspree's Privacy Policy says it may
        process information in the United States and other countries where it operates, and its
        Security page says its services are hosted on Amazon Web Services in the United States.
        Formspree describes itself as a service provider for websites using its contact-form
        service. You can review its <a href="https://formspree.io/legal/privacy-policy/" target="_blank" rel="noreferrer">Privacy Policy</a>
        and <a href="https://formspree.io/security/" target="_blank" rel="noreferrer">Security information</a>.
        Formspree's published Free plan provides a 30-day dashboard archive, but Formspree's
        documentation says submissions older than that window are not automatically deleted.
        Febily has not yet verified the specific account plan, submission-deletion settings,
        or processor agreement for this form. The dashboard archive period should not be treated
        as a deletion period.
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
        is handled under the provider's applicable controls and policies. Contact febilysupport@gmail.com
        to ask about current data handling or submit a deletion request.
      </p>

      <h2>5. Security</h2>
      <p>
        We use industry-standard technical and organizational safeguards to protect your data,
        including encryption in transit and at rest, restricted access controls, and monitoring.
        No system can be guaranteed 100% secure.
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
