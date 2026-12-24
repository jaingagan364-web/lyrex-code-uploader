import { createFileRoute } from "@tanstack/react-router";
import LegalLayout from "@/components/LegalLayout";

export const Route = createFileRoute("/refund")({
  head: () => ({
    meta: [
      { title: "Refund Policy — Febily" },
      { name: "description", content: "Refund and cancellation information for Febily subscriptions." },
    ],
  }),
  component: RefundPage,
});

function RefundPage() {
  return (
    <LegalLayout title="Refund Policy" updated="December 22, 2026">
      <p>
        Paddle.com is the Merchant of Record for Febily orders and handles buyer order support
        and returns. This Policy explains how monthly subscription cancellations and refund
        requests are handled. Mandatory rights under applicable law are not limited by this
        Policy.
      </p>

      <h2>1. Monthly Subscriptions</h2>
      <p>
        Febily subscriptions are billed monthly in advance and automatically renew until
        cancelled. You can cancel through the subscription-management link in your Paddle receipt or
        through Paddle's buyer portal at paddle.net. Cancellation normally takes effect at the end of the current billing
        period. You can continue to use the Service until the cancellation effective date shown
        by Paddle, unless the subscription is suspended or terminated earlier under the Terms.
      </p>
      <p>
        Febily does not automatically prorate or refund unused time in a billing period that
        has already started. This does not limit any refund, cancellation, or other right that
        cannot lawfully be excluded.
      </p>

      <h2>2. Refund Requests</h2>
      <p>
        Paddle reviews and handles refund requests under its Buyer Refund Policy and any
        mandatory consumer or business rights that apply. A refund is not guaranteed solely
        because a subscription was not used or was cancelled during a billing period. Paddle may
        consider the circumstances of a request under its policy and applicable law.
      </p>

      <h2>3. How to Request a Refund or Order Support</h2>
      <p>
        For order, payment, cancellation, or refund requests, use the support link in your Paddle
        receipt or visit <a href="https://paddle.net" target="_blank" rel="noreferrer">paddle.net</a>.
        Include the email address used for the purchase and the relevant order, receipt, or
        transaction reference. You can also review Paddle's{" "}
        <a href="https://www.paddle.com/legal/refund-policy" target="_blank" rel="noreferrer">Buyer Refund Policy</a>.
        For persistent technical issues or product defects, Paddle's published Buyer Refund Policy
        asks you to contact Febily first at{" "}
        <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a> to attempt resolution
        or request a refund; if unresolved, contact Paddle and provide details of the issue and any
        response. This routing does not limit non-waivable rights or the right to contact your
        payment provider or dispute a transaction.
      </p>

      <h2>4. Chargebacks and Payment Disputes</h2>
      <p>
        You may contact Paddle or your payment provider to dispute a transaction under their
        applicable rules and any rights provided by law. You may also contact Febily about a
        product or technical problem, but doing so is optional and does not limit any right to
        contact Paddle, your bank, card issuer, or another payment provider.
      </p>

      <h2>5. Product Support</h2>
      <p>
        For setup, account access, call behavior, or technical support (rather than an order,
        payment, refund, or cancellation request), contact{" "}
        <a href="mailto:febilysupport@gmail.com">febilysupport@gmail.com</a>.
      </p>
    </LegalLayout>
  );
}
