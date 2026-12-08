// notify-parent: email the parents/guardians about a concern.
//
// Port of notifyParentWithCoordination (POST /api/concerns/:id/notify-parent)
// in server/controllers/coordinationController.js.
//
// 1. start_parent_notice() runs as the signed-in counselor: it checks the case
//    manager permission, that the case can change and the documentation, then
//    writes one pending email coordination record per student (the submitter,
//    then each involved student) and the parent_disclosure audit row.
// 2. Each email is sent over Gmail SMTP.
// 3. finish_parent_notice() (service role only) marks each record sent or
//    failed and, when sent, tells the student.
//
// Request:  POST { concernId, reason, informationDisclosed, authorityOrConsentNote }
// Response: 200 when at least one email went out, else 503, with
//           { message, sentCount, attempts: [{ coordinationId, studentName, sent, error }] }
//           400 / 401 / 403 / 404 / 409 / 500 { message } when nothing was attempted
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { isMailConfigured, sendParentConcernNotificationEmail } from "../_shared/mail.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const noSession = { persistSession: false, autoRefreshToken: false };

type Recipient = {
  coordinationId: number;
  studentId: string;
  studentName: string;
  parentName: string;
  parentEmail: string | null;
};
type Notice = { concernTitle: string; categoryLabel: string | null; counselorName: string; recipients: Recipient[] };

// Postgres error codes raised by the database functions -> HTTP status.
const statusFor = (code?: string) =>
  code === "42501" ? 403 : code === "P0002" ? 404 : code === "P0001" ? 400 : 500;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { message: "Method not allowed." });

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization) return json(401, { message: "Not authorized." });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");
  const concernId = Number(body.concernId);
  if (!Number.isInteger(concernId) || concernId <= 0) return json(400, { message: "concernId is required." });

  const asCounselor = createClient(SUPABASE_URL, ANON_KEY, {
    auth: noSession,
    global: { headers: { Authorization: authorization } },
  });
  const { data, error } = await asCounselor.rpc("start_parent_notice", {
    p_concern_id: concernId,
    p_reason: text("reason"),
    p_information_disclosed: text("informationDisclosed"),
    p_authority_or_consent_note: text("authorityOrConsentNote"),
  });
  if (error) {
    const status = statusFor(error.code);
    if (status === 500) console.error("start_parent_notice error:", error);
    return json(status, { message: status === 500 ? "Unable to process parent coordination." : error.message });
  }
  const notice = data as Notice;

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: noSession });
  const mailReady = isMailConfigured();
  const attempts = [];
  for (const recipient of notice.recipients) {
    let sent = false;
    let errorMessage: string | null = null;
    if (!recipient.parentEmail) errorMessage = "No parent email on file.";
    else if (!mailReady) errorMessage = "Email service is not configured.";
    else {
      try {
        const result = await sendParentConcernNotificationEmail({
          to: recipient.parentEmail,
          parentName: recipient.parentName,
          studentName: recipient.studentName,
          concernTitle: notice.concernTitle,
          concernCategory: notice.categoryLabel,
          counselorName: notice.counselorName,
        });
        sent = result.sent === true;
        if (!sent) errorMessage = "Email was not sent.";
      } catch (err) {
        errorMessage = (err instanceof Error && err.message) || "Email delivery failed.";
      }
    }
    const { error: finishError } = await admin.rpc("finish_parent_notice", {
      p_coordination_id: recipient.coordinationId,
      p_student_id: recipient.studentId,
      p_sent: sent,
      p_error: errorMessage,
    });
    if (finishError) console.error("finish_parent_notice error:", finishError);
    attempts.push({ coordinationId: recipient.coordinationId, studentName: recipient.studentName, sent, error: errorMessage });
  }

  const sentCount = attempts.filter((item) => item.sent).length;
  return json(sentCount > 0 ? 200 : 503, {
    message: sentCount > 0
      ? `Parent email sent to ${sentCount} recipient(s); every attempt was recorded.`
      : "No parent email was sent; failed attempts were recorded.",
    sentCount,
    attempts,
  });
});
