import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/lib/supabase";

const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" });
let recordedDay = "";
let pending = false;

async function recordVisit() {
  const day = localDate.format(new Date());
  if (document.visibilityState !== "visible" || pending || day === recordedDay) return;
  pending = true;
  try {
    const { error } = await supabase.rpc("record_site_visit");
    if (!error) recordedDay = day;
  } finally {
    pending = false;
  }
}

export default function VisitTracker() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname.toLowerCase().replace(/\/+$/, "") === "/admin" ||
        !["otofinansglobal.com", "www.otofinansglobal.com"].includes(location.hostname)) return;
    void recordVisit();
    document.addEventListener("visibilitychange", recordVisit);
    window.addEventListener("online", recordVisit);
    window.addEventListener("pageshow", recordVisit);
    return () => {
      document.removeEventListener("visibilitychange", recordVisit);
      window.removeEventListener("online", recordVisit);
      window.removeEventListener("pageshow", recordVisit);
    };
  }, [pathname]);
  return null;
}
