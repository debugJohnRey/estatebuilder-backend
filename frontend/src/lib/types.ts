// Shapes returned by the Bun.js admin API.

export interface PlayerProperty {
  player_property_id?: number;
  property_id: number;
  status: "owned" | "sold";
  purchase_price: number;
  current_value?: number;
  game_day_purchased?: number;
  property?: { name: string; base_price: number } | null;
}

export interface QuizAttempt {
  attempt_id?: number;
  is_correct: boolean;
  reward_given: boolean;
  game_day: number;
  question_id?: number;
  quizquestion?: { question_text: string } | null;
}

export interface Player {
  player_id: number;
  username: string;
  name: string | null;
  gender: "male" | "female" | null;
  cash_balance: number;
  net_worth: number;
  game_day: number;
  created_at: string;
  playerproperty?: PlayerProperty[];
  quizattempt?: QuizAttempt[];
}

export interface QuizOption {
  option_id?: number;
  question_id?: number;
  option_text: string;
  is_correct: boolean;
}

export type QuestionType = "multiple_choice" | "true_false";
export type Difficulty = "easy" | "medium" | "hard";

export interface QuizQuestion {
  question_id: number;
  category_id: number | null;
  question_type: QuestionType;
  question_text: string;
  difficulty: Difficulty;
  reward_cash: number;
  reward_property_id?: number | null;
  explanation: string | null;
  quizoption?: QuizOption[];
  quizcategory?: { name: string } | null;
}

export interface QuizCategory {
  category_id: number;
  name: string;
}

export interface QuestionPayload {
  category_id: number | null;
  question_type: QuestionType;
  question_text: string;
  difficulty: Difficulty;
  reward_cash: number;
  explanation: string;
  options: { option_text: string; is_correct: boolean }[];
}
