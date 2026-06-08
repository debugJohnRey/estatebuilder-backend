import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search, Users } from "lucide-react";
import { api } from "../lib/api";
import type { Player } from "../lib/types";
import {
  Card,
  CardContent,
  Input,
  Spinner,
  EmptyState,
} from "../components/ui";
import { money, avatarFor, accuracy, initials } from "../lib/helpers";
import { useToast } from "../components/Toast";

export default function Players() {
  const { notify } = useToast();
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    api
      .getPlayers()
      .then(setPlayers)
      .catch((e) => notify(e.message, "error"));
  }, [notify]);

  const filtered = useMemo(() => {
    if (!players) return [];
    const q = query.trim().toLowerCase();
    if (!q) return players;
    return players.filter(
      (p) =>
        (p.name ?? "").toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q)
    );
  }, [players, query]);

  if (!players) return <Spinner label="Loading players…" />;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Players
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {players.length} student{players.length === 1 ? "" : "s"} playing
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by name…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9"
          />
        </div>
      </header>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title={query ? "No matches" : "No players yet"}
          subtitle={
            query
              ? "Try a different name or username."
              : "Players will show up here once students sign up in the game."
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => {
            const av = avatarFor(p.player_id);
            const acc = accuracy(p.quizattempt);
            return (
              <Link key={p.player_id} to={`/players/${p.player_id}`}>
                <Card className="h-full transition-colors hover:border-foreground/20 hover:bg-accent/40">
                  <CardContent className="p-5">
                    <div className="mb-4 flex items-center gap-3">
                      <div
                        className={`flex size-10 items-center justify-center rounded-full text-sm font-semibold ${av.bg}`}
                      >
                        {initials(p.name, p.username)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {p.name || p.username}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          @{p.username}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <MiniStat label="Cash" value={money(p.cash_balance)} />
                      <MiniStat label="Net Worth" value={money(p.net_worth)} />
                      <MiniStat
                        label="Properties"
                        value={(p.playerproperty?.length ?? 0).toString()}
                      />
                      <MiniStat
                        label="Accuracy"
                        value={acc === null ? "—" : `${acc}%`}
                      />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium text-foreground">{value}</p>
    </div>
  );
}
