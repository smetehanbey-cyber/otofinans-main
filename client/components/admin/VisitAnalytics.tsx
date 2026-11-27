import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { getShowcaseToken, usePanelSession } from "@/lib/showcase-admin";

type Period = "day" | "month";
type Candle = {
  period_start: string;
  visitors: number;
  opening: number;
  highest: number;
  lowest: number;
  closing: number;
};

function dateLabel(date: string, period: Period, short = false) {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "UTC",
    day: period === "day" ? "numeric" : undefined,
    month: short ? "short" : "long",
    year: short ? undefined : "numeric",
  }).format(new Date(date + "T00:00:00Z"));
}

export default function VisitAnalytics() {
  const { user } = usePanelSession();
  const [period, setPeriod] = useState<Period>("day");
  const [selection, setSelection] = useState("");
  const report = useQuery({
    queryKey: ["site-visit-report", user?.id, period],
    enabled: Boolean(user),
    refetchInterval: 60_000,
    queryFn: async (): Promise<Candle[]> => {
      const { data, error } = await supabase.rpc("site_visit_report", {
        session_token: getShowcaseToken(),
        period_type: period,
      });
      if (error) throw error;
      return data;
    },
  });

  const rows = report.data ?? [];
  const current = rows.find((row) => row.period_start === selection) ?? rows[rows.length - 1];
  const ceiling = Math.max(2, Math.ceil(Math.max(0, ...rows.map((row) => row.highest)) / 2) * 2);
  const unit = period === "day" ? "saat" : "gün";

  return (
    <section className="p-4 text-slate-900 sm:p-7" aria-label="Ziyaretçi analizi">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">Tekil ziyaretçiler</h2>
          <p className="mt-1 text-sm text-slate-600">Türkiye saatiyle {period === "day" ? "son 30 gün" : "son 12 ay"}</p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 p-1" aria-label="Analiz dönemi" role="group">
          {(["day", "month"] as const).map((value) => (
            <button key={value} type="button" aria-pressed={value === period}
              onClick={() => { setPeriod(value); setSelection(""); }}
              className={"rounded-lg px-4 py-2 text-sm font-semibold " + (value === period ? "bg-blue-800 text-white" : "text-slate-600 hover:bg-slate-50")}>
              {value === "day" ? "Günlük" : "Aylık"}
            </button>
          ))}
        </div>
      </header>
      {report.isError ? (
        <p role="alert" className="mt-6 text-sm text-red-700">Analiz yüklenemedi.{" "}
          <button onClick={() => report.refetch()} className="underline">Tekrar dene</button>
        </p>
      ) : !current ? (
        <p role="status" className="mt-6 text-sm">{report.isPending ? "Analiz yükleniyor…" : "Bu dönem için veri bulunmuyor."}</p>
      ) : (
        <>
          <div className="mt-6 border-t border-slate-200 pt-5" aria-live="polite">
            <p className="text-sm font-semibold text-blue-800">{dateLabel(current.period_start, period)}</p>
            <p className="mt-1"><strong className="text-3xl tabular-nums">{current.visitors.toLocaleString("tr-TR")}</strong> tekil IP</p>
          </div>
          <div className="mt-6 flex gap-2" role="group" aria-label="Ziyaretçi mum grafiği">
            <div className="flex h-44 flex-col justify-between text-right text-xs text-slate-500" aria-hidden="true">
              <span>{ceiling}</span><span>{ceiling / 2}</span><span>0</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative flex h-44 border-y border-slate-200">
                <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-200" />
                {rows.map((row) => {
                  const label = dateLabel(row.period_start, period) + " · " + row.visitors + " tekil IP";
                  return (
                    <button type="button" key={row.period_start} title={label} aria-label={label}
                      aria-pressed={current.period_start === row.period_start} onClick={() => setSelection(row.period_start)}
                      className={"relative flex-1 !min-w-0 !p-0 focus-visible:z-10 focus-visible:outline-blue-700 " + (current.period_start === row.period_start ? "bg-blue-50/60" : "hover:bg-slate-50")}>
                      <span className="absolute left-1/2 w-px -translate-x-1/2 bg-blue-800" style={{
                        bottom: (row.lowest / ceiling) * 100 + "%",
                        height: ((row.highest - row.lowest) / ceiling) * 100 + "%",
                      }} />
                      <span className="absolute left-1/2 w-2/3 max-w-5 -translate-x-1/2 rounded-sm bg-blue-600" style={{
                        bottom: (Math.min(row.opening, row.closing) / ceiling) * 100 + "%",
                        height: "max(3px, " + ((Math.abs(row.closing - row.opening) / ceiling) * 100) + "%)",
                      }} />
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 flex justify-between text-xs text-slate-500">
                <span>{dateLabel(rows[0].period_start, period, true)}</span>
                {rows.length > 1 && <span>{dateLabel(rows[rows.length - 1].period_start, period, true)}</span>}
              </div>
            </div>
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-sm sm:grid-cols-4">
            {([["İlk " + unit, current.opening], ["Son " + unit, current.closing], ["En düşük", current.lowest], ["En yüksek", current.highest]] as const).map(([label, value]) => (
              <div key={label}><dt className="text-slate-600">{label}</dt><dd className="font-bold text-blue-900">{value.toLocaleString("tr-TR")}</dd></div>
            ))}
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-slate-600">
            Her IP {period === "day" ? "gün" : "ay"} içinde ilk ziyaretinde sayılır. Mumun gövdesi ilk ve son {unit} içinde gelen yeni IP sayılarını, fitili en düşük ve en yüksek sayıları gösterir.
          </p>
        </>
      )}
    </section>
  );
}
