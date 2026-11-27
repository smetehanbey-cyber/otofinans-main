import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";

export type PanelUser = { id: number; name: string; is_admin: boolean };
const sessionKey = "otofinans.panel-session";
const queryKey = ["panel-session-user"] as const;
let memoryToken: string | null = null;
// Older installations can authenticate panel users before the showcase migration.
// Keep this identity in memory only, as in the original PIN login.
let legacyUserId: number | null = null;

export function getShowcaseToken() {
  try {
    return sessionStorage.getItem(sessionKey) ?? memoryToken;
  } catch {
    return memoryToken;
  }
}

function remember(token: string | null) {
  memoryToken = token;
  try {
    if (token) sessionStorage.setItem(sessionKey, token);
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // Navigation within this page still works if browser storage is unavailable.
  }
}

async function sessionUser(token: string): Promise<PanelUser | null> {
  const { data, error } = await supabase.rpc("showcase_session_user", {
    session_token: token,
  }).maybeSingle();
  if (error) throw error;
  return data as PanelUser | null;
}

async function legacyUser(column: "pin" | "id", value: string | number): Promise<PanelUser | null> {
  const { data, error } = await supabase.from("authorized_persons")
    .select("id, name, is_admin, role")
    .eq(column, value)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.role?.startsWith("disabled")) return null;
  return { id: data.id, name: data.name, is_admin: data.is_admin === true };
}

export function usePanelSession() {
  const cache = useQueryClient();
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const token = getShowcaseToken();
      if (!token) {
        const id = legacyUserId;
        if (id === null) return null;
        const user = await legacyUser("id", id);
        if (!user && legacyUserId === id) legacyUserId = null;
        return user;
      }
      const user = await sessionUser(token);
      if (!user && token === getShowcaseToken()) remember(null);
      return user;
    },
    retry: 1,
  });

  async function login(pin: string) {
    let token: string | null = null;
    let user: PanelUser | null;
    try {
      const result = await supabase.rpc("open_showcase_session", { staff_pin: pin });
      if (result.error) throw result.error;
      token = result.data;
      if (!token) throw new Error("Oturum oluşturulamadı.");
      user = await sessionUser(token);
    } catch (error) {
      // PostgREST reports an unavailable RPC with PGRST202. A rejected login
      // or a network error must never switch authentication paths.
      if (error?.code !== "PGRST202") throw error;
      if (token) await supabase.rpc("close_showcase_session", { session_token: token });
      token = null;
      user = await legacyUser("pin", pin);
    }
    if (!user) throw Object.assign(new Error("PIN geçersiz veya hesap pasif."), { code: "42501" });
    await cache.cancelQueries({ queryKey });
    legacyUserId = token ? null : user.id;
    remember(token);
    cache.setQueryData(queryKey, user);
  }

  async function logout() {
    const token = getShowcaseToken();
    legacyUserId = null;
    remember(null);
    await cache.cancelQueries({ queryKey });
    cache.setQueryData(queryKey, null);
    if (token) await supabase.rpc("close_showcase_session", { session_token: token });
  }

  return { user: query.data, checking: query.isPending, login, logout };
}
