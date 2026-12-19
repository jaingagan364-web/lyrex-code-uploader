import { createFileRoute } from "@tanstack/react-router";
import LegalLayout from "@/components/LegalLayout";

export const Route = createFileRoute("/refund")({
  head: () => ({
    meta: [
      { title: "Refund Policy — Febily" },
      { name: "description", content: "Febily's refund and cancellation policy for monthly subscriptions." },
    ],
  }),
  component: RefundPage,
});

function RefundPage() {
  return (
    <LegalLayout title="Refund Policy" updated="December 19, 2026">
      <p>
        We want you to be delighted with Febily. This Refund Policy explains when and how you
        can request a refund for your Febily subscription.
      </p>

      <h2>1. Monthly Subscriptions</h2>
      <p>
        Febily is billed monthly in advance. Because you can cancel anytime, we do not
        automatically prorate or refund unused time in the current billing period once it has
        started.
      </p>

      <h2>2. Refund Eligibility</h2>
      <p>
        Refunds may be granted for duplicate charges, accidental purchases, billing errors, or
        verified technical issues that prevent Febily from functioning as intended. Refund
        requests are reviewed on a case-by-case basis.
      </p>

      <h2>3. How to Request a Refund</h2>
      <p>
        Email <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a> from the email
        associated with your account. Please include your business name, the relevant Paddle
        transaction or invoice, and the reason for the request. Approved refunds are submitted
        to the original payment method; the time for the credit to appear depends on Paddle and
        the customer's payment provider.
      </p>

      <h2>4. Cancellations</h2>
      <p>
        You can manage or cancel your subscription from the Billing section of your signed-in
        business dashboard, which opens Paddle's secure customer portal. For an active
        subscription, cancellation is normally scheduled for the end of the current billing
        period. Paddle shows the effective date before the customer confirms.
      </p>

      <h2>5. Non-Refundable Charges</h2>
      <p>
        Unless required by applicable law, subscription payments are non-refundable once a billing
        period has begun.
      </p>

      <h2>6. Chargebacks</h2>
      <p>
        Please contact us before initiating a chargeback so we can review the billing issue and
        explain the available resolution options.
      </p>

      <h2>7. Contact</h2>
      <p>
        Questions about refunds? Email <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a>.
      </p>
    </LegalLayout>
  );
}
