/**
 * The only way this app gets a swap transaction. Region is checked here, so a
 * blocked visitor never receives calldata from us.
 */
import { NextResponse } from "next/server";
import { regionOf } from "@/lib/base/geo";
import { isStock } from "@/lib/base/config";
import { checkQuote, quoteUrl, type QuoteReq } from "@/lib/base/quote";

export const dynamic = "force-dynamic";

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  if (regionOf(req).blocked) return reply({ error: "Live trading is not available in your region. Practice is open to everyone." }, 451);
  const p = new URL(req.url).searchParams;
  const side = p.get("side");
  const stock = p.get("stock") ?? "";
  const amount = p.get("amount") ?? "";
  const from = p.get("from") ?? "";
  if ((side !== "buy" && side !== "sell") || !isStock(stock) || !/^[1-9][0-9]{0,30}$/.test(amount) || !/^0x[0-9a-fA-F]{40}$/.test(from))
    return reply({ error: "Bad request." }, 400);
  const q: QuoteReq = { side, stock, amount: BigInt(amount), from };
  try {
    const r = await fetch(quoteUrl(q), { cache: "no-store", headers: { accept: "application/json" } });
    const body = await r.json();
    if (!r.ok) return reply({ error: `No route right now: ${String(body?.message ?? r.status).slice(0, 160)}` }, 502);
    return reply(checkQuote(body, q));
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : "Quote failed." }, 502);
  }
}
