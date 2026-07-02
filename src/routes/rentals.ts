import { supabase } from "../db";
import { authPlayer } from "../middleware/authPlayer";

// ── Rent tuning (see estate_builder_backend_plan.md → Renting & Build System) ──
const RENT_PERIOD_SECONDS = 60; // one full (base_rent × tenants) payout per minute
const RENT_MAX_ACCRUAL_SECONDS = 3600; // cap accrual at 60 min so offline players don't bank infinite cash
const APPLICANT_SAMPLE = 5; // how many random applicants the Rent panel offers

type OwnedHouse = {
  player_property_id: number;
  player_id: number;
  plot_id: number | null;
  status: string;
  build_complete_at: string | null;
  last_rent_collected_at: string | null;
  property: { base_rent: number; renters: number; name: string; image_ref: string } | null;
  playerpropertytenant: { tenant_id: number; tenant: { tenant_id: number; name: string } | null }[];
};

/** Loads one owned house (with its catalog row + seated tenants), scoped to the player. */
async function loadHouse(
  playerPropertyId: number,
  playerId: number
): Promise<OwnedHouse | null> {
  const { data } = await supabase
    .from("playerproperty")
    .select("*, property(*), playerpropertytenant(*, tenant(*))")
    .eq("player_property_id", playerPropertyId)
    .eq("player_id", playerId)
    .maybeSingle();
  return (data as OwnedHouse) ?? null;
}

/** Pure calc: build status + how much rent is collectible right now. */
function rentInfo(house: OwnedHouse) {
  const now = Date.now();
  const buildMs = house.build_complete_at
    ? new Date(house.build_complete_at).getTime()
    : now;
  const isBuilt = now >= buildMs;
  const secondsUntilBuilt = isBuilt ? 0 : Math.ceil((buildMs - now) / 1000);

  const tenants = house.playerpropertytenant?.length ?? 0;
  const capacity = house.property?.renters ?? 0;
  const baseRent = Number(house.property?.base_rent ?? 0);

  let collectible = 0;
  if (isBuilt && tenants > 0) {
    const lastMs = house.last_rent_collected_at
      ? new Date(house.last_rent_collected_at).getTime()
      : buildMs;
    const fromMs = Math.max(lastMs, buildMs);
    const elapsedSec = Math.min((now - fromMs) / 1000, RENT_MAX_ACCRUAL_SECONDS);
    collectible = Math.floor(baseRent * tenants * (elapsedSec / RENT_PERIOD_SECONDS));
  }

  return { isBuilt, secondsUntilBuilt, tenants, capacity, collectible };
}

/**
 * Pays out accrued rent and resets the accrual clock to now. Called before any
 * change to tenant count (accept/evict) so the per-tenant multiplier only ever
 * applies to the time each tenant was actually housed. Returns the new balance.
 */
async function settleRent(house: OwnedHouse, playerId: number) {
  const info = rentInfo(house);
  const nowIso = new Date().toISOString();

  await supabase
    .from("playerproperty")
    .update({ last_rent_collected_at: nowIso })
    .eq("player_property_id", house.player_property_id);

  const { data: player } = await supabase
    .from("player")
    .select("cash_balance, game_day")
    .eq("player_id", playerId)
    .maybeSingle();

  let cashBalance = player ? Number(player.cash_balance) : 0;

  if (info.collectible > 0 && player) {
    cashBalance += info.collectible;
    await supabase
      .from("player")
      .update({ cash_balance: cashBalance })
      .eq("player_id", playerId);
    await supabase.from("transaction").insert({
      player_property_id: house.player_property_id,
      type: "rent",
      amount: info.collectible,
      game_day: player.game_day,
    });
  }

  return { collected: info.collectible, cash_balance: cashBalance };
}

// ── GET /player/me/properties ────────────────────────────────────────────────
export async function getOwnedProperties(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { data, error } = await supabase
    .from("playerproperty")
    .select("*, property(*), playerpropertytenant(*, tenant(*))")
    .eq("player_id", auth.player_id)
    .eq("status", "owned");

  if (error) return Response.json({ error: error.message }, { status: 500 });

  const houses = (data as OwnedHouse[]).map((h) => {
    const info = rentInfo(h);
    return {
      player_property_id: h.player_property_id,
      plot_id: h.plot_id,
      name: h.property?.name ?? null,
      image_ref: h.property?.image_ref ?? null,
      base_rent: Number(h.property?.base_rent ?? 0),
      capacity: info.capacity,
      tenant_count: info.tenants,
      is_built: info.isBuilt,
      seconds_until_built: info.secondsUntilBuilt,
      collectible_rent: info.collectible,
      tenants: (h.playerpropertytenant ?? []).map((t) => ({
        tenant_id: t.tenant_id,
        name: t.tenant?.name ?? null,
      })),
    };
  });

  return Response.json(houses);
}

