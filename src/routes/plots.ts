import { supabase } from "../db";
import { authPlayer } from "../middleware/authPlayer";

// ── GET /plots ────────────────────────────────────────────────────────────────
// All plots in the world plus, for this player, whether they own each one and
// whether it already has a house. Drives the plot button state in Unity.
export async function getPlots(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { data: plots, error } = await supabase
    .from("plot")
    .select("*")
    .order("plot_id");
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const { data: owned } = await supabase
    .from("playerplot")
    .select("plot_id")
    .eq("player_id", auth.player_id);
  const ownedSet = new Set((owned ?? []).map((o) => o.plot_id));

  const { data: built } = await supabase
    .from("playerproperty")
    .select("plot_id")
    .eq("player_id", auth.player_id)
    .eq("status", "owned")
    .not("plot_id", "is", null);
  const builtSet = new Set((built ?? []).map((b) => b.plot_id));

  const result = (plots ?? []).map((p) => ({
    plot_id: p.plot_id,
    name: p.name,
    land_price: Number(p.land_price),
    owned: ownedSet.has(p.plot_id),
    has_house: builtSet.has(p.plot_id),
  }));

  return Response.json(result);
}

// ── POST /player/me/plots/buy  { plot_id } ────────────────────────────────────
export async function buyPlot(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { plot_id } = (await req.json()) as { plot_id?: number };
  if (!plot_id)
    return Response.json({ error: "plot_id is required" }, { status: 400 });

  const { data: plot } = await supabase
    .from("plot")
    .select("*")
    .eq("plot_id", plot_id)
    .maybeSingle();
  if (!plot) return Response.json({ error: "Plot not found" }, { status: 404 });

  // Already owned?
  const { data: existing } = await supabase
    .from("playerplot")
    .select("player_plot_id")
    .eq("player_id", auth.player_id)
    .eq("plot_id", plot_id)
    .maybeSingle();
  if (existing)
    return Response.json({ error: "You already own this plot" }, { status: 409 });

  // Cash check
  const { data: player } = await supabase
    .from("player")
    .select("cash_balance, game_day")
    .eq("player_id", auth.player_id)
    .maybeSingle();
  if (!player) return Response.json({ error: "Player not found" }, { status: 404 });

  if (Number(player.cash_balance) < Number(plot.land_price))
    return Response.json({ error: "Not enough cash" }, { status: 400 });

  const newBalance = Number(player.cash_balance) - Number(plot.land_price);
  await supabase
    .from("player")
    .update({ cash_balance: newBalance })
    .eq("player_id", auth.player_id);

  const { error: ppErr } = await supabase
    .from("playerplot")
    .insert({ player_id: auth.player_id, plot_id });
  if (ppErr) {
    const status = (ppErr as { code?: string }).code === "23505" ? 409 : 500;
    return Response.json({ error: ppErr.message }, { status });
  }

  await supabase.from("transaction").insert({
    player_property_id: null,
    type: "buy",
    amount: plot.land_price,
    game_day: player.game_day,
  });

  return Response.json({ success: true, cash_balance: newBalance });
}
