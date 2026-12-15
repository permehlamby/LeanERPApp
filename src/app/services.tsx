import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createCoreClient } from "../core/client";
import { createReads, type CoreCall, type Reads } from "../core/reads";
import { createAccountWrites, createOrganisationWrites, createClearingWrites, createReversalWrites, permissionsOf, type AccountWrites, type OrganisationWrites, type ClearingWrites, type ReversalWrites } from "../core/writes";
import { createJournalRepo, type JournalRepo } from "../journal/journal-repo";
import { createSupabaseJournalStore } from "../journal/supabase-store";
import type { JournalStore } from "../journal/post";
import { supabase } from "../supabase";

export interface Services {
  call: CoreCall;
  reads: Reads;
  accountWrites: AccountWrites;
  organisationWrites: OrganisationWrites;
  clearingWrites: ClearingWrites;
  reversalWrites: ReversalWrites;
  /** Permissions in the token of the signed-in user (read from the token; the core decides on every call). */
  permissions: () => Promise<string[]>;
  repo: JournalRepo;
  store: JournalStore;
  userEmail: string;
}

const Ctx = createContext<Services | null>(null);
export const useServices = (): Services => {
  const s = useContext(Ctx);
  if (!s) throw new Error("No services: render inside ServicesProvider");
  return s;
};

/** Wires the core client to the signed-in user's token: the core audits the person who posts, not the app. */
export function ServicesProvider({ userEmail, children }: { userEmail: string; children: ReactNode }) {
  const value = useMemo<Services>(() => {
    const call = createCoreClient({
      baseUrl: import.meta.env.VITE_CORE_API_URL,
      getToken: async () => {
        const { data } = await supabase.auth.getSession();
        if (!data.session) throw new Error("Not signed in");
        return data.session.access_token;
      },
    }) as CoreCall;
    return { call, reads: createReads(call), accountWrites: createAccountWrites(call), organisationWrites: createOrganisationWrites(call), clearingWrites: createClearingWrites(call), reversalWrites: createReversalWrites(call), permissions: async () => permissionsOf((await supabase.auth.getSession()).data.session?.access_token), repo: createJournalRepo(supabase), store: createSupabaseJournalStore(supabase), userEmail };
  }, [userEmail]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
