// Smoke test: runs the full player flow against a running server.
// Usage: bun run smoke-test.ts   (server must be running, set BASE if not :3000)
const BASE = process.env.BASE ?? "http://localhost:3000";

let pass = 0;
let fail = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    pass++;
    console.log(`  ✅ ${name}`);
  } else {
    fail++;
    console.log(`  ❌ ${name}`, detail ?? "");
  }
}

async function main() {
  const user = `smoketest_${Date.now()}`;
  console.log(`\nBASE = ${BASE}`);
  console.log(`test user = ${user}\n`);

  // 1. health
  const health = await fetch(`${BASE}/`);
  check("GET / health", health.ok);

  // 2. signup
  const signupRes = await fetch(`${BASE}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: user,
      password: "test1234",
      name: "Smoke Tester",
      gender: "male",
    }),
  });
  const signup = await signupRes.json();
  check("POST /auth/signup returns token", !!signup.token, signup);
  const token: string = signup.token;
  const authHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };

  // 3. login
  const loginRes = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: user, password: "test1234" }),
  });
  const login = await loginRes.json();
  check("POST /auth/login returns token", !!login.token, login);

  // 4. wrong password rejected
  const badLogin = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: user, password: "wrong" }),
  });
  check("login with wrong password → 401", badLogin.status === 401);

  // 5. /player/me with token
  const meRes = await fetch(`${BASE}/player/me`, { headers: authHeaders });
  const me = await meRes.json();
  check("GET /player/me returns player", me.player_id != null, me);
  check("default cash_balance is 10000", Number(me.cash_balance) === 10000, me.cash_balance);

  // 6. /player/me without token → 401
  const meNoAuth = await fetch(`${BASE}/player/me`);
  check("GET /player/me without token → 401", meNoAuth.status === 401);

  // 7. top up cash via PUT
  const putRes = await fetch(`${BASE}/player/me`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({ cash_balance: 1000000, game_day: 2 }),
  });
  check("PUT /player/me success", (await putRes.json()).success === true);

  const me2 = await (await fetch(`${BASE}/player/me`, { headers: authHeaders })).json();
  check("cash_balance updated to 1000000", Number(me2.cash_balance) === 1000000, me2.cash_balance);

  // 8. properties
  const propsRes = await fetch(`${BASE}/properties`);
  const props = await propsRes.json();
  check("GET /properties returns array", Array.isArray(props), props);
  const firstProp = Array.isArray(props) ? props[0] : null;
  if (firstProp) console.log(`     (buying "${firstProp.name}" @ ${firstProp.base_price})`);

  // 9. buy
  if (firstProp) {
    const buyRes = await fetch(`${BASE}/player/me/buy`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ property_id: firstProp.property_id }),
    });
    const buy = await buyRes.json();
    check("POST /player/me/buy success", buy.success === true, buy);

    const me3 = await (await fetch(`${BASE}/player/me`, { headers: authHeaders })).json();
    check(
      "cash deducted after buy",
      Number(me3.cash_balance) === 1000000 - Number(firstProp.base_price),
      me3.cash_balance
    );
  } else {
    check("buy skipped — no properties seeded", false);
  }

  // 10. quiz categories
  const catsRes = await fetch(`${BASE}/quiz/categories`);
  const cats = await catsRes.json();
  check("GET /quiz/categories returns array", Array.isArray(cats), cats);

  // 11. quiz questions + attempt (only if seeded)
  let attempted = false;
  if (Array.isArray(cats)) {
    for (const cat of cats) {
      const qRes = await fetch(`${BASE}/quiz/questions/${cat.category_id}`);
      const questions = await qRes.json();
      if (Array.isArray(questions) && questions.length > 0) {
        const q = questions.find(
          (x: any) => Array.isArray(x.quizoption) && x.quizoption.length > 0
        );
        if (q) {
          const opt = q.quizoption[0];
          const attemptRes = await fetch(`${BASE}/quiz/attempt`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({
              question_id: q.question_id,
              selected_option_id: opt.option_id,
            }),
          });
          const attempt = await attemptRes.json();
          check("POST /quiz/attempt returns is_correct", "is_correct" in attempt, attempt);
          attempted = true;
          break;
        }
      }
    }
  }
  if (!attempted) {
    console.log("  ⚠️  quiz attempt skipped — no quiz questions+options seeded yet");
  }

  console.log(`\n----------------------------------------`);
  console.log(`Result: ${pass} passed, ${fail} failed`);
  console.log(`Cleanup: delete the test player with username '${user}' if you wish.`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("Smoke test crashed:", e);
  process.exit(1);
});
