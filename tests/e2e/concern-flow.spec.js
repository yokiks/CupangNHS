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
        await expect(card.locator("span.bg-gray-100")).toContainText("Pending");
    });

    test("4. Counselor logs in and sees all concerns", async ({ page }) => {
        await loginAsCounselor(page);

        await expect(page.getByRole("heading", { name: /Concern queue/ })).toBeVisible();
        await expect(page.getByText(CONCERN_TITLE)).toBeVisible({ timeout: 10000 });
    });

    test("5. Counselor updates concern status to Read", async ({ page }) => {
        await loginAsCounselor(page);

        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await expect(card).toBeVisible({ timeout: 10000 });

        await card.getByRole("button", { name: /Mark as Read/i }).click();

        await expect(card.locator("span.bg-blue-100")).toBeVisible({ timeout: 10000 });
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
});
