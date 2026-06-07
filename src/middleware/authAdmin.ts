import jwt from "jsonwebtoken";

export function authAdmin(req: Request): { admin_id: number } | Response {
  const authHeader = req.headers.get("Authorization");

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const token = authHeader.split(" ")[1] ?? "";

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as unknown as {
      admin_id: number;
    };
    return decoded;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid token" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
}
