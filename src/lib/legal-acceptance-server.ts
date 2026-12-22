import type { SupabaseClient } from "@supabase/supabase-js";
import { CURRENT_PRIVACY_VERSION, CURRENT_TERMS_VERSION, hasCurrentLegalAcceptance } from "@/lib/legal-acceptance";

export async function readCurrentLegalAcceptance(
  supabase: SupabaseClient,
  userId: string,
) {
  const { data, error } = await supabase
    .from("legal_policy_acceptances")
    .select("terms_version,privacy_version,accepted_at")
    .eq("user_id", userId)
    .eq("terms_version", CURRENT_TERMS_VERSION)
    .eq("privacy_version", CURRENT_PRIVACY_VERSION)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function userHasCurrentLegalAcceptance(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  return hasCurrentLegalAcceptance(await readCurrentLegalAcceptance(supabase, userId));
}
