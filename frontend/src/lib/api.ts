import type {
  Player,
  QuizCategory,
  QuizQuestion,
  QuestionPayload,
} from "./types";

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ||
  "http://localhost:3000";

const TOKEN_KEY = "admin_token";

export const auth = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    localStorage.setItem(TOKEN_KEY, token);
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
  },
  get isLoggedIn() {
    return !!localStorage.getItem(TOKEN_KEY);
  },
};

/** Thrown for any non-2xx response so callers can show a friendly message. */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (auth.token) headers["Authorization"] = `Bearer ${auth.token}`;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new ApiError(
      "Can't reach the server. Is the backend running?",
      0
    );
  }

  // Auto sign-out on expired/invalid admin token.
  if (res.status === 401 && auth.isLoggedIn) {
    auth.clear();
    if (!location.pathname.startsWith("/login")) {
      location.href = "/login";
    }
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const message =
      (data && (data.error || data.message)) || `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export const api = {
  // ── Auth ──
  login: (username: string, password: string) =>
    request<{ token: string }>("/admin/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  // ── Players ──
  getPlayers: () => request<Player[]>("/admin/players"),
  getPlayer: (id: number) => request<Player>(`/admin/players/${id}`),
  deletePlayer: (id: number) =>
    request<{ success: boolean }>(`/admin/players/${id}`, {
      method: "DELETE",
    }),

  // ── Quizzes ──
  getCategories: () => request<QuizCategory[]>("/quiz/categories"),
  getQuestions: () => request<QuizQuestion[]>("/admin/quiz/questions"),
  createQuestion: (payload: QuestionPayload) =>
    request<{ success: boolean; question_id: number }>("/admin/quiz/questions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateQuestion: (id: number, payload: Partial<QuestionPayload>) =>
    request<{ success: boolean }>(`/admin/quiz/questions/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteQuestion: (id: number) =>
    request<{ success: boolean }>(`/admin/quiz/questions/${id}`, {
      method: "DELETE",
    }),
};
