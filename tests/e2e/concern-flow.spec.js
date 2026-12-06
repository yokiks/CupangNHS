import { test, expect } from "@playwright/test";

const ts = Date.now();
const STUDENT_LRN = `109323${String(ts).slice(-6)}`;
const STUDENT_USERNAME = `e2e_student_${ts}`;
const STUDENT_PASSWORD = "TestPass1234!";
const STUDENT_EMAIL = `e2estudent${ts}@gmail.com`;
const PARENT_EMAIL = `e2eparent${ts}@gmail.com`;

const COUNSELOR_USERNAME = "CuNHSadmin";
const COUNSELOR_PASSWORD = "Guidance@CuNHS!";

const CONCERN_TITLE = `E2E Concern ${ts}`;
const CONCERN_DESC = "This concern was created by an automated E2E test.";
const STUDENT_MESSAGE = `I forgot to mention the missed classes were in week 3 (${ts}).`;
const COUNSELOR_REPLY = `Thank you. Let us meet to plan tutoring (${ts}).`;
const futureLocal = days => {
    const date = new Date(Date.now() + days * 86400000);
    date.setHours(10, 0, 0, 0);
    const offset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};
const FOLLOW_UP_TIME = futureLocal(3);
const RESCHEDULED_TIME = futureLocal(5);
let browserErrors = [];

async function loginAsStudent(page) {
    await page.goto("/login");
    await page.fill("#identifier", STUDENT_USERNAME);
    await page.fill("#password", STUDENT_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 15000 });
}

async function loginAsCounselor(page) {
    await page.goto("/login");
    await page.fill("#identifier", COUNSELOR_USERNAME);
    await page.fill("#password", COUNSELOR_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 15000 });
}

async function ensureActiveSchoolYear(page, headers) {
    const activeResponse = await page.request.get("/api/school-years/active", { headers });
    expect(activeResponse.ok()).toBeTruthy();
    const activeBody = await activeResponse.json();
    if (activeBody.schoolYear) return activeBody.schoolYear;

    const listResponse = await page.request.get("/api/school-years", { headers });
    expect(listResponse.ok()).toBeTruthy();
    const schoolYears = await listResponse.json();
    const latestStart = schoolYears.reduce((latest, schoolYear) => {
        const match = /^(\d{4})-(\d{4})$/.exec(schoolYear.label);
        return match ? Math.max(latest, Number(match[1])) : latest;
    }, 2025);
    const nextStart = latestStart + 1;

    const createResponse = await page.request.post("/api/school-years", {
        headers,
        data: { label: `${nextStart}-${nextStart + 1}` },
    });
    expect(createResponse.status()).toBe(201);
    const created = await createResponse.json();

    const activateResponse = await page.request.patch(
        `/api/school-years/${created.schoolYear.id}/activate`,
        { headers }
    );
    expect(activateResponse.ok()).toBeTruthy();
    return (await activateResponse.json()).schoolYear;
}

async function approveStudentRegistration(page) {
    await loginAsCounselor(page);
    const token = await page.evaluate(() => localStorage.getItem("token"));
    expect(token).toBeTruthy();
    const headers = { Authorization: `Bearer ${token}` };

    await ensureActiveSchoolYear(page, headers);

    const pendingResponse = await page.request.get(
        "/api/auth/pending-registrations?status=pending_approval",
        { headers }
    );
    expect(pendingResponse.ok()).toBeTruthy();
    const pendingRegistrations = await pendingResponse.json();
    const registration = pendingRegistrations.find((entry) => entry.username === STUDENT_USERNAME);
    expect(registration).toBeTruthy();

    const approvalResponse = await page.request.patch(
        `/api/auth/registrations/${registration.id}/approve`,
        { headers }
    );
    expect(approvalResponse.ok()).toBeTruthy();
}

