import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminAuthApi, AdminDeps, AdminStore, Profile } from "./users";

/** Supabase-backed implementations of the admin ports (service role; server only). */
export function createAdminAuthApi(): AdminAuthApi {
  const auth = () => createAdminClient().auth.admin;
  const fail = (e: { message: string; code?: string; status?: number }) => Object.assign(new Error(e.message), { code: e.code, status: e.status });
  return {
    async createUser({ email, password, fullName }) {
      const { data, error } = await auth().createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
      if (error || !data.user) throw fail(error ?? { message: "No user returned." });
      return { id: data.user.id };
    },
    async deleteUser(id) {
      const { error } = await auth().deleteUser(id);
      if (error) throw fail(error);
    },
    async setPassword(id, password) {
      const { error } = await auth().updateUserById(id, { password });
      if (error) throw fail(error);
    },
  };
}

export function createAdminStore(): AdminStore {
  const db = () => createAdminClient();
  return {
    async getProfile(id) {
      const { data, error } = await db().from("profiles").select("id, email, full_name, role").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as Profile | null) ?? null;
    },
    async saveProfile(p) {
      // The sign-up trigger normally created the row already; upsert so the role and name are set either way.
      const { error } = await db().from("profiles").upsert(p, { onConflict: "id" });
      if (error) throw new Error(error.message);
    },
    async setRole(id, role) {
      const { error } = await db().from("profiles").update({ role }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    async countAdmins() {
      const { count, error } = await db().from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin");
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
    async logAdmin(e) {
      const { error } = await db().from("admin_log").insert({
        actor_id: e.actorId, action: e.action, target_email: e.targetEmail, outcome: e.outcome, message: e.message.slice(0, 1000),
      });
      if (error) {
        console.error(JSON.stringify({ level: "error", event: "admin_log_write_failed", action: e.action, message: error.message }));
        return `The action ran but could not be logged: ${error.message}`;
      }
      return null;
    },
  };
}

export const adminDeps = (): AdminDeps => ({ auth: createAdminAuthApi(), store: createAdminStore() });
