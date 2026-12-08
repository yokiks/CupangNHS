// concern-alert: email the Guidance Office about a newly submitted concern.
//
// Port of alertCounselorsOfNewConcern in server/services/counselorAlertService.js.
// Called only by the database: the concerns_counselor_alert trigger queues a
// pg_net POST when a concern is submitted. It has no user JWT, so the call
// carries the shared secret from Vault, which counselor_alert_context() checks.
//
// Urgent concerns are always emailed. Routine ones are emailed unless the
// EMAIL_COUNSELOR_ON_NEW_CONCERN secret is "false". GUIDANCE_ALERT_EMAIL
// (comma-separated) replaces the active counselors' addresses as recipients.
// Each attempt except "disabled" is audited as counselor_alert_email, as in Express.
//
// Request:  POST { concernId }  with header x-alert-secret
// Response: 200 { sent, reason? }   401 / 400 / 404 / 500 { message }
import { createClient } from "npm:@supabase/supabase-js@2";
import { json } from "../_shared/http.ts";
import { isMailConfigured, sendCounselorConcernAlertEmail } from "../_shared/mail.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = (Deno.env.get("APP_URL") || "http://localhost:3000").replace(/\/$/, "");

const emailRoutineConcerns = () =>
  (Deno.env.get("EMAIL_COUNSELOR_ON_NEW_CONCERN") ?? "true").trim().toLowerCase() !== "false";

const overrideRecipients = () =>
  (Deno.env.get("GUIDANCE_ALERT_EMAIL") ?? "").split(",").map((s) => s.trim()).filter(Boolean);

type Context = { concernId: number; submittedAt: string | null; urgent: boolean; counselorEmails: string[] };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { message: "Method not allowed." });

  let body: { concernId?: unknown };
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const concernId = Number(body.concernId);
  if (!Number.isInteger(concernId) || concernId <= 0) return json(400, { message: "concernId is required." });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await admin.rpc("counselor_alert_context", {
    p_concern_id: concernId,
    p_secret: req.headers.get("x-alert-secret") ?? "",
  });
  if (error) {
    if (error.code === "42501") return json(401, { message: "Unauthorized." });
    console.error("concern-alert context error:", error);
    return json(500, { message: "Unable to load the concern." });
  }
  const ctx = data as Context | null;
  if (!ctx) return json(404, { message: "Concern not found." });

  if (!ctx.urgent && !emailRoutineConcerns()) return json(200, { sent: false, reason: "disabled" });

  let outcome: { sent: boolean; reason?: string };
  try {
    const override = overrideRecipients();
    const recipients = override.length ? override : [...new Set(ctx.counselorEmails)];
    if (!recipients.length) outcome = { sent: false, reason: "no_recipient" };
    else if (!isMailConfigured()) outcome = { sent: false, reason: "not_configured" };
    else {
      outcome = await sendCounselorConcernAlertEmail({
        to: recipients.join(", "),
        urgent: ctx.urgent,
        concernId: ctx.concernId,
        submittedAt: ctx.submittedAt,
        reviewUrl: `${APP_URL}/dashboard`,
      });
    }
  } catch (err) {
    console.error(`Counselor alert email failed for concern ${concernId}:`, err instanceof Error ? err.message : err);
    outcome = { sent: false, reason: "send_failed" };
  }

  const { error: auditError } = await admin.rpc("record_counselor_alert", {
    p_concern_id: concernId,
    p_urgent: ctx.urgent,
    p_sent: outcome.sent,
    p_reason: outcome.reason ?? null,
  });
  if (auditError) console.error("Counselor alert audit failed:", auditError);

  return json(200, outcome);
});