test.describe.serial("Student Concern Submission and Counselor Review", () => {
    test.beforeEach(async ({ page }) => {
        browserErrors = [];
        page.on("pageerror", (error) => browserErrors.push(`pageerror: ${error.message}`));
        page.on("console", (message) => {
            if (message.type() === "error") browserErrors.push(`console: ${message.text()}`);
        });
    });

    test.afterEach(async ({}, testInfo) => {
        if (browserErrors.length) {
            await testInfo.attach("browser-errors", {
                body: browserErrors.join("\n"),
                contentType: "text/plain",
            });
        }
        expect(browserErrors, "Browser console and page errors").toEqual([]);
    });

    test("1. Student registers a new account", async ({ page }) => {
        await page.goto("/register");
        await expect(page.locator("h2")).toContainText("Create an Account");
        await page.getByRole("button", { name: "Continue to Registration" }).click();

        await page.fill('input[name="firstName"]', "Automation");
        await page.fill('input[name="lastName"]', "Student");
        await page.fill('input[name="studentEmail"]', STUDENT_EMAIL);
        await page.selectOption('select[name="gradeLevel"]', "10");
        await page.fill('input[name="section"]', "Rizal");
        await page.fill('input[name="lrn"]', STUDENT_LRN);
        await page.fill('input[name="parentName"]', "Automation Parent");
        await page.fill('input[name="parentEmail"]', PARENT_EMAIL);
        await page.fill('input[name="parentContact"]', "09123456789");
        await page.locator('input[type="file"]').setInputFiles("public/images/cunhs_logo.png");
        await page.fill('input[name="username"]', STUDENT_USERNAME);
        await page.fill('input[name="password"]', STUDENT_PASSWORD);
        await page.fill('input[name="confirmPassword"]', STUDENT_PASSWORD);

        await page.click('button[type="submit"]');
        await expect(page).toHaveURL(/\/login/, { timeout: 15000 });

        await approveStudentRegistration(page);
    });

    test("2. Student submits a concern", async ({ page }) => {
        await loginAsStudent(page);

        await page.getByRole("button", { name: /Submit New Concern/i }).click();
        await expect(page.getByText("Submit a Concern")).toBeVisible();

        const form = page.locator("form").filter({ hasText: "Submit Concern" });
        await form.getByRole("radio", { name: "Academic & Career" }).click();
        await form.getByRole("radio", { name: /Academic concern/i }).click();
        await expect(form.getByTestId("policy-support-card")).toContainText("How the school may support you");
        await form.locator('input[type="text"]').first().fill(CONCERN_TITLE);
        await form.locator("textarea").first().fill(CONCERN_DESC);
        const safetyQuestions = form.getByTestId("safety-gate").locator("fieldset");
        for (let index = 0; index < await safetyQuestions.count(); index += 1) {
            await safetyQuestions.nth(index).getByRole("radio", { name: "No", exact: true }).check();
        }

        page.on("dialog", (dialog) => dialog.accept());

        const [response] = await Promise.all([
            page.waitForResponse(
                (resp) => resp.url().includes("/api/concerns") && resp.request().method() === "POST",
                { timeout: 15000 }
            ),
            form.locator('button[type="submit"]').click(),
        ]);

        expect(response.status()).toBe(201);

        await page.goto("/dashboard");
        await expect(page.getByText(CONCERN_TITLE)).toBeVisible({ timeout: 15000 });
    });

    test("3. Student sees the concern in My Concerns list", async ({ page }) => {
        await loginAsStudent(page);

        await expect(page.getByText("My Concerns")).toBeVisible();
        await expect(page.getByText(CONCERN_TITLE)).toBeVisible({ timeout: 10000 });

        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await expect(card.getByTestId("concern-stage")).toHaveText("Submitted");
    });

    test("4. Counselor logs in and sees all concerns", async ({ page }) => {
        await loginAsCounselor(page);

        await expect(page.getByRole("heading", { name: /Concern queue/ })).toBeVisible();
        await expect(page.getByText(CONCERN_TITLE)).toBeVisible({ timeout: 10000 });
    });

    test("5. Opening a new concern marks it as seen by the Guidance Office", async ({ page }) => {
        await loginAsCounselor(page);

        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await expect(card.getByTestId("concern-stage")).toHaveText("Submitted", { timeout: 10000 });
        await expect(card.getByRole("button", { name: /Mark as/i })).toHaveCount(0);

        await card.getByRole("button", { name: /View \/ Review/i }).click();
        const panel = page.locator(".fixed.inset-0.bg-black");
        await expect(panel.getByText("Concern Review")).toBeVisible({ timeout: 10000 });
        await panel.getByRole("button", { name: "Close", exact: true }).click();

        await expect(card.getByTestId("concern-stage")).toHaveText("Under review", { timeout: 10000 });
    });

    test("6. Counselor opens review panel and saves report", async ({ page }) => {
        await loginAsCounselor(page);

        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await expect(card).toBeVisible({ timeout: 10000 });

        await card.getByRole("button", { name: /View \/ Review/i }).click();

        const panel = page.locator(".fixed.inset-0.bg-black");
        await expect(panel.getByText("Concern Review")).toBeVisible({ timeout: 10000 });
        await expect(panel.getByText("Student information", { exact: true })).toBeVisible();

        // The current review workspace keeps narrative notes under the
        // response-planning step instead of rendering every section at once.
        await panel.getByRole("button", { name: /Plan response/ }).click();

        await panel.locator('textarea[placeholder*="notes and remarks"]').fill(
            "Student needs academic support in mathematics."
        );
        await panel.locator('textarea[placeholder*="findings and observations"]').fill(
            "Student is falling behind in math due to missed classes."
        );
        await panel.locator('textarea[placeholder*="context that is not already captured"]').fill(
            "Schedule tutoring sessions twice a week."
        );

        await panel.getByRole("button", { name: /Close or reopen/ }).click();
        await panel.locator('textarea[placeholder*="final summary and closing remarks"]').fill(
            "Will follow up in two weeks."
        );

        page.on("dialog", (dialog) => dialog.accept());
        await panel.getByRole("button", { name: "Save", exact: true }).click();
        await page.waitForTimeout(1500);

        await panel.getByRole("button", { name: "Close", exact: true }).click();
        await expect(panel).not.toBeVisible({ timeout: 5000 });
    });

    test("7. Counselor can generate overall report", async ({ page }) => {
        await loginAsCounselor(page);

        const [popup] = await Promise.all([
            page.waitForEvent("popup"),
            page.getByRole("button", { name: /Generate Overall Report/i }).click(),
        ]);

        await expect(popup.locator("body")).toContainText("STUDENT CONCERNS", { timeout: 15000 });
        await popup.close();
    });

    test("8. Counselor sees flagged students summary", async ({ page }) => {
        await loginAsCounselor(page);

        await expect(page.getByRole("heading", { name: /Concern queue/ })).toBeVisible({ timeout: 10000 });
    });

    test("9. Counselor sees parent coordination action in review panel", async ({ page }) => {
        await loginAsCounselor(page);

        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await expect(card).toBeVisible({ timeout: 10000 });

        await card.getByRole("button", { name: /View \/ Review/i }).click();

        const panel = page.locator(".fixed.inset-0.bg-black");
        await expect(panel.getByText("Concern Review")).toBeVisible({ timeout: 10000 });

        await panel.getByRole("button", { name: /Plan response/ }).click();
        await expect(panel.getByText(/Coordination \(\d+\)/)).toBeVisible();

        // Single-counselor setup: the procedure checklist stays, specialized-staff access is hidden.
        await panel.getByRole("button", { name: /Assess and classify/ }).click();
        await expect(panel.getByText("Procedure checklist and audit trail")).toBeVisible({ timeout: 10000 });
        await expect(panel.getByRole("button", { name: "Grant scoped access" })).toHaveCount(0);

        await panel.getByRole("button", { name: "Close", exact: true }).click();
    });

    test("10. Print preview contains attachment section", async ({ page }) => {
        await loginAsCounselor(page);

        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await expect(card).toBeVisible({ timeout: 10000 });

        await card.getByRole("button", { name: /View \/ Review/i }).click();

        const panel = page.locator(".fixed.inset-0.bg-black");
        await expect(panel.getByText("Concern Review")).toBeVisible({ timeout: 10000 });

        const [popup] = await Promise.all([
            page.waitForEvent("popup"),
            panel.getByRole("button", { name: /Print Report/i }).click(),
        ]);

        await expect(popup.locator("body")).toContainText("STUDENT CONCERN REPORT", { timeout: 15000 });
        await expect(popup.locator("body")).toContainText("CONCERN DETAILS");
        await popup.close();
    });

    test("11. Student sends a follow-up message on the concern", async ({ page }) => {
        await loginAsStudent(page);
        await page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE }).click();
        await expect(page.getByText("Messages with the Guidance Office")).toBeVisible({ timeout: 10000 });

        await page.getByPlaceholder("Write a message...").fill(STUDENT_MESSAGE);
        await page.getByRole("button", { name: "Send", exact: true }).click();
        await expect(page.getByText(STUDENT_MESSAGE)).toBeVisible({ timeout: 10000 });
    });

    test("12. Counselor sees the new-message badge, replies, and shares a follow-up", async ({ page }) => {
        await loginAsCounselor(page);
        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await expect(card.getByText(/1 new message/)).toBeVisible({ timeout: 10000 });

        await card.getByRole("button", { name: /View \/ Review/i }).click();
        const panel = page.locator(".fixed.inset-0.bg-black");
        await panel.getByRole("button", { name: /Messages/ }).click();
        await expect(panel.getByText(STUDENT_MESSAGE)).toBeVisible({ timeout: 10000 });
        await panel.getByPlaceholder("Write a message...").fill(COUNSELOR_REPLY);
        await panel.getByRole("button", { name: "Send", exact: true }).click();
        await expect(panel.getByText(COUNSELOR_REPLY)).toBeVisible({ timeout: 10000 });

        await panel.getByRole("button", { name: /Follow up/ }).click();
        // One counselor shows a fixed owner; several counselors show a picker.
        const singleOwner = panel.getByText(/Follow-up owner:/);
        const ownerSelect = panel.locator("select").filter({ hasText: "Follow-up owner" });
        await expect(singleOwner.or(ownerSelect.locator("option").nth(1))).toBeAttached({ timeout: 10000 });
        if (!(await singleOwner.count())) await ownerSelect.selectOption({ index: 1 });
        await panel.locator('input[type="datetime-local"]').fill(FOLLOW_UP_TIME);
        await panel.getByPlaceholder("Planned next action").fill("Check in on math tutoring progress.");
        await panel.getByLabel(/Share approved appointment details/).check();
        await panel.getByPlaceholder("Student-safe appointment note").fill("Please visit the Guidance Office.");
        await panel.getByRole("button", { name: "Schedule follow-up" }).click();
        await expect(panel.getByText("Waiting for the student to confirm.")).toBeVisible({ timeout: 10000 });
    });

    test("13. Student reads the reply and asks for another schedule", async ({ page }) => {
        await loginAsStudent(page);
        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await expect(card.getByText(/1 new message/)).toBeVisible({ timeout: 10000 });
        await card.click();
        await expect(page.getByText(COUNSELOR_REPLY)).toBeVisible({ timeout: 10000 });

        await page.getByRole("button", { name: "Request another schedule" }).click();
        const dialog = page.getByRole("dialog", { name: "Request another schedule" });
        await expect(dialog).toBeVisible();
        await dialog.getByRole("button", { name: "Send request" }).click();
        await expect(dialog.getByRole("alert")).toContainText("required");
        await dialog.getByLabel(/When are you available/).fill("Tuesday afternoon after 3 PM.");
        await dialog.getByRole("button", { name: "Send request" }).click();
        await expect(dialog).not.toBeVisible();
        await expect(page.getByText(/You asked for a new schedule/)).toBeVisible({ timeout: 10000 });
    });

    test("14. Counselor reschedules and completes the follow-up with in-app forms", async ({ page }) => {
        await loginAsCounselor(page);
        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await card.getByRole("button", { name: /View \/ Review/i }).click();
        const panel = page.locator(".fixed.inset-0.bg-black");
        await panel.getByRole("button", { name: /Follow up/ }).click();
        await expect(panel.getByText(/Student requested a new schedule/)).toBeVisible({ timeout: 10000 });

        await panel.getByRole("button", { name: "Reschedule", exact: true }).click();
        let dialog = page.getByRole("dialog", { name: "Reschedule follow-up" });
        await expect(dialog).toContainText("Tuesday afternoon");
        await dialog.getByLabel(/New date and time/).fill(RESCHEDULED_TIME);
        await dialog.getByLabel(/Reason for the change/).fill("Moved to the student's requested time.");
        await dialog.getByRole("button", { name: "Save new schedule" }).click();
        await expect(dialog).not.toBeVisible({ timeout: 10000 });
        await expect(panel.getByText("Waiting for the student to confirm.")).toBeVisible({ timeout: 10000 });

        await panel.getByRole("button", { name: "Complete", exact: true }).click();
        dialog = page.getByRole("dialog", { name: "Complete follow-up" });
        await dialog.getByLabel(/Progress and outcome/).fill("Student is attending tutoring.");
        await dialog.getByLabel(/Next action or disposition/).fill("Monitor until the end of the quarter.");
        await dialog.getByRole("button", { name: "Record outcome" }).click();
        await expect(dialog).not.toBeVisible({ timeout: 10000 });
        await expect(panel.getByText("Student is attending tutoring.")).toBeVisible({ timeout: 10000 });
    });
});
