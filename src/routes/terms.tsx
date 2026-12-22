import { createFileRoute } from "@tanstack/react-router";
import LegalLayout from "@/components/LegalLayout";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Service — Febily" },
      { name: "description", content: "The terms and conditions for using Febily's AI receptionist service." },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalLayout title="Terms of Service" updated="December 20, 2026">
      <p>
        These Terms of Service ("Terms") govern your access to and use of Febily's website and
        AI receptionist services (collectively, the "Service"). By creating an account or using
        the Service, you agree to be bound by these Terms.
      </p>

      <h2>1. The Service</h2>
      <p>
        Febily provides an AI-powered receptionist that answers phone calls, books appointments,
        and integrates with your calendar. Features and availability may change from time to
        time.
      </p>

      <h2>2. Accounts & Eligibility</h2>
      <ul>
        <li>You must be at least 18 years old and authorized to bind your business.</li>
        <li>You are responsible for maintaining the security of your account credentials.</li>
        <li>You agree to provide accurate, complete information and to keep it current.</li>
      </ul>

      <h2>3. Subscriptions & Billing</h2>
      <ul>
        <li>Febily is offered on a monthly subscription basis. Plans and included AI minutes are described on our pricing page.</li>
        <li>Fees are billed in advance each month and are non-refundable except as described in our Refund Policy and subject to rights that cannot be excluded by applicable law.</li>
        <li>Each subscription includes a set number of AI receptionist minutes per billing period. When your included minutes have been used, or the remaining balance is insufficient for the required session reservation, Febily will decline new receptionist sessions and calls until your allowance renews or you change plans. Febily does not currently charge automatic overage fees or automatically upgrade your plan.</li>
        <li>You can manage your payment method, review invoices, or request subscription cancellation from the Billing section of your signed-in business dashboard. For an active subscription, cancellation is normally scheduled for the end of the current billing period; the effective date shown by Paddle controls if a subscription is already paused or past due.</li>
        <li>Checkout and payment processing are provided by Paddle, which acts as Merchant of Record for transactions. Paddle processes buyer payment and order information and may provide order-related support, including payment, refund, and chargeback handling. Febily receives subscription, customer, transaction, and payment-status information needed to administer the Service.</li>
      </ul>

      <h2>4. Acceptable Use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Use the Service for unlawful, harassing, deceptive, or fraudulent purposes.</li>
        <li>Attempt to reverse engineer, disrupt, or gain unauthorized access to the Service.</li>
        <li>Send spam, robocalls, or communications that violate applicable telemarketing laws (e.g., TCPA).</li>
        <li>Upload content that infringes intellectual property or violates privacy rights.</li>
      </ul>

      <h2>5. Call Recording & Consent</h2>
      <p>
        Febily's standard assistant configuration is intended to disable saved call recordings,
        generated transcripts, detailed call logs, retained full message histories, and SIP packet
        captures. Audio and speech are still processed in real time by Vapi and the telephony,
        speech, voice, and AI providers configured for the Service. Provider-side call history,
        delivery logs, and operational records may still be retained under the relevant provider's
        settings and retention terms. You must verify the configuration actually enabled for your
        assistant and provide callers with any notices required by applicable law.
      </p>
      <p>
        Separately, when a caller makes an appointment, Febily reads back the booking details and
        callback number and asks for permission to save the number only for appointment-related
        contact. The Service saves the customer's name and callback number in the Febily booking
        record and selected Google Calendar event only after the caller gives a clear affirmative
        response. This limited permission is not a substitute for any notice or consent required
        for real-time audio processing or any separately enabled recording or transcription. If
        you separately enable recording or other persistent call artifacts through a provider or
        custom configuration, you must ensure all required notices and consents are obtained.
      </p>

      <h2>6. Intellectual Property</h2>
      <p>
        Febily and all related trademarks, software, and content are the property of Febily or
        its licensors. You retain ownership of your business content and call data; you grant
        Febily a limited license to process it to provide the Service.
      </p>

      <h2>7. Third-Party Services</h2>
      <p>
        The Service uses third-party providers for account authentication and database hosting,
        website hosting, voice AI, speech and telephony services, Google Calendar, payment
        processing, and website enquiry forms. These currently include Supabase, Vercel, Vapi,
        Google, Paddle, and Formspree, together with the telephony and AI sub-providers selected
        for a particular configuration. Your use of connected third-party services is subject to
        their applicable terms and privacy notices.
      </p>

      <h2>8. Disclaimers</h2>
      <p>
        The Service is provided "as is" and "as available" without warranties of any kind. Febily
        does not guarantee that the AI will always answer perfectly or that appointments will
        never require human review.
      </p>

      <h2>9. Limitation of Liability</h2>
      <p>
        To the maximum extent permitted by law, Febily's total liability for any claim arising
        out of or related to the Service will not exceed the amount you paid Febily in the
        three (3) months preceding the claim. Febily will not be liable for indirect,
        incidental, or consequential damages.
      </p>

      <h2>10. Termination</h2>
      <p>
        We may suspend or terminate your access to the Service for violation of these Terms or
        for any reason on notice. You can open the secure Paddle billing portal from the Billing
        section of your business dashboard to manage or cancel your subscription.
      </p>

      <h2>11. Governing Law</h2>
      <p>
        The governing law, forum, and venue provisions for these Terms are pending legal review
        of the Febily operator's jurisdiction and the markets in which the Service is offered.
        This draft must not be published until this section is replaced with approved terms.
      </p>

      <h2>12. Changes</h2>
      <p>
        We may update these Terms from time to time. Continued use of the Service after changes
        constitutes acceptance of the updated Terms.
      </p>

      <h2>13. Contact</h2>
      <p>
        Questions? Email <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a>.
      </p>
    </LegalLayout>
  );
}
