import { supabase } from "../db";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { authAdmin } from "../middleware/authAdmin";

export async function adminLogin(req: Request): Promise<Response> {
  const { username, password } = (await req.json()) as {
    username?: string;
    password?: string;
  };

  if (!username || !password) {
    return Response.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const { data: admin } = await supabase
    .from("admin")
    .select("*")
    .eq("username", username)
    .maybeSingle();

  if (!admin)
    return Response.json({ error: "Invalid credentials" }, { status: 401 });

  const valid = await bcrypt.compare(password, admin.password_hash);
  if (!valid)
    return Response.json({ error: "Invalid credentials" }, { status: 401 });

  const token = jwt.sign({ admin_id: admin.admin_id }, process.env.JWT_SECRET!, {
    expiresIn: "8h",
  });

  return Response.json({ token });
}

export async function getPlayers(req: Request): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const { data, error } = await supabase.from("player").select(`
      player_id, username, name, gender,
      cash_balance, net_worth, game_day, created_at,
      playerproperty(property_id, status, purchase_price),
      quizattempt(is_correct, reward_given, game_day)
    `);

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function getPlayerById(
  req: Request,
  playerId: string
): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const { data, error } = await supabase
    .from("player")
    .select(
      `
      player_id, username, name, gender,
      cash_balance, net_worth, game_day, created_at,
      playerproperty(*, property(name, base_price)),
      quizattempt(*, quizquestion(question_text))
    `
    )
    .eq("player_id", parseInt(playerId))
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function deletePlayer(
  req: Request,
  playerId: string
): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  // Player's related rows (playerproperty, quizattempt, and everything
  // hanging off them) are removed automatically via ON DELETE CASCADE.
  const { error } = await supabase
    .from("player")
    .delete()
    .eq("player_id", parseInt(playerId));

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ success: true });
}

export async function getQuestions(req: Request): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const { data, error } = await supabase
    .from("quizquestion")
    .select("*, quizoption(*), quizcategory(name)");

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function createQuestion(req: Request): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const {
    category_id,
    question_type,
    question_text,
    difficulty,
    reward_cash,
    explanation,
    options,
  } = (await req.json()) as {
    category_id?: number;
    question_type?: string;
    question_text?: string;
    difficulty?: string;
    reward_cash?: number;
    explanation?: string;
    options?: { option_text: string; is_correct: boolean }[];
  };

  const { data: question, error } = await supabase
    .from("quizquestion")
    .insert({
      category_id,
      question_type,
      question_text,
      difficulty,
      reward_cash,
      explanation,
    })
    .select()
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });

  // Insert options
  if (Array.isArray(options) && options.length > 0) {
    const optionRows = options.map(
      (opt: { option_text: string; is_correct: boolean }) => ({
        question_id: question.question_id,
        option_text: opt.option_text,
        is_correct: opt.is_correct,
      })
    );

    const { error: optError } = await supabase
      .from("quizoption")
      .insert(optionRows);

    if (optError)
      return Response.json({ error: optError.message }, { status: 500 });
  }

  return Response.json(
    { success: true, question_id: question.question_id },
    { status: 201 }
  );
}

export async function updateQuestion(
  req: Request,
  questionId: string
): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  const body = (await req.json()) as Record<string, unknown>;
  // Options live in their own table; pull them off the question row.
  const options = body.options as
    | { option_text: string; is_correct: boolean }[]
    | undefined;
  delete body.options;

  const qid = parseInt(questionId);

  if (Object.keys(body).length > 0) {
    const { error } = await supabase
      .from("quizquestion")
      .update(body)
      .eq("question_id", qid);

    if (error) return Response.json({ error: error.message }, { status: 500 });
  }

  // If options were supplied, replace the existing set (delete + reinsert).
  if (Array.isArray(options)) {
    await supabase.from("quizoption").delete().eq("question_id", qid);

    if (options.length > 0) {
      const optionRows = options.map((opt) => ({
        question_id: qid,
        option_text: opt.option_text,
        is_correct: opt.is_correct,
      }));
      const { error: optError } = await supabase
        .from("quizoption")
        .insert(optionRows);
      if (optError)
        return Response.json({ error: optError.message }, { status: 500 });
    }
  }

  return Response.json({ success: true });
}

export async function deleteQuestion(
  req: Request,
  questionId: string
): Promise<Response> {
  const auth = authAdmin(req);
  if (auth instanceof Response) return auth;

  // Delete options first (foreign key constraint)
  await supabase
    .from("quizoption")
    .delete()
    .eq("question_id", parseInt(questionId));

  const { error } = await supabase
    .from("quizquestion")
    .delete()
    .eq("question_id", parseInt(questionId));

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ success: true });
}
