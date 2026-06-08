import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Coins, ListChecks, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import type { QuizQuestion, Difficulty } from "../lib/types";
import {
  Button,
  Card,
  CardContent,
  Badge,
  Spinner,
  EmptyState,
  Select,
} from "../components/ui";
import { money } from "../lib/helpers";
import { useToast } from "../components/Toast";

const DIFFICULTY_VARIANT: Record<Difficulty, "success" | "warning" | "destructive"> = {
  easy: "success",
  medium: "warning",
  hard: "destructive",
};

export default function Quizzes() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [questions, setQuestions] = useState<QuizQuestion[] | null>(null);
  const [category, setCategory] = useState<string>("all");
  const [deleting, setDeleting] = useState<QuizQuestion | null>(null);
  const [busy, setBusy] = useState(false);

  function load() {
    api
      .getQuestions()
      .then(setQuestions)
      .catch((e) => notify(e.message, "error"));
  }
  useEffect(load, [notify]);

  const categories = useMemo(() => {
    if (!questions) return [];
    const map = new Map<string, string>();
    for (const q of questions) {
      const name = q.quizcategory?.name;
      if (name && q.category_id != null) map.set(String(q.category_id), name);
    }
    return [...map.entries()];
  }, [questions]);

  const filtered = useMemo(() => {
    if (!questions) return [];
    if (category === "all") return questions;
    return questions.filter((q) => String(q.category_id) === category);
  }, [questions, category]);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.deleteQuestion(deleting.question_id);
      notify("Question deleted", "success");
      setDeleting(null);
      load();
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (!questions) return <Spinner label="Loading quizzes…" />;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Quizzes
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {questions.length} question{questions.length === 1 ? "" : "s"} in the
            game
          </p>
        </div>
        <div className="flex items-center gap-3">
          {categories.length > 0 && (
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-44"
            >
              <option value="all">All categories</option>
              {categories.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          )}
          <Button onClick={() => navigate("/quizzes/new")}>
            <Plus />
            Add question
          </Button>
        </div>
      </header>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<ListChecks />}
          title="No questions yet"
          subtitle="Create your first quiz question to reward students with in-game cash."
          action={
            <Button onClick={() => navigate("/quizzes/new")}>
              <Plus />
              Add question
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {filtered.map((q) => (
            <Card key={q.question_id}>
              <CardContent className="p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      {q.quizcategory?.name && (
                        <Badge variant="outline">{q.quizcategory.name}</Badge>
                      )}
                      <Badge variant={DIFFICULTY_VARIANT[q.difficulty]}>
                        {q.difficulty}
                      </Badge>
                      <Badge variant="info">
                        {q.question_type === "true_false"
                          ? "True / False"
                          : "Multiple choice"}
                      </Badge>
                      {Number(q.reward_cash) > 0 && (
                        <Badge variant="secondary">
                          <Coins />
                          {money(q.reward_cash)}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm font-medium text-foreground">
                      {q.question_text}
                    </p>
                    <ul className="mt-3 flex flex-col gap-1.5">
                      {(q.quizoption ?? []).map((o, i) => (
                        <li
                          key={o.option_id ?? i}
                          className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm ${
                            o.is_correct
                              ? "bg-emerald-50 font-medium text-emerald-700"
                              : "bg-muted/50 text-muted-foreground"
                          }`}
                        >
                          {o.is_correct ? (
                            <Check className="size-3.5 shrink-0" />
                          ) : (
                            <span className="size-3.5 shrink-0 text-center leading-none">
                              ·
                            </span>
                          )}
                          {o.option_text}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => navigate(`/quizzes/${q.question_id}/edit`)}
                    >
                      <Pencil />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => setDeleting(q)}
                      aria-label="Delete question"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Delete confirm */}
      {deleting && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-5">
          <Card className="w-full max-w-md">
            <CardContent className="p-6">
              <h3 className="text-lg font-semibold text-foreground">
                Delete this question?
              </h3>
              <p className="mt-2 text-sm text-muted-foreground">
                "{deleting.question_text}"
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                This action cannot be undone.
              </p>
              <div className="mt-6 flex justify-end gap-3">
                <Button
                  variant="outline"
                  onClick={() => setDeleting(null)}
                  disabled={busy}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  onClick={confirmDelete}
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
