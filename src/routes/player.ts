import { supabase } from "../db";
import { authPlayer } from "../middleware/authPlayer";

export async function getMe(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { data, error } = await supabase
    .from("player")
    .select("player_id, name, gender, cash_balance, net_worth, game_day")
    .eq("player_id", auth.player_id)
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });

  return Response.json(data);
}

export async function updateMe(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const body = (await req.json()) as Record<string, unknown>;
  const allowed = ["cash_balance", "net_worth", "game_day"];
  const updates: Record<string, unknown> = {
    last_saved_at: new Date().toISOString(),
  };

  for (const key of allowed) {
    if (body[key] !== undefined) updates[key] = body[key];
  }

  const { error } = await supabase
    .from("player")
    .update(updates)
    .eq("player_id", auth.player_id);

  if (error) return Response.json({ error: error.message }, { status: 500 });

  return Response.json({ success: true });
}
