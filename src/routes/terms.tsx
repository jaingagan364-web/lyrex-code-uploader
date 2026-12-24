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
    <LegalLayout title="Terms of Service" updated="December 22, 2026">
      <p>
        These Terms of Service ("Terms") govern your access to and use of Febily's website and
        AI receptionist services (collectively, the "Service"). Febily is the brand name under
        which the Service is offered; use of the brand name does not represent that Febily is a
        separately incorporated company. You agree to these Terms by selecting the required
        acceptance checkbox during account creation or when Febily asks you to accept an updated
        version before continuing to use restricted Service features.
      </p>

      <h2>1. The Service</h2>
      <p>
        Febily provides an AI-powered receptionist for salons and barber shops. The Service
        answers inbound calls, can check availability and book appointments in a connected
        Google Calendar after caller confirmation, and provides account and usage management.
        The current Service does not place outbound AI marketing or telemarketing calls and
        does not send SMS messages. Features and availability may change as described in these
        Terms.
      </p>

      <h2>2. Accounts & Eligibility</h2>
      <ul>
        <li>You must be at least 18 years old and authorised to act for the salon or business that subscribes.</li>
        <li>You are responsible for maintaining the security of your account credentials and for all activity under your account.</li>
        <li>You must provide accurate, complete information and keep it current.</li>
      </ul>

      <h2>3. Subscriptions & Billing</h2>
      <ul>
        <li>Subscriptions are billed monthly in advance and automatically renew each month until cancelled.</li>
        <li>Current list prices are Starter: $29 USD/month with 150 AI minutes; Growth: $79 USD/month with 600 AI minutes; and Premium: $149 USD/month with 1,200 AI minutes. The plan and price shown by Paddle at checkout control the purchase. Applicable taxes, if any, are shown at checkout.</li>
        <li>Each AI receptionist session is limited to 10 minutes. Included minutes are shared across sessions during the billing period. When the included minutes have been used, or the remaining balance is insufficient for the required session reservation, Febily will decline new receptionist sessions until the allowance renews or the plan changes. Febily does not currently charge automatic overage fees or automatically upgrade a plan.</li>
        <li>You can manage your payment method, review invoices, and cancel through the subscription-management link in your Paddle receipt or Paddle's buyer portal at paddle.net. Cancellation normally takes effect at the end of the current billing period; the effective date shown by Paddle controls where a subscription is paused or past due. You remain responsible for fees due before cancellation takes effect.</li>
        <li>We will give notice of changes to subscription prices or material billing terms before they apply to a renewal. Any consent required by applicable law will be obtained before the changed terms take effect.</li>
      </ul>
      <p>
        Checkout, payment processing, subscription administration, and buyer order support are
        provided by Paddle.com, which is the Merchant of Record and seller to the Buyer for
        transactions made through Paddle. Paddle handles order and payment support through the
        support link in your receipt or its buyer portal at{" "}
        <a href="https://paddle.net" target="_blank" rel="noreferrer">paddle.net</a>. Febily provides
        product, setup, and technical support at{" "}
        <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a>. For persistent
        technical issues or product defects, Paddle's published Buyer Refund Policy asks you to
        contact Febily first to attempt resolution or request a refund and, if unresolved, contact
        Paddle with details of the issue and any response. This does not limit any non-waivable
        rights or your right to contact your payment provider.
      </p>

      <h2>4. Acceptable Use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Use the Service for unlawful, harassing, deceptive, or fraudulent purposes.</li>
        <li>Attempt to reverse engineer, disrupt, or gain unauthorised access to the Service.</li>
        <li>Use the Service to place spam, robocalls, outbound marketing calls, or messages that violate applicable telemarketing or communications laws.</li>
        <li>Upload content that infringes intellectual property or violates privacy rights.</li>
      </ul>

      <h2>5. Inbound Calls, AI Processing & Consent</h2>
      <p>
        The Service is designed to answer inbound calls placed by customers to the salon.
        Audio and speech are processed in real time by Vapi and the telephony, speech, voice,
        and AI providers configured for the Service. The standard Febily assistant configuration
        disables persistent call recordings, generated transcript artifacts, detailed pipeline
        logs, retained full message-history artifacts, SIP packet captures, and video recordings.
        These settings do not disable real-time audio processing or every provider-side call
        record, delivery log, or API/webhook log. Provider-side data may be retained under the
        applicable provider settings and terms.
      </p>
      <p>
        The salon customer must determine and provide the caller notices and obtain any consent
        required for its calls under the laws that apply to the salon and caller. Febily will
        provide accurate information about its own processing and will meet any legal duties
        that apply directly to Febily. Each party remains responsible for its own legal
        obligations; this section does not transfer or waive a duty that the law places on
        Febily. The caller's separate permission to save a callback number for appointment-related
        contact is not consent to real-time audio processing, recording, or transcription.
      </p>
      <p>
        If a customer changes provider settings or separately enables persistent recording,
        transcription, or other call artifacts, the customer must confirm that the configuration
        and caller notices are lawful before enabling the feature. Do not use Febily for outbound
        telemarketing or automated marketing calls.
      </p>

      <h2>6. Data Processing & Customer Content</h2>
      <p>
        You retain your rights in the business content and customer information that you submit
        or make available through the Service. You authorise Febily to host, access, use, and
        process that information as reasonably necessary to provide, secure, support, and
        maintain the Service and to comply with law. For caller and appointment information
        processed on your behalf, you are generally responsible for deciding the salon's
        appointment purposes and Febily processes that information to provide the receptionist
        and booking features. Febily separately processes account, subscription, billing,
        security, and service-operation information for its own purposes. The actual roles of
        the parties depend on applicable law and the processing performed.
      </p>
      <p>
        Where applicable law requires a separate data-processing agreement, the parties must
        enter into that agreement before the relevant processing begins. If a data-processing
        agreement is signed or otherwise validly accepted by both parties, it forms part of the
        agreement for the processing it covers and controls to the extent of any conflict with
        these Terms.
      </p>

      <h2>7. Intellectual Property & Third-Party Services</h2>
      <p>
        Febily and its licensors own the Service software, trademarks, and related content.
        You retain ownership of your business content, subject to the limited processing
        permission in Section 6. The Service uses third-party providers for authentication and
        database hosting, website hosting, voice AI, speech and telephony services, Google
        Calendar, payment processing, and website enquiry forms. These currently include
        Supabase, Vercel, Vapi, Google, Paddle, and Formspree, together with the AI and
        telephony sub-providers selected for a particular configuration. Your use of connected
        third-party services is also subject to their applicable terms and privacy notices.
      </p>

      <h2>8. Disclaimers</h2>
      <p>
        The Service is provided "as is" and "as available" to the maximum extent permitted by
        law. Febily does not guarantee that the AI will always answer perfectly, that every
        appointment request will be completed, or that appointments will never require human
        review. You should review important bookings and maintain an appropriate way for
        customers to contact the salon directly.
      </p>

      <h2>9. Limitation of Liability</h2>
      <p>
        To the maximum extent permitted by law, Febily's total liability for claims arising out
        of or related to the Service will not exceed the amount paid for the Service in the
        three (3) months preceding the event giving rise to the claim. Febily will not be liable
        for indirect, incidental, special, or consequential damages to the extent permitted by
        law. Nothing in these Terms excludes or limits liability or a right that cannot lawfully
        be excluded or limited, including liability for fraud or intentional misconduct where
        applicable law prohibits its exclusion.
      </p>

      <h2>10. Suspension & Termination</h2>
      <p>
        You may stop using the Service and cancel your subscription through the
        subscription-management link in your Paddle receipt or through Paddle's buyer portal at
        paddle.net. Cancellation normally takes effect at the end of the current
        billing period. Febily may suspend access where reasonably necessary to protect the
        Service, customers, or third parties; address suspected fraud, security incidents, or
        unlawful use; or comply with law. Where reasonably practicable, Febily will give notice
        and an opportunity to address a material breach before termination. Suspension or
        termination does not remove payment obligations accrued before it takes effect.
        Information held after termination is handled under the Privacy Policy and applicable
        law.
      </p>

      <h2>11. Applicable Law</h2>
      <p>
        These Terms do not select an exclusive governing law or court forum. The mandatory laws
        and non-waivable rights that apply to the customer and the Service remain in effect.
        Nothing in these Terms is intended to exclude consumer or other protections that cannot
        lawfully be excluded.
      </p>

      <h2>12. Changes</h2>
      <p>
        We may update these Terms as the Service or applicable requirements change. We will
        update the date shown above and give notice of material changes through the website or
        account email before they take effect where appropriate. New prices or material changes
        to billing terms will not be applied without any notice or consent required by law.
      </p>

      <h2>13. Contact</h2>
      <p>
        For product, setup, or technical support, contact Febily at{" "}
        <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a>. For payment,
        order, refund, or subscription-cancellation support, contact Paddle through your receipt
        or <a href="https://paddle.net" target="_blank" rel="noreferrer">paddle.net</a>.
      </p>
    </LegalLayout>
  );
}
