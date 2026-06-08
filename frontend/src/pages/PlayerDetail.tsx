import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Building,
  Check,
  CircleCheck,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { api } from "../lib/api";
import type { Player } from "../lib/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Spinner,
  EmptyState,
} from "../components/ui";
import { money, prettyDate, avatarFor, accuracy, initials } from "../lib/helpers";
import { useToast } from "../components/Toast";

export default function PlayerDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [player, setPlayer] = useState<Player | null>(null);
  const [error, setError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    api
      .getPlayer(Number(id))
      .then(setPlayer)
      .catch((e) => {
        setError(true);
        notify(e.message, "error");
      });
  }, [id, notify]);

  async function handleDelete() {
    if (!player) return;
    setBusy(true);
    try {
      await api.deletePlayer(player.player_id);
      notify("Player deleted", "success");
      navigate("/players");
    } catch (e) {
      notify((e as Error).message, "error");
      setBusy(false);
    }
  }

  if (error)
    return (
      <EmptyState
        icon={<X />}
        title="Player not found"
        subtitle="This player may have been removed."
        action={
          <Link
            to="/players"
            className="inline-flex items-center gap-1 text-sm font-medium text-foreground hover:underline"
          >
            <ArrowLeft className="size-4" />
            Back to players
          </Link>
        }
      />
    );

  if (!player) return <Spinner label="Loading profile…" />;

  const av = avatarFor(player.player_id);
  const properties = player.playerproperty ?? [];
  const attempts = player.quizattempt ?? [];
  const acc = accuracy(attempts);
  const correct = attempts.filter((a) => a.is_correct).length;

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/players"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        All players
      </Link>

      {/* Header card */}
      <Card>
        <CardContent className="p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div
              className={`flex size-16 shrink-0 items-center justify-center rounded-full text-xl font-semibold ${av.bg}`}
            >
              {initials(player.name, player.username)}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                {player.name || player.username}
              </h1>
              <p className="text-sm text-muted-foreground">
                @{player.username}
                {player.gender ? ` · ${player.gender}` : ""}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Joined {prettyDate(player.created_at)} · Day {player.game_day}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmDelete(true)}
              className="shrink-0 text-muted-foreground hover:text-destructive"
            >
              <Trash2 />
              Delete player
            </Button>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <BigStat icon={Wallet} label="Cash" value={money(player.cash_balance)} />
            <BigStat
              icon={TrendingUp}
              label="Net Worth"
              value={money(player.net_worth)}
            />
            <BigStat
              icon={Target}
              label="Quiz Accuracy"
              value={acc === null ? "—" : `${acc}%`}
            />
            <BigStat
              icon={CircleCheck}
              label="Correct Answers"
              value={`${correct}/${attempts.length}`}
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Properties */}
        <Card>
          <CardHeader>
            <CardTitle>Properties ({properties.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {properties.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Hasn't bought anything yet.
              </p>
            ) : (
              <ul className="divide-y">
                {properties.map((pp, i) => (
                  <li
                    key={pp.player_property_id ?? i}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
                        <Building className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {pp.property?.name ?? `Property #${pp.property_id}`}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Bought for {money(pp.purchase_price)}
                        </p>
                      </div>
                    </div>
                    <Badge variant={pp.status === "owned" ? "success" : "secondary"}>
                      {pp.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Quiz history */}
        <Card>
          <CardHeader>
            <CardTitle>Quiz History ({attempts.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {attempts.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No quiz attempts yet.
              </p>
            ) : (
              <ul className="flex max-h-96 flex-col divide-y overflow-auto">
                {attempts.map((a, i) => (
                  <li
                    key={a.attempt_id ?? i}
                    className="flex items-center gap-3 py-3 first:pt-0"
                  >
                    {a.is_correct ? (
                      <Check className="size-4 shrink-0 text-emerald-600" />
                    ) : (
                      <X className="size-4 shrink-0 text-rose-600" />
                    )}
                    <p className="min-w-0 flex-1 truncate text-sm text-foreground">
                      {a.quizquestion?.question_text ?? "Quiz question"}
                    </p>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      Day {a.game_day}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Delete confirm */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-5">
          <Card className="w-full max-w-md">
            <CardContent className="p-6">
              <h3 className="text-lg font-semibold text-foreground">
                Delete this player?
              </h3>
              <p className="mt-2 text-sm text-muted-foreground">
                {player.name || player.username} (@{player.username})
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                This permanently removes the player along with their properties
                and quiz history. This action cannot be undone.
              </p>
              <div className="mt-6 flex justify-end gap-3">
                <Button
                  variant="outline"
                  onClick={() => setConfirmDelete(false)}
                  disabled={busy}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleDelete}
                  disabled={busy}
                >
                  {busy ? "Deleting…" : "Delete"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function BigStat({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border bg-muted/30 p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Icon className="size-4" />
        <p className="text-xs font-medium">{label}</p>
      </div>
      <p className="mt-2 text-lg font-semibold text-foreground">{value}</p>
    </div>
  );
}
