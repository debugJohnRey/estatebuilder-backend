import { supabase } from "../db";
import { authPlayer } from "../middleware/authPlayer";

export async function getCategories(_req: Request): Promise<Response> {
  const { data, error } = await supabase.from("quizcategory").select("*");
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function getQuestions(
  _req: Request,
  categoryId: string
): Promise<Response> {
  const { data, error } = await supabase
    .from("quizquestion")
    .select("*, quizoption(*)")
    .eq("category_id", parseInt(categoryId));

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function submitAttempt(req: Request): Promise<Response> {
  const auth = authPlayer(req);
  if (auth instanceof Response) return auth;

  const { question_id, selected_option_id } = (await req.json()) as {
    question_id?: number;
    selected_option_id?: number;
  };

  // Get selected option (and confirm it belongs to this question)
  const { data: option } = await supabase
    .from("quizoption")
    .select("*")
    .eq("option_id", selected_option_id)
    .eq("question_id", question_id)
    .maybeSingle();

  if (!option)
    return Response.json({ error: "Option not found" }, { status: 404 });

  const is_correct = option.is_correct;

  // Get player game_day
  const { data: player } = await supabase
    .from("player")
    .select("game_day")
    .eq("player_id", auth.player_id)
    .maybeSingle();

  // Award cash if correct
  let reward_given = false;
  let reward_cash = 0;
  let explanation: string | null = null;

  const { data: question } = await supabase
    .from("quizquestion")
    .select("reward_cash, explanation")
    .eq("question_id", question_id)
    .maybeSingle();

  explanation = question?.explanation ?? null;

  if (is_correct && question && Number(question.reward_cash) > 0) {
    reward_cash = Number(question.reward_cash);
    await supabase.rpc("increment_cash", {
      p_player_id: auth.player_id,
      p_amount: reward_cash,
    });
    reward_given = true;
  }

  // Record attempt (with the resolved reward_given flag)
  await supabase.from("quizattempt").insert({
    player_id: auth.player_id,
    question_id,
    selected_option_id,
    is_correct,
    reward_given,
    game_day: player?.game_day ?? 1,
  });

  return Response.json({
    is_correct,
    reward_cash: reward_given ? reward_cash : 0,
    explanation,
  });
}
