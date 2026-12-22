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
    <LegalLayout title="Refund Policy" updated="December 20, 2026">
      <p>
        We want you to be delighted with Febily. This Refund Policy explains when and how you
        can request a refund for your Febily subscription. Checkout and payment processing are
        provided by Paddle, which acts as Merchant of Record for transactions. Paddle processes
        the payment and may provide buyer support for order-related questions.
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
        transaction or invoice, and the reason for the request. Febily reviews service-related
        refund requests and, when approved, submits the refund through Paddle to the original
        payment method. The time for the credit to appear depends on Paddle and the customer's
        payment provider. For order or payment questions, buyers may also contact Paddle through
        its buyer support service at <a href="https://paddle.net" target="_blank" rel="noreferrer">paddle.net</a>.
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
        You may contact us before initiating a chargeback so we can review the billing issue
        and explain the available resolution options. This request does not limit any right you
        may have to dispute a transaction with Paddle, your bank, card issuer, or another payment
        provider under applicable rules or law.
      </p>

      <h2>7. Contact</h2>
      <p>
        Questions about refunds? Email <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a>.
      </p>
    </LegalLayout>
  );
}
