import { signup, login, checkUsername } from "./routes/auth";
import { getMe, updateMe } from "./routes/player";
import { getProperties, buyProperty } from "./routes/properties";
import { getPlots, buyPlot } from "./routes/plots";
import {
  getOwnedProperties,
  getApplicants,
  acceptTenant,
  evictTenant,
  collectRent,
} from "./routes/rentals";
import { getCategories, getQuestions, submitAttempt } from "./routes/quiz";
import {
  adminLogin,
  getPlayers,
  getPlayerById,
  deletePlayer,
  getQuestions as adminGetQuestions,
  createQuestion,
  updateQuestion,
  deleteQuestion,
} from "./routes/admin";

const PORT = parseInt(process.env.PORT ?? "3000");

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function withCors(res: Response): Response {
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    res.headers.set(key, value);
  }
  return res;
}

Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const method = req.method;
    const path = url.pathname;

    // ── CORS preflight ───────────────────────────
    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const route = async (): Promise<Response> => {
      // ── Health check ───────────────────────────
      if (method === "GET" && path === "/") {
        return Response.json({ ok: true, service: "estate-builder-backend" });
      }

      // ── Player Auth ─────────────────────────────
      if (method === "POST" && path === "/auth/signup") return signup(req);
      if (method === "POST" && path === "/auth/login") return login(req);
      if (method === "GET" && path === "/auth/check-username")
        return checkUsername(req);

      // ── Player Routes ────────────────────────────
      if (method === "GET" && path === "/player/me") return getMe(req);
      if (method === "PUT" && path === "/player/me") return updateMe(req);

      // ── Properties ───────────────────────────────
      if (method === "GET" && path === "/properties") return getProperties(req);
      if (method === "POST" && path === "/player/me/buy")
        return buyProperty(req);

      // ── Plots / land ─────────────────────────────
      if (method === "GET" && path === "/plots") return getPlots(req);
      if (method === "POST" && path === "/player/me/plots/buy")
        return buyPlot(req);

      // ── Renting: owned houses, tenants, rent collection ──
      if (method === "GET" && path === "/player/me/properties")
        return getOwnedProperties(req);

      const ownedMatch = path.match(/^\/player\/me\/properties\/(\d+)\/(\w+)$/);
      if (ownedMatch) {
        const [, ppId, action] = ownedMatch;
        if (method === "GET" && action === "applicants")
          return getApplicants(req, ppId!);
        if (method === "POST" && action === "accept")
          return acceptTenant(req, ppId!);
        if (method === "POST" && action === "evict")
          return evictTenant(req, ppId!);
        if (method === "POST" && action === "collect")
          return collectRent(req, ppId!);
      }

      // ── Quiz ─────────────────────────────────────
      if (method === "GET" && path === "/quiz/categories")
        return getCategories(req);
      if (method === "POST" && path === "/quiz/attempt")
        return submitAttempt(req);

      const quizMatch = path.match(/^\/quiz\/questions\/(\d+)$/);
      if (method === "GET" && quizMatch)
        return getQuestions(req, quizMatch[1]!);

      // ── Admin ────────────────────────────────────
      if (method === "POST" && path === "/admin/login") return adminLogin(req);
      if (method === "GET" && path === "/admin/players") return getPlayers(req);
      if (method === "GET" && path === "/admin/quiz/questions")
        return adminGetQuestions(req);
      if (method === "POST" && path === "/admin/quiz/questions")
        return createQuestion(req);

      const adminPlayerMatch = path.match(/^\/admin\/players\/(\d+)$/);
      if (method === "GET" && adminPlayerMatch)
        return getPlayerById(req, adminPlayerMatch[1]!);
      if (method === "DELETE" && adminPlayerMatch)
        return deletePlayer(req, adminPlayerMatch[1]!);

      const adminQuizMatch = path.match(/^\/admin\/quiz\/questions\/(\d+)$/);
      if (method === "PUT" && adminQuizMatch)
        return updateQuestion(req, adminQuizMatch[1]!);
      if (method === "DELETE" && adminQuizMatch)
        return deleteQuestion(req, adminQuizMatch[1]!);

      return Response.json({ error: "Not found" }, { status: 404 });
    };

    try {
      return withCors(await route());
    } catch (err) {
      console.error(err);
      return withCors(
        Response.json({ error: "Internal server error" }, { status: 500 })
      );
    }
  },
});

console.log(`Server running on http://localhost:${PORT}`);
