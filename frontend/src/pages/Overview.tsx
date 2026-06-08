import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Building,
  ListChecks,
  Plus,
  Target,
  Users,
  type LucideIcon,
} from "lucide-react";
import { api } from "../lib/api";
import type { Player, QuizQuestion } from "../lib/types";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Spinner,
} from "../components/ui";
import { money, accuracy, initials } from "../lib/helpers";
import { useToast } from "../components/Toast";

export default function Overview() {
  const { notify } = useToast();
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[] | null>(null);

  useEffect(() => {
    Promise.all([api.getPlayers(), api.getQuestions()])
      .then(([p, q]) => {
        setPlayers(p);
        setQuestions(q);
      })
      .catch((e) => notify(e.message, "error"));
  }, [notify]);

  if (!players || !questions) return <Spinner label="Loading dashboard…" />;

  const allAttempts = players.flatMap((p) => p.quizattempt ?? []);
  const classAccuracy = accuracy(allAttempts);
  const totalProperties = players.reduce(
    (sum, p) => sum + (p.playerproperty?.length ?? 0),
    0
  );

  const stats: { icon: LucideIcon; label: string; value: string }[] = [
    { icon: Users, label: "Players", value: players.length.toString() },
    {
      icon: ListChecks,
      label: "Quiz Questions",
      value: questions.length.toString(),
    },
    {
      icon: Target,
      label: "Class Accuracy",
      value: classAccuracy === null ? "—" : `${classAccuracy}%`,
    },
    {
      icon: Building,
      label: "Properties Owned",
      value: totalProperties.toString(),
    },
  ];

  const leaders = [...players]
    .sort((a, b) => Number(b.net_worth) - Number(a.net_worth))
    .slice(0, 5);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Overview
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          A snapshot of class activity and progress.
        </p>
      </header>

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-muted-foreground">
                  {s.label}
                </p>
                <s.icon className="size-4 text-muted-foreground" />
              </div>
              <p className="mt-2 text-2xl font-semibold text-foreground">
                {s.value}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Leaderboard */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Top Builders</CardTitle>
            <Link
              to="/players"
              className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              View all
              <ArrowRight className="size-4" />
            </Link>
          </CardHeader>
          <CardContent>
            {leaders.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No players yet.
              </p>
            ) : (
              <ul className="divide-y">
                {leaders.map((p, i) => (
                  <li key={p.player_id}>
                    <Link
                      to={`/players/${p.player_id}`}
                      className="-mx-2 flex items-center gap-3 rounded-md px-2 py-3 transition-colors hover:bg-accent"
                    >
                      <span className="w-5 text-center text-sm font-medium text-muted-foreground">
                        {i + 1}
                      </span>
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
                        {initials(p.name, p.username)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">
                          {p.name || p.username}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          @{p.username}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-foreground">
                        {money(p.net_worth)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Quick actions */}
        <Card>
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Link to="/quizzes/new">
              <Button className="w-full justify-start">
                <Plus />
                Add a question
              </Button>
            </Link>
            <Link to="/quizzes">
              <Button variant="outline" className="w-full justify-start">
                <ListChecks />
                Manage quizzes
              </Button>
            </Link>
            <Link to="/players">
              <Button variant="outline" className="w-full justify-start">
                <Users />
                View players
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
