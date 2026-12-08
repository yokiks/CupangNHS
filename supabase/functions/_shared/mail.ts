// Gmail SMTP for the alert Edge Functions.
//
// Port of the parent and counselor emails in server/services/mailService.js.
// Express signed in to Gmail with an OAuth refresh token; this signs in with a
// Gmail App Password instead (the same one Supabase Auth's SMTP settings use).
// Port 465 (implicit TLS): Supabase blocks outgoing 25 and 587.
//
// Secrets (npx supabase secrets set ...):
//   GMAIL_USER          the sending account, e.g. cupangnhs@gmail.com
//   GMAIL_APP_PASSWORD  its 16-letter App Password (spaces are ignored)
//   GMAIL_FROM          optional; defaults to GMAIL_USER
//   GMAIL_FROM_NAME     optional; defaults to "Cupang National High School"
import nodemailer from "npm:nodemailer@6.9.16";

const env = (key: string) => (Deno.env.get(key) ?? "").trim();

export const isMailConfigured = () => Boolean(env("GMAIL_USER") && env("GMAIL_APP_PASSWORD"));

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
const transporter = () =>
  transport ??= nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: env("GMAIL_USER"), pass: env("GMAIL_APP_PASSWORD").replace(/\s+/g, "") },
  });

const from = () =>
  `"${env("GMAIL_FROM_NAME") || "Cupang National High School"}" <${env("GMAIL_FROM") || env("GMAIL_USER")}>`;

// Names and titles come from user input: escape them in the HTML part.
export const escapeHtml = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export async function sendParentConcernNotificationEmail(args: {
  to: string;
  parentName: string;
  studentName: string;
  concernTitle: string;
  concernCategory: string | null;
  counselorName: string;
}) {
  const { to, parentName, studentName, concernTitle, concernCategory, counselorName } = args;
  const categoryLabel = concernCategory
    ? concernCategory.charAt(0).toUpperCase() + concernCategory.slice(1)
    : "General";

  await transporter().sendMail({
    from: from(),
    to,
    subject: `Guidance Office Notice — Concern Filed for ${studentName}`,
    text:
      `Dear ${parentName},\n\n` +
      `This is to inform you that the Guidance Office of Cupang National High School is currently ` +
      `addressing a concern involving your child, ${studentName}.\n\n` +
      `Concern: ${concernTitle}\nCategory: ${categoryLabel}\n\n` +
      `The guidance counselor handling this matter is ${counselorName}. ` +
      `You may visit the Guidance Office for further discussion and clarification regarding this matter. ` +
      `Office hours are Monday to Friday, 8:00 AM to 5:00 PM.\n\n` +
      `Thank you for your continued support.\n\n` +
      `Respectfully,\nCupang National High School Guidance Office`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
        <div style="background:#16a34a;padding:24px;text-align:center">
          <h1 style="color:#fff;margin:0;font-size:20px">Cupang National High School</h1>
          <p style="color:#d1fae5;margin:4px 0 0;font-size:13px">Guidance Office</p>
        </div>
        <div style="padding:24px">
          <p>Dear <strong>${escapeHtml(parentName)}</strong>,</p>
          <p>This is to inform you that the Guidance Office is currently addressing a concern involving your child, <strong>${escapeHtml(studentName)}</strong>.</p>
          <table style="width:100%;border-collapse:collapse;margin:16px 0">
            <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:bold;background:#f9fafb">Concern</td><td style="padding:8px;border:1px solid #e5e7eb">${escapeHtml(concernTitle)}</td></tr>
            <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:bold;background:#f9fafb">Category</td><td style="padding:8px;border:1px solid #e5e7eb">${escapeHtml(categoryLabel)}</td></tr>
            <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:bold;background:#f9fafb">Counselor</td><td style="padding:8px;border:1px solid #e5e7eb">${escapeHtml(counselorName)}</td></tr>
          </table>
          <p>You may visit the Guidance Office for further discussion and clarification regarding this matter. Office hours are Monday to Friday, 8:00 AM to 5:00 PM.</p>
          <p style="margin-top:24px">Thank you for your continued support.</p>
          <p style="margin-top:16px;color:#6b7280;font-size:13px">Respectfully,<br><strong>Cupang National High School Guidance Office</strong></p>
        </div>
        <div style="background:#f9fafb;padding:12px;text-align:center;font-size:11px;color:#9ca3af">
          This is an automated message. Please do not reply to this email.
        </div>
      </div>
    `,
  });
  return { sent: true };
}

// Tells the Guidance Office a case is waiting. Deliberately carries no student
// name, title, category or description: those stay behind login.
export async function sendCounselorConcernAlertEmail(args: {
  to: string;
  urgent: boolean;
  concernId: number;
  submittedAt: string | null;
  reviewUrl: string;
}) {
  const { to, urgent, concernId, submittedAt, reviewUrl } = args;
  const reference = `#${Number(concernId)}`;
  const when = new Date(submittedAt || Date.now()).toLocaleString("en-PH", { timeZone: "Asia/Manila" });
  const safeUrl = escapeHtml(reviewUrl);
  const subject = urgent
    ? `URGENT: Concern ${reference} needs immediate review`
    : `New student concern ${reference} submitted`;
  const lead = urgent
    ? "A student's answers to the safety questions flagged this concern for IMMEDIATE review."
    : "A new student concern was submitted and is waiting for review.";

  await transporter().sendMail({
    from: from(),
    to,
    subject,
    priority: urgent ? "high" : "normal",
    text:
      `${lead}\n\nReference: ${reference}\nSubmitted: ${when}\n\n` +
      `Log in to review it:\n${reviewUrl}\n\n` +
      "For privacy, concern details are only shown inside the system.",
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
        <div style="background:${urgent ? "#dc2626" : "#16a34a"};padding:20px;text-align:center">
          <h1 style="color:#fff;margin:0;font-size:20px">${urgent ? "Urgent safety alert" : "New student concern"}</h1>
          <p style="color:#fff;margin:4px 0 0;font-size:13px">Cupang National High School Guidance Office</p>
        </div>
        <div style="padding:24px">
          <p>${escapeHtml(lead)}</p>
          <p><strong>Reference:</strong> ${escapeHtml(reference)}<br><strong>Submitted:</strong> ${escapeHtml(when)}</p>
          <p><a href="${safeUrl}" style="display:inline-block;padding:12px 24px;background:${urgent ? "#dc2626" : "#2563eb"};color:#fff;border-radius:8px;text-decoration:none;font-weight:bold;">Open the dashboard</a></p>
          <p style="color:#6b7280;font-size:13px">For privacy, concern details are only shown inside the system after you log in.</p>
        </div>
      </div>
    `,
  });
  return { sent: true };
}
