import { supabase } from "../db";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

export async function signup(req: Request): Promise<Response> {
  const { username, password, name, gender } = (await req.json()) as {
    username?: string;
    password?: string;
    name?: string;
    gender?: string;
  };

  if (!username || !password || !name || !gender) {
    return Response.json({ error: "All fields are required" }, { status: 400 });
  }

  // Emails are the login identifier: store them canonically (trimmed, lowercased)
  // so a row is never duplicated by case and stored values stay clean.
  const email = username.trim().toLowerCase();

  // Check if the email is already registered (case-insensitive)
  const { data: existing } = await supabase
    .from("player")
    .select("player_id")
    .ilike("username", email)
    .maybeSingle();

  if (existing) {
    return Response.json({ error: "Email already registered" }, { status: 409 });
  }

  const password_hash = await bcrypt.hash(password, 10);

  const { data, error } = await supabase
    .from("player")
    .insert({ username: email, password_hash, name, gender, cash_balance: 100000 })
    .select()
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });

  const token = jwt.sign({ player_id: data.player_id }, process.env.JWT_SECRET!, {
    expiresIn: "30d",
  });

  return Response.json({
    token,
    player: {
      player_id: data.player_id,
      name: data.name,
      gender: data.gender,
      cash_balance: data.cash_balance,
      net_worth: data.net_worth,
      game_day: data.game_day,
    },
  });
}

export async function checkUsername(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const email = (url.searchParams.get("username") ?? "").trim().toLowerCase();
  if (!email)
    return Response.json({ error: "username is required" }, { status: 400 });
  const { data } = await supabase
    .from("player")
    .select("player_id")
    .ilike("username", email)
    .maybeSingle();
  return Response.json({ available: !data });
}

export async function login(req: Request): Promise<Response> {
  const { username, password } = (await req.json()) as {
    username?: string;
    password?: string;
  };

  if (!username || !password) {
    return Response.json(
      { error: "Email and password are required" },
      { status: 400 }
    );
  }

  const email = username.trim().toLowerCase();

  const { data: player } = await supabase
    .from("player")
    .select("*")
    .ilike("username", email)
    .maybeSingle();

  if (!player) {
    return Response.json(
      { error: "Invalid email or password" },
      { status: 401 }
    );
  }

  const valid = await bcrypt.compare(password, player.password_hash);

  if (!valid) {
    return Response.json(
      { error: "Invalid email or password" },
      { status: 401 }
    );
  }

  const token = jwt.sign({ player_id: player.player_id }, process.env.JWT_SECRET!, {
    expiresIn: "30d",
  });

  return Response.json({
    token,
    player: {
      player_id: player.player_id,
      name: player.name,
      gender: player.gender,
      cash_balance: player.cash_balance,
      net_worth: player.net_worth,
      game_day: player.game_day,
    },
  });
}
