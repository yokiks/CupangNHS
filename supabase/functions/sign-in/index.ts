// sign-in: log in with a username or LRN and a password.
//
// Port of loginUser in server/controllers/authController.js. Supabase Auth
// only knows email addresses, so this function looks up the email for the
// username or LRN with the service role and signs in with it. The browser
// never learns which email belongs to which username.
//
// Order of checks matches Express: unknown account and wrong password give
// the same "Invalid credentials." answer, and an account's status is only
// revealed once the password is right.
//
// Request:  POST { identifier, password }
// Response: 200 { message, session: { access_token, refresh_token } }
//           400 / 401 / 403 / 429 / 500 { message }
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// Same limit as the Express login rate limiter.
const MAX_ATTEMPTS = 10;

// Mirrors the status switch in loginUser. Guidance counselors skip it.
const blockedMessage = (status: string): string | null => {
  switch (status) {
    case "active":
    case "pending_revalidation":
    case "inactive":
      return null;
    case "pending_approval":
      return "Your account is pending approval by the guidance counselor.";
    case "rejected":
      return "Your student registration was rejected. Please contact the guidance office.";
    case "graduated":
      return "Your student account has been marked as graduated. Please contact the guidance office if you need assistance.";
    case "transferred":
      return "Transferred student accounts cannot access the system.";
    case "deleted":
      return "Your student account has been archived by the guidance office. Please contact the guidance office if you need assistance.";
    default:
      return "Your account is not permitted to access the system.";
  }
};

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { message: "Method not allowed." });

  let body: { identifier?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const identifier = typeof body.identifier === "string" ? body.identifier.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!identifier || !password) {
    return json(400, { message: "LRN/username and password are required." });
  }

  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, noSession);

    const { data: attempts, error: attemptError } = await admin.rpc("note_login_attempt", {
      p_identifier: identifier,
    });
    if (attemptError) throw attemptError;
    if (attempts > MAX_ATTEMPTS) {
      return json(429, { message: "Too many login attempts. Please wait and try again." });
    }

    const { data: rows, error: lookupError } = await admin.rpc("lookup_login_identity", {
      p_identifier: identifier,
    });
    if (lookupError) throw lookupError;
    const account = Array.isArray(rows) ? rows[0] : null;
    if (!account?.email) {
      return json(401, { message: "Invalid credentials." });
    }

    const auth = createClient(SUPABASE_URL, ANON_KEY, noSession);
    const { data: signIn, error: signInError } = await auth.auth.signInWithPassword({
      email: account.email,
      password,
    });
    if (signInError || !signIn.session) {
      return json(401, { message: "Invalid credentials." });
    }

    if (account.role !== "guidance_counselor") {
      const blocked = blockedMessage(account.account_status);
      if (blocked) {
        // Don't leave a usable refresh token behind for a blocked account.
        await admin.auth.admin.signOut(signIn.session.access_token).catch(() => {});
        return json(403, { message: blocked });
      }
    }

    return json(200, {
      message: "Login successful.",
      session: {
        access_token: signIn.session.access_token,
        refresh_token: signIn.session.refresh_token,
      },
    });
  } catch (error) {
    console.error("sign-in error:", error);
    return json(500, { message: "Server error during login." });
  }
});
