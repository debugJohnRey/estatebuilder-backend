import { supabase } from "../db";
import { authPlayer } from "../middleware/authPlayer";

export async function getProperties(_req: Request): Promise<Response> {
  const { data, error } = await supabase.from("property").select("*");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function buyProperty(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { property_id, plot_id } = (await req.json()) as {
    property_id?: number;
    plot_id?: number;
  };
  if (!property_id)
    return Response.json({ error: "property_id is required" }, { status: 400 });
  if (!plot_id)
    return Response.json({ error: "plot_id is required" }, { status: 400 });

  // Get property price
  const { data: property } = await supabase
    .from("property")
    .select("*")
    .eq("property_id", property_id)
    .maybeSingle();

  if (!property)
    return Response.json({ error: "Property not found" }, { status: 404 });

  // The player must own the plot, and it must be empty, before building.
  const { data: ownsPlot } = await supabase
    .from("playerplot")
    .select("player_plot_id")
    .eq("player_id", auth.player_id)
    .eq("plot_id", plot_id)
    .maybeSingle();
  if (!ownsPlot)
    return Response.json({ error: "You don't own this plot" }, { status: 403 });

  const { data: occupied } = await supabase
    .from("playerproperty")
    .select("player_property_id")
    .eq("player_id", auth.player_id)
    .eq("plot_id", plot_id)
    .eq("status", "owned")
    .maybeSingle();
  if (occupied)
    return Response.json({ error: "This plot already has a house" }, { status: 409 });

  // Get player cash
  const { data: player } = await supabase
    .from("player")
    .select("cash_balance, game_day")
    .eq("player_id", auth.player_id)
    .maybeSingle();

  if (!player)
    return Response.json({ error: "Player not found" }, { status: 404 });

  if (player.cash_balance < property.base_price) {
    return Response.json({ error: "Not enough cash" }, { status: 400 });
  }

  // Deduct cash
  await supabase
    .from("player")
    .update({ cash_balance: player.cash_balance - property.base_price })
    .eq("player_id", auth.player_id);

  // Insert PlayerProperty — stamp the real-time build timer (absolute timestamp,
  // so the countdown survives app restarts). Rent only accrues once built.
  const buildCompleteAt = new Date(
    Date.now() + (property.build_time_seconds ?? 0) * 1000
  ).toISOString();

  const { data: playerProperty, error: ppError } = await supabase
    .from("playerproperty")
    .insert({
      player_id: auth.player_id,
      property_id,
      plot_id,
      purchase_price: property.base_price,
      current_value: property.base_price,
      status: "owned",
      game_day_purchased: player.game_day,
      build_complete_at: buildCompleteAt,
      last_rent_collected_at: buildCompleteAt,
    })
    .select()
    .single();

  if (ppError)
    return Response.json({ error: ppError.message }, { status: 500 });

  // Log transaction
  await supabase.from("transaction").insert({
    player_property_id: playerProperty.player_property_id,
    type: "buy",
    amount: property.base_price,
    game_day: player.game_day,
  });

  return Response.json({
    success: true,
    player_property_id: playerProperty.player_property_id,
  });
}
