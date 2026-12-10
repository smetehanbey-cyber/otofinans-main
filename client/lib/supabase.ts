import { createClient } from "@supabase/supabase-js";

import { supabaseUrl, supabaseKey } from "@shared/supabase-public";

export const supabase = createClient(supabaseUrl, supabaseKey);

// Initialize anonymous session
supabase.auth.signInAnonymously().catch((err) => {
  console.log("Anonymous sign-in (may already be signed in):", err.message);
});

export interface CustomerNote {
  id?: string;
  text: string;
  timestamp: string;
  author: string;
}

export interface Customer {
  id: number;
  name: string;
  tc: string;
  phone: string;
  message: string;
  created_at: string;
  updated_at: string;
  status: "active" | "archived";
  process: "Beklemede" | "Aracını Buluyor" | "Onaylandı" | "Kredi Onayda" | "Kullandırıldı" | "Red/İade" | "Yeni Müşteri";
  added_by?: string;
  notes?: CustomerNote[];
}
