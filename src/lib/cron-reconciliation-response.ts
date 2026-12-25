export type ReservationReconciliationSummary = {
  failed: number;
  googleGrantCleanupFailed: boolean;
};

/**
 * Make partial reconciliation failures visible in the scheduler's execution
 * history. The Vercel path target does not retry failed deliveries; the next
 * scheduled occurrence performs the next bounded recovery attempt.
 */
export function getReservationReconciliationResponseStatus(
  summary: ReservationReconciliationSummary,
): 200 | 503 {
  return summary.failed > 0 || summary.googleGrantCleanupFailed ? 503 : 200;
}