// ── GET /player/me/properties/:id/applicants ─────────────────────────────────
export async function getApplicants(req: Request, id: string): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const house = await loadHouse(parseInt(id), auth.player_id);
  if (!house) return Response.json({ error: "House not found" }, { status: 404 });

  const info = rentInfo(house);
  if (!info.isBuilt)
    return Response.json(
      { error: "House is still under construction", seconds_until_built: info.secondsUntilBuilt },
      { status: 400 }
    );
  if (info.tenants >= info.capacity)
    return Response.json({ error: "No vacant slots" }, { status: 400 });

  // Random sample of tenants not already living in THIS house.
  const occupied = new Set((house.playerpropertytenant ?? []).map((t) => t.tenant_id));
  const { data: pool } = await supabase.from("tenant").select("*");
  const available = (pool ?? []).filter((t) => !occupied.has(t.tenant_id));

  for (let i = available.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [available[i], available[j]] = [available[j]!, available[i]!];
  }

  return Response.json({
    free_slots: info.capacity - info.tenants,
    applicants: available.slice(0, APPLICANT_SAMPLE),
  });
}

// ── POST /player/me/properties/:id/accept  { tenant_id } ─────────────────────
export async function acceptTenant(req: Request, id: string): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { tenant_id } = (await req.json()) as { tenant_id?: number };
  if (!tenant_id)
    return Response.json({ error: "tenant_id is required" }, { status: 400 });

  const house = await loadHouse(parseInt(id), auth.player_id);
  if (!house) return Response.json({ error: "House not found" }, { status: 404 });

  const info = rentInfo(house);
  if (!info.isBuilt)
    return Response.json({ error: "House is still under construction" }, { status: 400 });
  if (info.tenants >= info.capacity)
    return Response.json({ error: "No vacant slots" }, { status: 400 });

  // Settle rent at the OLD tenant count before the new tenant starts earning.
  await settleRent(house, auth.player_id);

  const { error } = await supabase
    .from("playerpropertytenant")
    .insert({ player_property_id: house.player_property_id, tenant_id });

  if (error) {
    // 23505 = unique_violation → tenant already lives here
    const status = (error as { code?: string }).code === "23505" ? 409 : 500;
    return Response.json({ error: error.message }, { status });
  }

  return Response.json({ success: true, tenant_count: info.tenants + 1 });
}

// ── POST /player/me/properties/:id/evict  { tenant_id } ──────────────────────
export async function evictTenant(req: Request, id: string): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { tenant_id } = (await req.json()) as { tenant_id?: number };
  if (!tenant_id)
    return Response.json({ error: "tenant_id is required" }, { status: 400 });

  const house = await loadHouse(parseInt(id), auth.player_id);
  if (!house) return Response.json({ error: "House not found" }, { status: 404 });

  const livesHere = (house.playerpropertytenant ?? []).some(
    (t) => t.tenant_id === tenant_id
  );
  if (!livesHere)
    return Response.json({ error: "Tenant is not in this house" }, { status: 404 });

  // Pay out what this tenant earned up to now, then remove them.
  const settled = await settleRent(house, auth.player_id);

  const { error } = await supabase
    .from("playerpropertytenant")
    .delete()
    .eq("player_property_id", house.player_property_id)
    .eq("tenant_id", tenant_id);

  if (error) return Response.json({ error: error.message }, { status: 500 });

  return Response.json({
    success: true,
    tenant_count: (house.playerpropertytenant?.length ?? 1) - 1,
    collected: settled.collected,
    cash_balance: settled.cash_balance,
  });
}

// ── POST /player/me/properties/:id/collect ───────────────────────────────────
export async function collectRent(req: Request, id: string): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const house = await loadHouse(parseInt(id), auth.player_id);
  if (!house) return Response.json({ error: "House not found" }, { status: 404 });

  const settled = await settleRent(house, auth.player_id);
  return Response.json({
    collected: settled.collected,
    cash_balance: settled.cash_balance,
  });
}
