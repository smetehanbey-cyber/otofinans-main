import type { Request, Response } from "express";
import { currencies, nextMarketRefresh, parseMarketQuotes } from "../../shared/market-quotes";
import { supabaseUrl, supabaseKey } from "../../shared/supabase-public";

export async function handleMarketData(_req: Request, res: Response) {
  try {
    const response = await fetch(
      supabaseUrl + "/rest/v1/daily_market_quotes?select=quotes",
      { headers: { apikey: supabaseKey }, signal: AbortSignal.timeout(6000) },
    );
    if (!response.ok) throw new Error("Market snapshot unavailable");
    const [snapshot] = await response.json();
    const quotes = parseMarketQuotes(snapshot?.quotes);
    const rates = currencies.flatMap(({ symbol, name }, index) => {
      const quote = quotes[symbol];
      return quote ? [{ id: index + 1, symbol, name, ...quote }] : [];
    });
    if (!rates.length) throw new Error("Empty market snapshot");
    const seconds = Math.floor(nextMarketRefresh() / 1000);
    res.set("Cache-Control", `public, max-age=${seconds}, s-maxage=${seconds}`);
    res.set("X-Market-Date", snapshot.quotes.USD.Date);
    res.json(rates);
  } catch {
    res.set("Cache-Control", "no-store").status(503).json({ error: "Market data unavailable" });
  }
}
