import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Plus, X } from "lucide-react";
import { api } from "../lib/api";
import type {
  Difficulty,
  QuestionType,
  QuizCategory,
  QuestionPayload,
} from "../lib/types";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
  Textarea,
  Spinner,
} from "../components/ui";
import { cn } from "@/lib/utils";
import { useToast } from "../components/Toast";

interface OptionRow {
  option_text: string;
  is_correct: boolean;
}

const BLANK_MC: OptionRow[] = [
  { option_text: "", is_correct: true },
  { option_text: "", is_correct: false },
];
const TRUE_FALSE: OptionRow[] = [
  { option_text: "True", is_correct: true },
  { option_text: "False", is_correct: false },
];

export default function QuestionForm() {
  const { id } = useParams();
  const isEdit = !!id;
  const navigate = useNavigate();
  const { notify } = useToast();

  const [categories, setCategories] = useState<QuizCategory[]>([]);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);

  const [categoryId, setCategoryId] = useState<string>("");
  const [type, setType] = useState<QuestionType>("multiple_choice");
  const [text, setText] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [reward, setReward] = useState("0");
  const [explanation, setExplanation] = useState("");
  const [options, setOptions] = useState<OptionRow[]>(BLANK_MC);

  useEffect(() => {
    api
      .getCategories()
      .then(setCategories)
      .catch((e) => notify(e.message, "error"));

    if (isEdit) {
      api
        .getQuestions()
        .then((all) => {
          const q = all.find((x) => x.question_id === Number(id));
          if (!q) {
            notify("Question not found", "error");
            navigate("/quizzes");
            return;
          }
          setCategoryId(q.category_id != null ? String(q.category_id) : "");
          setType(q.question_type);
          setText(q.question_text);
          setDifficulty(q.difficulty);
          setReward(String(q.reward_cash ?? 0));
          setExplanation(q.explanation ?? "");
          const opts = (q.quizoption ?? []).map((o) => ({
            option_text: o.option_text,
            is_correct: o.is_correct,
          }));
          setOptions(opts.length ? opts : BLANK_MC);
        })
        .catch((e) => notify(e.message, "error"))
        .finally(() => setLoading(false));
    }
  }, [id, isEdit, navigate, notify]);

  function changeType(next: QuestionType) {
    setType(next);
    setOptions(next === "true_false" ? TRUE_FALSE : BLANK_MC);
  }

  function setCorrect(index: number) {
    setOptions((opts) =>
      opts.map((o, i) => ({ ...o, is_correct: i === index }))
    );
  }
  function setOptionText(index: number, value: string) {
    setOptions((opts) =>
      opts.map((o, i) => (i === index ? { ...o, option_text: value } : o))
    );
  }
  function addOption() {
    setOptions((opts) => [...opts, { option_text: "", is_correct: false }]);
  }
  function removeOption(index: number) {
    setOptions((opts) => {
      const next = opts.filter((_, i) => i !== index);
      if (!next.some((o) => o.is_correct) && next[0]) next[0].is_correct = true;
      return [...next];
    });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();

    const cleanOptions = options
      .map((o) => ({ ...o, option_text: o.option_text.trim() }))
      .filter((o) => o.option_text !== "");

    if (!text.trim()) return notify("Please write a question.", "error");
    if (cleanOptions.length < 2)
      return notify("Add at least two answer options.", "error");
    if (!cleanOptions.some((o) => o.is_correct))
      return notify("Mark which answer is correct.", "error");

    const payload: QuestionPayload = {
      category_id: categoryId ? Number(categoryId) : null,
      question_type: type,
      question_text: text.trim(),
      difficulty,
      reward_cash: Number(reward) || 0,
      explanation: explanation.trim(),
      options: cleanOptions,
    };

    setSaving(true);
    try {
      if (isEdit) {
        await api.updateQuestion(Number(id), payload);
        notify("Question updated", "success");
      } else {
        await api.createQuestion(payload);
        notify("Question created", "success");
      }
      navigate("/quizzes");
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Spinner label="Loading question…" />;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Link
        to="/quizzes"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Back to quizzes
      </Link>

      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {isEdit ? "Edit Question" : "New Question"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Keep it short and clear so students stay engaged.
        </p>
      </header>

      <form onSubmit={onSubmit} className="flex flex-col gap-6">
        <Card>
          <CardContent className="flex flex-col gap-5 p-6">
            <Field label="Question" htmlFor="question">
              <Textarea
                id="question"
                rows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="e.g. What does ROI stand for in real estate?"
              />
            </Field>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Category" htmlFor="category">
                <Select
                  id="category"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  <option value="">— None —</option>
                  {categories.map((c) => (
                    <option key={c.category_id} value={c.category_id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Question type" htmlFor="type">
                <Select
                  id="type"
                  value={type}
                  onChange={(e) => changeType(e.target.value as QuestionType)}
                >
                  <option value="multiple_choice">Multiple choice</option>
                  <option value="true_false">True / False</option>
                </Select>
              </Field>

              <Field label="Difficulty" htmlFor="difficulty">
                <Select
                  id="difficulty"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </Select>
              </Field>

              <Field
                label="Reward cash"
                htmlFor="reward"
                hint="In-game money for a correct answer"
              >
                <Input
                  id="reward"
                  type="number"
                  min={0}
                  step={100}
                  value={reward}
                  onChange={(e) => setReward(e.target.value)}
                />
              </Field>
            </div>
          </CardContent>
        </Card>

        {/* Answer options */}
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Answer options</CardTitle>
            <span className="text-sm text-muted-foreground">
              Select the correct answer
            </span>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setCorrect(i)}
                  aria-label="Mark correct"
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full border transition-colors",
                    o.is_correct
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-input text-transparent hover:border-foreground/40"
                  )}
                >
                  <Check className="size-4" />
                </button>
                <Input
                  value={o.option_text}
                  onChange={(e) => setOptionText(i, e.target.value)}
                  placeholder={`Option ${i + 1}`}
                  disabled={type === "true_false"}
                  className={type === "true_false" ? "bg-muted" : ""}
                />
                {type === "multiple_choice" && options.length > 2 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeOption(i)}
                    aria-label="Remove option"
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <X />
                  </Button>
                )}
              </div>
            ))}

            {type === "multiple_choice" && options.length < 6 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addOption}
                className="self-start"
              >
                <Plus />
                Add option
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <Field
              label="Explanation"
              htmlFor="explanation"
              hint="Shown after answering — helps students learn (optional)"
            >
              <Textarea
                id="explanation"
                rows={2}
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                placeholder="e.g. ROI = Return On Investment, a measure of profit."
              />
            </Field>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/quizzes")}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : isEdit ? "Save changes" : "Create question"}
          </Button>
        </div>
      </form>
    </div>
  );
}
