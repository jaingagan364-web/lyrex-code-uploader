export type PaddleTransactionOrderingState = {
  paddle_transaction_id: string | null;
  paddle_transaction_event_occurred_at: string | null;
  updated_at: string | null;
};

/**
 * Return the last known occurrence-time cursor for transaction-reference
 * updates. Legacy rows written before migration 010 have no dedicated cursor,
 * so use their persisted updated_at as a conservative baseline.
 */
export function getPaddleTransactionOrderingBaseline(
  state: PaddleTransactionOrderingState,
): string | null {
  const explicit = state.paddle_transaction_event_occurred_at;
  if (typeof explicit === "string" && Number.isFinite(Date.parse(explicit))) {
    return explicit;
  }

  if (
    typeof state.paddle_transaction_id === "string" &&
    state.paddle_transaction_id.length > 0 &&
    typeof state.updated_at === "string" &&
    Number.isFinite(Date.parse(state.updated_at))
  ) {
    return state.updated_at;
  }

  return null;
}
