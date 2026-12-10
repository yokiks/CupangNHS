import { test, expect } from "@playwright/test";
import { mkdirSync, renameSync } from "node:fs";
import { center, createRecorder, overlayScript, point, rpcAs, type, userIdOf } from "./recorder.js";

// Records the narrated guidance counselor tutorial:
//   npm run tutorial:counselor   (records, then mixes the voice-over into an MP4)
// Before recording, a setup browser creates the sample data the counselor
// works on: two pending registrations, a student with three concerns (one
// urgent, one with a withdrawal request) and a revalidation request. Student
// steps during the recording happen off camera and are cut out.
// Uses .env.e2e like the e2e tests. Afterwards, clear the test data with
// tests/e2e/cleanup-test-data.sql (the addresses are cupangnhs+e2e...).

const ts = Date.now();
const tag = String(ts).slice(-4);
const INBOX = process.env.E2E_GMAIL_INBOX;
const PASSWORD = `Tutorial-${String(ts).slice(-6)}!`;
const COUNSELOR_USERNAME = process.env.E2E_COUNSELOR_USERNAME;
const COUNSELOR_PASSWORD = process.env.E2E_COUNSELOR_PASSWORD;
const SURNAMES = ["Reyes", "Garcia", "Ramos", "Mendoza", "Torres", "Aquino", "Bautista", "Navarro", "Villanueva", "Santos"];
const surname = (offset) => SURNAMES[(ts + offset) % SURNAMES.length];

let seq = 0;
const person = (firstName, lastName, grade, section) => {
    seq += 1;
    return {
        firstName, lastName, grade, section,
        email: `${INBOX}+e2etutorial${seq}c${ts}@gmail.com`,
        parentEmail: `${INBOX}+e2etutorialparent${seq}c${ts}@gmail.com`,
        lrn: `109323${String(ts + seq * 7).slice(-6)}`,
        username: `${firstName.toLowerCase()}.${lastName.toLowerCase()}${tag}`,
    };
};
const ANA = person("Ana", surname(0), "8", "Sampaguita");
const CARLO = person("Carlo", surname(3), "9", "Rizal");
const JUAN = person("Juan", "Dela Cruz", "7", "Mabini");
const LITO = person("Lito", surname(6), "10", "Bonifacio");

const C1 = `Hindi ako makahabol sa Science (TEST ${tag})`;
const C2 = `May nananakit sa akin sa CR (TEST ${tag})`;
const C3 = `Madalas akong ma-late (TEST ${tag})`;

const localInput = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const SAFE = { immediateDanger: "no", selfHarm: "no", violenceThreat: "no", suspectedAbuse: "no", urgentHelp: "no", otherUrgentSafety: "no" };

// ------------------------------------------------------------- setup helpers
async function registerViaUi(browser, p) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/register");
    await page.getByRole("button", { name: "Continue to Registration" }).click();
    await page.fill('input[name="firstName"]', p.firstName);
    await page.fill('input[name="lastName"]', p.lastName);
    await page.fill('input[name="email"]', p.email);
    await page.selectOption('select[name="gradeLevel"]', p.grade);
    await page.fill('input[name="section"]', p.section);
    await page.fill('input[name="lrn"]', p.lrn);
    await page.fill('input[name="parentName"]', `Maria ${p.lastName}`);
    await page.fill('input[name="parentEmail"]', p.parentEmail);
    await page.fill('input[name="parentContact"]', "09171234567");
    await page.locator('input[type="file"]').setInputFiles("public/images/cunhs_logo.png");
    await page.fill('input[name="username"]', p.username);
    await page.fill('input[name="password"]', PASSWORD);
    await page.fill('input[name="confirmPassword"]', PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/login/);
    await context.close();
}

async function signIn(browser, username, password) {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("dialog", (d) => d.accept());
    await page.goto("/login");
    await page.fill("#identifier", username);
    await page.fill("#password", password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/(dashboard|revalidation)/);
    return { context, page };
}

async function approveViaUi(page, username) {
    await page.goto("/dashboard");
    const row = page
        .locator("div.border-gray-200", { hasText: `Username: ${username}` })
        .filter({ has: page.getByRole("button", { name: "Approve", exact: true }) });
    await row.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByText("Action completed successfully.")).toBeVisible();
    await expect(row).toHaveCount(0);
}

async function submitConcern(page, params) {
    return rpcAs(page, "submit_concern", {
        p_other_category_detail: null, p_incident_location: null, p_additional_information: null,
        p_involved_persons: [], p_safety_responses: SAFE, ...params,
    });
}

async function setup(browser) {
    const office = await signIn(browser, COUNSELOR_USERNAME, COUNSELOR_PASSWORD);
    for (const p of [ANA, CARLO, JUAN, LITO]) await registerViaUi(browser, p);
    await approveViaUi(office.page, ANA.username);
    await approveViaUi(office.page, CARLO.username);

    // Ana: one routine concern with an attachment, an urgent one, one she wants withdrawn.
    const ana = await signIn(browser, ANA.username, PASSWORD);
    await ana.page.getByRole("button", { name: /Submit New Concern/i }).click();
    const form = ana.page.locator("form").filter({ hasText: "Submit Concern" });
    await form.getByRole("radio", { name: "Academic & Career" }).click();
    await form.getByRole("radio", { name: /Academic concern/i }).click();
    await form.locator('input[type="text"]').first().fill(C1);
    await form.locator("textarea").first().fill(
        "Nahihirapan po ako sa Science. Hindi ko po maintindihan ang mga lesson at bumaba ang grades ko ngayong quarter. Nahihiya po akong magtanong sa klase.");
    const when = new Date(Date.now() - 3 * 86400000);
    when.setHours(10, 0, 0, 0);
    await ana.page.locator("#incidentOccurredAt").fill(localInput(when));
    await ana.page.locator("#incidentLocation").fill("Science classroom");
    const safety = form.getByTestId("safety-gate").locator("fieldset");
    for (let i = 0; i < await safety.count(); i += 1) await safety.nth(i).getByRole("radio", { name: "No", exact: true }).check();
    await ana.page.getByPlaceholder("Search by name or LRN...").fill(CARLO.lastName);
    await ana.page.getByRole("button", { name: new RegExp(`Carlo ${CARLO.lastName}`) }).first().click();
    await ana.page.getByLabel(`Role of Carlo ${CARLO.lastName}`).selectOption("witness");
    await form.locator('input[type="file"]').setInputFiles("public/images/campus.jpg");
    const [res] = await Promise.all([
        ana.page.waitForResponse((r) => r.url().includes("/rest/v1/rpc/submit_concern")),
        form.locator('button[type="submit"]').click(),
    ]);
    const c1 = (await res.json()).id;
    await expect(ana.page.getByText(C1)).toBeVisible();
    await rpcAs(ana.page, "post_concern_message", { p_concern_id: c1, p_body: "Puwede po ba akong magpaturo tuwing lunch break?", p_internal: false, p_files: [] });

    await submitConcern(ana.page, {
        p_title: C2, p_category: "bullying",
        p_description: "May grupo po ng estudyante na nananakit at nagbabanta sa akin sa CR tuwing recess. Natatakot po akong pumasok bukas.",
        p_incident_occurred_at: new Date(Date.now() - 86400000).toISOString(), p_incident_location: "CR sa 2nd floor",
        p_safety_responses: { ...SAFE, immediateDanger: "yes", violenceThreat: "yes", urgentHelp: "yes" },
    });
    const c3 = await submitConcern(ana.page, {
        p_title: C3, p_category: "attendance", p_incident_occurred_at: null,
        p_description: "Madalas po akong ma-late dahil malayo ang bahay namin at walang masakyan sa umaga.",
    });
    await rpcAs(ana.page, "request_concern_withdrawal", { p_concern_id: c3.id, p_reason: "Nakausap na po ng magulang ko ang adviser ko. Okay na po." });

    // Carlo: asked to revalidate, then submits his request.
    const carloId = await (async () => {
        const carlo = await signIn(browser, CARLO.username, PASSWORD);
        const id = await userIdOf(carlo.page);
        await carlo.context.close();
        return id;
    })();
    await rpcAs(office.page, "set_student_account_status", { p_student_id: carloId, p_status: "pending_revalidation" });
    await rpcAs(office.page, "allow_revalidation_submission", { p_student_id: carloId });
    const carlo = await signIn(browser, CARLO.username, PASSWORD);
    await carlo.page.goto("/revalidation");
    const grade = carlo.page.locator("#gradeLevel");
    if (await grade.evaluate((el) => el.tagName === "SELECT")) await grade.selectOption({ index: 0 });
    await carlo.page.fill("#section", "Luna");
    await carlo.page.locator('input[type="file"]').setInputFiles("public/images/cunhs_logo.png");
    await carlo.page.getByRole("button", { name: "Upload and Request Approval" }).click();
    await expect(carlo.page.getByText("Revalidation request submitted")).toBeVisible();
    await carlo.context.close();
    await office.context.close();
    return { ana, c1 };
}

// Shows a report that the app opens in a new window inside the recorded page.
async function showPopup(page, trigger, seconds, rec, caption, voice) {
    const [popup] = await Promise.all([page.waitForEvent("popup"), trigger()]);
    await popup.waitForLoadState();
    await popup.waitForTimeout(800);
    const html = await popup.content();
    await popup.close();
    const back = page.url();
    await page.setContent(html);
    await page.evaluate(() => document.body.scrollIntoView());
    await rec.say(caption, { voice, wait: false });
    for (let i = 0; i < seconds; i += 1) {
        await page.waitForTimeout(1000);
        if (i % 2 === 1) await page.mouse.wheel(0, 400);
    }
    await rec.waitVoice();
    await page.goto(back);
}

test("Counselor tutorial", async ({ browser }) => {
    const { ana, c1 } = await setup(browser);

    const rec = createRecorder("counselor");
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir: "test-results/tutorial/raw", size: { width: 1280, height: 720 } },
    });
    await context.addInitScript(overlayScript);
    const page = await context.newPage();
    rec.start(page);
    page.on("dialog", (dialog) => dialog.accept());
    const { say, offscreen } = rec;
    const panel = page.getByRole("dialog", { name: "Concern Review", exact: true });
    const tab = (name) => panel.getByRole("navigation", { name: "Concern review sections" }).getByRole("button", { name });
    const formDialog = (title) => page.getByRole("dialog", { name: title });
    const card = (title) => page.locator("div.border.rounded-xl", { hasText: title }).filter({ has: page.getByRole("button", { name: /View \/ Review/i }) });
    const openCase = async (title) => {
        await page.getByLabel("Search concerns").fill(`TEST ${tag}`);
        const c = card(title);
        await center(c);
        await point(c.getByRole("button", { name: /View \/ Review/i }), 700);
        await c.getByRole("button", { name: /View \/ Review/i }).click();
        await expect(panel.getByText("Concern Review")).toBeVisible();
    };

    try {
        // ---------------------------------------------------------------- Intro
        await page.goto("/login");
        await page.waitForTimeout(600);
        await say("Cupang NHS Student Concern System<br>Tutorial para sa Guidance Counselor",
            { voice: "Maligayang pagdating sa tutorial para sa mga Guidance Counselor ng Cupang National High School Student Concern System." });
        await say("<b>Step 1: Mag-login</b><br>Ang counselor account ay ibinibigay ng paaralan.",
            { voice: "Step 1. Mag-login. Ang counselor account ay ibinibigay ng paaralan. Sa parehong login page ng mga student, ilagay ang username at password.", wait: false });
        await type(page.locator("#identifier"), COUNSELOR_USERNAME);
        await type(page.locator("#password"), COUNSELOR_PASSWORD, 20);
        await rec.waitVoice();
        await page.click('button[type="submit"]');
        await expect(page).toHaveURL(/\/dashboard/);
        await page.waitForTimeout(1500);

        // ------------------------------------------------------- Dashboard
        await say("<b>Step 2: Ang Counselor Dashboard</b><br>Dalawang bahagi: Account and enrollment review, at ang Concern queue.",
            { voice: "Step 2. Ito ang Counselor Dashboard. May dalawang bahagi ito. Sa itaas ang Account and enrollment review. Sa ibaba ang Concern queue. Unahin ang account review para walang student na naghihintay makapag-login." });
        await point(page.getByRole("link", { name: "School Years" }).filter({ visible: true }), 1200);

        // ------------------------------------------------ Registration review
        const regHeading = page.getByRole("heading", { name: "Student Registration Review" });
        await center(regHeading);
        await say("<b>Step 3: Student Registration Review</b><br>Suriin ang school ID bago i-approve.",
            { voice: "Step 3. Student Registration Review. Dito lumalabas ang mga bagong registration. Buksan ang uploaded school ID at tiyaking tugma ito sa pangalan, LRN, grade at section ng student." });
        const juanRow = page.locator("div.border-gray-200", { hasText: `Username: ${JUAN.username}` }).filter({ has: page.getByRole("button", { name: "Approve", exact: true }) });
        await point(juanRow, 2000);
        const viewId = juanRow.getByRole("button", { name: /View Registration School ID/ });
        await point(viewId, 600);
        await viewId.click();
        const viewer = page.locator('[aria-labelledby="file-viewer-title"]');
        await expect(viewer).toBeVisible();
        await page.waitForTimeout(3000);
        await viewer.getByRole("button", { name: "Close" }).click();
        await page.waitForTimeout(600);
        await say("Pindutin ang <b>Approve</b> para makapag-login ang student.", { wait: false });
        await point(juanRow.getByRole("button", { name: "Approve", exact: true }));
        await juanRow.getByRole("button", { name: "Approve", exact: true }).click();
        await expect(page.getByText("Action completed successfully.")).toBeVisible();
        await rec.waitVoice();

        const litoRow = page.locator("div.border-gray-200", { hasText: `Username: ${LITO.username}` }).filter({ has: page.getByRole("button", { name: "Reject", exact: true }) });
        await say("Kung hindi tugma ang ID, pindutin ang <b>Reject</b> at ilagay ang dahilan. Makikita ito ng student para maitama niya.",
            { voice: "Kung hindi tugma o hindi malinaw ang ID, pindutin ang Reject at isulat ang dahilan. Makikita ito ng student para alam niya kung ano ang itatama.", wait: false });
        await point(litoRow, 1000);
        await litoRow.getByRole("button", { name: "Reject", exact: true }).click();
        const rejectDialog = formDialog("Reject registration");
        await type(rejectDialog.getByLabel(/Reason for rejection/), "Malabo ang larawan ng school ID. Paki-upload ng mas malinaw na kopya.", 25);
        await rec.waitVoice();
        await rejectDialog.getByRole("button", { name: "Reject", exact: true }).click();
        await expect(rejectDialog).toHaveCount(0);
        await page.waitForTimeout(1500);

        // ------------------------------------------------ Revalidation review
        const revalHeading = page.getByRole("heading", { name: "Enrollment Revalidation Review" });
        await center(revalHeading);
        await say("<b>Step 4: Enrollment Revalidation Review</b>",
            { voice: "Step 4. Enrollment Revalidation Review. Tuwing bagong school year, kinukumpirma ng mga returning student ang kanilang enrollment. Ang Awaiting Student Submission ay mga hindi pa nagpapasa. Ang Pending Revalidation Review ay naghihintay ng desisyon mo." });
        const carloRow = page.locator("div", { hasText: CARLO.username }).filter({ has: page.getByRole("button", { name: "Approve", exact: true }) }).last();
        await say("Ihambing ang dating enrollment sa bagong grade, section at proof. Suriing mabuti ang may markang <b>Manual Review</b>.",
            { voice: "Ihambing ang dating enrollment sa bagong grade, section, at uploaded proof. Kapag may markang Catch-up o Manual Review, suriing mabuti ang proof bago mag-approve.", wait: false });
        await point(carloRow, 2500);
        await rec.waitVoice();
        await carloRow.getByRole("button", { name: "Approve", exact: true }).click();
        const confirmReval = formDialog("Approve revalidation?");
        await page.waitForTimeout(800);
        await confirmReval.getByRole("button", { name: "Approve", exact: true }).click();
        await expect(confirmReval).toHaveCount(0);
        await page.waitForTimeout(1500);

        // --------------------------------------------- Account management
        const accHeading = page.getByRole("heading", { name: "Student Account Management" });
        await center(accHeading);
        await say("<b>Step 5: Student Account Management</b><br>Palitan ang status, i-archive, o tingnan ang account ng student.",
            { voice: "Step 5. Student Account Management. Dito makikita ang lahat ng student account. Puwedeng palitan ang status sa Active, Inactive, Graduated, o Transferred, at pindutin ang Update." });
        const juanAcc = page.locator("div.rounded-xl", { hasText: `Username: ${ANA.username}` }).filter({ has: page.getByRole("button", { name: "View Account" }) }).last();
        await point(juanAcc, 1500);
        await say("Pindutin ang <b>View Account</b> para makita ang profile, mga concern at enrollment history.", { wait: false });
        await juanAcc.getByRole("button", { name: "View Account" }).click();
        await page.waitForTimeout(2000);
        const hist = page.getByRole("heading", { name: "Enrollment Validation History" });
        if (await hist.count()) await point(hist, 2500);
        await rec.waitVoice();
        await say("Ang <b>Archive</b> ay nagla-lock ng account pero naitatago ang records. Puwede itong ibalik gamit ang <b>Restore to Inactive</b>.",
            { voice: "Kapag kailangang i-archive ang isang account, pindutin ang Archive at ilagay ang dahilan. Hindi na makakapag-login ang student, pero buo pa rin ang records. Puwede itong ibalik gamit ang Restore to Inactive." });
        await page.goBack();
        await page.waitForTimeout(1500);

        // -------------------------------------------------- Concern queue
        const queue = page.getByRole("heading", { name: /Concern queue/ });
        await center(queue);
        await say("<b>Step 6: Ang Concern Queue</b><br>Lahat ng concern, may bilang ng bago, in progress, resolved at urgent.",
            { voice: "Step 6. Ang Concern Queue. Nandito ang lahat ng concern. Ipinapakita ng Workspace overview ang bilang ng bago, in progress, resolved, urgent alerts, at follow-ups na due. Pindutin ang View cases para i-filter." });
        await page.mouse.wheel(0, 350);
        await page.waitForTimeout(1500);
        await say("Gamitin ang <b>Quick views</b>, filters at search. Unahin ang may <b>Urgent</b>!",
            { voice: "Gamitin ang Quick views, ang filters, at ang search box para mahanap ang concern. Laging unahin ang mga may markang Urgent, awaiting acknowledgment.", wait: false });
        const urgentBadge = card(C2).getByText(/Urgent/i).first();
        await page.getByLabel("Search concerns").fill(`TEST ${tag}`);
        await page.waitForTimeout(1500);
        if (await urgentBadge.count()) await point(urgentBadge, 2000);
        await rec.waitVoice();

        // -------------------------------------------------- Urgent alert
        await say("<b>Step 7: Urgent alert</b><br>Itala ang agarang aksyon, tapos <b>Acknowledge urgent alert</b>.",
            { voice: "Step 7. Pag-handle ng urgent alert. Buksan ang urgent na concern. Lumabas ito dahil sumagot ang student ng Yes sa isang safety question.", wait: false });
        await openCase(C2);
        await rec.waitVoice();
        const initial = panel.locator("#urgentInitialAction");
        await say("Sa <b>Initial action taken</b>, isulat ang agarang ginawa: pagkausap, safeguarding o referral.", { wait: false });
        await type(initial, "Kinausap ang student sa Guidance Office at ipinaalam sa adviser at school head. Binantayan ang CR tuwing recess.", 15);
        await rec.waitVoice();
        const ack = panel.getByRole("button", { name: "Acknowledge urgent alert" });
        await point(ack);
        await ack.click();
        await expect(panel.getByText("Urgent alert acknowledged")).toBeVisible();
        await say("Ang pag-acknowledge ay hindi kapalit ng assessment. Gagawin pa rin ang buong review.",
            { voice: "Tandaan, ang pag-acknowledge ay hindi kapalit ng assessment. Kailangan pa ring i-review at i-assess ang case." });
        await panel.getByRole("button", { name: "Close", exact: true }).click();

        // --------------------------------------------- Case review: intake
        await say("<b>Step 8: Pag-review ng case</b>", { voice: "Step 8. Pag-review ng isang case, mula simula hanggang dulo. Buksan natin ang concern ni Ana tungkol sa Science.", wait: false });
        await openCase(C1);
        await rec.waitVoice();
        await say("Opening a new concern tells the student it has been seen.",
            { voice: "Kapag binuksan mo ang bagong concern, malalaman ng student na nakita na ito ng Guidance Office. Nasa itaas ang buod ng case, at ang Recommended next step na nagsasabi kung ano ang kailangan ngayon." });
        await point(panel.getByLabel("Recommended next step"), 2000);
        await say("Sundan ang mga tab: <b>1 Review intake</b> → <b>2 Assess</b> → <b>3 Plan response</b> → <b>4 Follow up</b> → <b>5 Close</b>.",
            { voice: "Sundan ang mga tab ayon sa pagkakasunod: Review intake, Assess and classify, Plan response, Follow up, at Close or reopen. May hiwalay na tab para sa Messages." });
        await point(panel.getByRole("navigation", { name: "Concern review sections" }), 1500);
        await say("<b>1 Review intake</b>: basahin ang salaysay, involved students, attachments at safety answers.", { wait: false });
        for (let i = 0; i < 5; i += 1) {
            await panel.evaluate((el) => el.scrollBy(0, 330));
            await page.waitForTimeout(1100);
        }
        await rec.waitVoice();

        // ------------------------------------------------ Assess and classify
        await panel.evaluate((el) => el.scrollTo(0, 0));
        await tab(/Assess and classify/).click();
        await page.waitForTimeout(1200);
        await say("<b>2 Assess and classify</b><br>Kusang na-a-assign ang case kapag iisa ang counselor.",
            { voice: "Sa Assess and classify, kusang na-a-assign ang case kapag iisa lang ang active na guidance counselor. May handang draft ng assessment mula sa report, sa English o Tagalog. Puwede itong i-regenerate." });
        const assess = panel.locator("section", { hasText: "Assess risk and set the response" });
        await center(assess);
        await say("Piliin ang <b>Severity</b> at <b>Confidentiality</b>, ipaliwanag, i-check ang safety review, at <b>Save assessment</b>.", { wait: false });
        const sev = assess.getByLabel(/Severity \*/);
        await point(sev, 600);
        await sev.selectOption("moderate");
        const rationale = assess.getByLabel(/Internal severity rationale/);
        if (!(await rationale.inputValue())) await type(rationale, "Bumaba ang grades at nahihiyang magtanong; walang safety risk.", 15);
        const summary = assess.getByLabel(/Case assessment summary/);
        if (!(await summary.inputValue())) await type(summary, "Academic difficulty sa Science; kailangan ng tutoring at pagsubaybay.", 15);
        const deadline = new Date(Date.now() + 5 * 86400000);
        deadline.setHours(16, 0, 0, 0);
        await assess.locator('input[type="datetime-local"]').fill(localInput(deadline));
        await assess.getByRole("checkbox").check();
        const saveAssess = assess.getByRole("button", { name: "Save assessment" });
        await point(saveAssess);
        await saveAssess.click();
        await page.waitForTimeout(2000);
        await rec.waitVoice();

        const routing = panel.locator("section", { hasText: "Case type and routing" });
        await center(routing);
        await say("Sa <b>Case type and routing</b>, piliin ang special classification kung angkop, gaya ng Anti-Bullying o Child Protection, may dahilan bawat isa.",
            { voice: "Sa Case type and routing, piliin ang espesyal na classification kung angkop, gaya ng Anti-Bullying, Child Protection, o Mental Health and Well-Being, at isulat ang dahilan. Wala nito sa case na ito." });

        const procs = panel.locator("section", { hasText: "Applicable procedures and references" });
        await center(procs);
        await say("Kumpirmahin, tanggalin, o magdagdag ng procedures. Kailangan ng dahilan.",
            { voice: "Sa Applicable procedures, kumpirmahin o tanggalin ang mga mungkahing procedure, o magdagdag ng bago. Laging may kasamang dahilan.", wait: false });
        for (let guard = 0; guard < 8; guard += 1) {
            const pending = procs.locator("div.rounded-lg, div.rounded-xl").filter({ has: page.getByRole("button", { name: "Confirm", exact: true }) })
                .filter({ hasNot: page.getByText(/^(confirmed|completed|removed)$/) }).first();
            if (!(await pending.count())) break;
            await center(pending);
            const reason = pending.locator("input").first();
            await reason.fill("Angkop sa academic concern ng student.");
            await pending.getByRole("button", { name: "Confirm", exact: true }).click();
            await page.waitForTimeout(1500);
        }
        await rec.waitVoice();

        const checklist = panel.locator("section", { hasText: /Procedure checklist|procedure checkpoints/ });
        await center(checklist);
        await say("Tapusin ang <b>procedure checkpoints</b>; may completion note ang bawat isa.",
            { voice: "Sa procedure checklist, i-check ang bawat checkpoint kapag tapos na, at maglagay ng completion note.", wait: false });
        const procSelect = checklist.locator("select").last();
        const procCount = await procSelect.locator("option").count();
        const completeCheckpoints = async (limit) => {
            for (let guard = 0; guard < limit; guard += 1) {
                const box = checklist.locator('input[type="checkbox"]:not(:checked)').first();
                if (!(await box.count())) break;
                await center(box);
                await box.click();
                const d = formDialog("Complete checkpoint");
                await d.locator("textarea").fill("Natapos ayon sa proseso.");
                await d.getByRole("button", { name: "Mark complete" }).click();
                await expect(d).toHaveCount(0);
                await page.waitForTimeout(400);
            }
        };
        // Two checkpoints on camera; the rest are the same clicks, done off camera.
        await procSelect.selectOption({ index: 0 });
        await page.waitForTimeout(800);
        await completeCheckpoints(2);
        await rec.waitVoice();
        await offscreen(async () => {
            for (let p = 0; p < procCount; p += 1) {
                await procSelect.selectOption({ index: p });
                await page.waitForTimeout(600);
                await completeCheckpoints(12);
            }
        });
        await rec.waitVoice();

        // --------------------------------------------------- Plan response
        await panel.evaluate((el) => el.scrollTo(0, 0));
        await tab(/Plan response/).click();
        await page.waitForTimeout(1000);
        await say("<b>3 Plan response</b><br>Interventions, referrals at coordination. Walang contact na awtomatiko.",
            { voice: "Sa Plan response, itinatala ang interventions, referrals, at coordination. Tandaan, walang contact sa ibang tao na awtomatiko. Nangyayari lang ito kapag itinala mo." });
        await say("Magdagdag ng <b>intervention</b>: uri, plano, target outcome, tapos <b>Planned</b> o <b>Start now</b>.", { wait: false });
        await type(panel.getByPlaceholder("Intervention type"), "Peer tutoring sa Science", 25);
        await type(panel.getByPlaceholder("Plan", { exact: true }), "Tutoring tuwing lunch break, dalawang beses kada linggo.", 12);
        await type(panel.getByPlaceholder("Target outcome"), "Makahabol sa lessons at tumaas ang grade.", 12);
        const status = panel.locator("select").filter({ hasText: "Start now" });
        await status.selectOption("in_progress");
        await rec.waitVoice();
        await panel.getByRole("button", { name: "Add intervention" }).click();
        await page.waitForTimeout(1800);
        const complete = panel.getByRole("button", { name: "Complete", exact: true }).first();
        await say("Kapag tapos na, pindutin ang <b>Complete</b> at isulat ang outcome.", { wait: false });
        await point(complete);
        await complete.click();
        let d = page.getByRole("dialog").filter({ hasText: /Mark intervention/ });
        await type(d.locator("textarea"), "Nakahabol na ang student at tumaas ang quiz scores.", 15);
        await d.getByRole("button", { name: "Save" }).click();
        await expect(d).toHaveCount(0);
        await rec.waitVoice();

        await say("Gumawa ng <b>referral plan</b> kung kailangan: destination, dahilan, minimum na impormasyon, at authority o consent.",
            { voice: "Kung kailangan ng referral, buksan ang Referrals at ilagay ang destination, ang dahilan, ang minimum na impormasyong ibabahagi, at ang authority o consent note." });
        await panel.getByText(/^Referrals \(/).click();
        await page.waitForTimeout(1500);
        await panel.getByText(/^Referrals \(/).click();
        await say("Sa <b>Coordination</b>, itala ang bawat taong kinausap. Dito rin ang <b>documented parent/guardian email</b>.",
            { voice: "Sa Coordination, itala ang bawat taong kinausap, kung paano, anong impormasyon ang ibinahagi, at ang napagkasunduan. Dito rin ipinapadala ang documented na email sa magulang o guardian.", wait: false });
        await panel.getByText(/^Coordination \(/).click();
        await page.waitForTimeout(800);
        const coord = panel.locator("details").filter({ has: page.locator("summary", { hasText: /^Coordination \(/ }) });
        await type(coord.getByPlaceholder("Person contacted / intended recipient"), "Science teacher ni Ana", 20);
        await coord.getByPlaceholder("Method (meeting, phone, task)").fill("meeting");
        await coord.getByPlaceholder("Why coordination is/is not appropriate").fill("Para maiayos ang tutoring schedule.");
        await coord.getByPlaceholder("Information disclosed (or none)").fill("Kailangan ng tutoring sa Science.");
        await coord.getByPlaceholder("Authority or consent note").first().fill("Pumayag ang student.");
        await panel.getByRole("button", { name: "Add coordination record" }).click();
        await page.waitForTimeout(1500);
        await rec.waitVoice();
        const emailBtn = panel.getByRole("button", { name: "Send documented parent email" });
        await center(emailBtn);
        await say("Para mag-email sa magulang: dahilan, minimum na impormasyon, authority note, tapos <b>Send documented parent email</b>.", { wait: false });
        const why = panel.getByPlaceholder("Why contact is appropriate");
        await type(why, "Ipaalam ang tutoring plan.", 20);
        await panel.getByPlaceholder("Minimum information disclosed").last().fill("May tutoring sa Science tuwing lunch break.");
        await panel.getByPlaceholder("Authority or consent note").last().fill("Pumayag ang student.");
        await point(emailBtn);
        await emailBtn.click();
        d = page.getByRole("dialog").filter({ hasText: "Email parent/guardian?" });
        await d.getByRole("button", { name: "Send email" }).click();
        await page.waitForTimeout(3000);
        await say("Ipinapadala ito sa magulang ng student at ng bawat involved student. Naitatala ang bawat delivery.",
            { voice: "Ipinapadala ang email sa magulang ng student na nag-report at ng bawat involved student. Naitatala ang bawat pagpapadala, at aabisuhan din ang student." });

        // -------------------------------------------------------- Messages
        await panel.evaluate((el) => el.scrollTo(0, 0));
        await tab(/Messages/).click();
        await page.waitForTimeout(1000);
        await say("<b>Messages</b>: sagutin ang student. I-check ang <b>Internal note</b> para sa Guidance Office lang.",
            { voice: "Sa Messages, mababasa mo ang mensahe ng student at masasagot ito. Kapag nilagyan ng check ang Internal note, makikita lang ito ng Guidance Office.", wait: false });
        await type(panel.getByPlaceholder("Write a message..."), "Oo naman, Ana. Simula Lunes, may tutoring ka tuwing lunch break.", 20);
        await panel.getByRole("button", { name: "Send", exact: true }).click();
        await page.waitForTimeout(1500);
        const internal = panel.getByLabel(/Internal note/);
        await internal.check();
        await type(panel.getByPlaceholder("Internal note (not visible to the student)"), "Bantayan ang grades sa susunod na quarter.", 20);
        await panel.getByRole("button", { name: /Save note/ }).click();
        await page.waitForTimeout(1500);
        await rec.waitVoice();

        // ------------------------------------------------------- Follow up
        await panel.evaluate((el) => el.scrollTo(0, 0));
        await tab(/Follow up/).click();
        await page.waitForTimeout(1000);
        await say("<b>4 Follow up</b><br>Mag-schedule ng follow-up at puwedeng ibahagi sa student.",
            { voice: "Sa Follow up, ilagay ang uri ng session, petsa at oras, at ang susunod na gagawin. Kapag nilagyan ng check ang Share approved appointment details, makikita ito ng student at makakapag-confirm siya.", wait: false });
        const fuWhen = new Date(Date.now() + 2 * 86400000);
        fuWhen.setHours(11, 0, 0, 0);
        await panel.locator('input[type="datetime-local"]').fill(localInput(fuWhen));
        await type(panel.getByPlaceholder("Planned next action"), "Kumustahin ang tutoring.", 20);
        await panel.getByLabel(/Share approved appointment details/).check();
        await panel.getByPlaceholder("Student-safe appointment note").fill("Pumunta sa Guidance Office, Room 104.");
        await panel.getByRole("button", { name: "Schedule follow-up" }).click();
        await expect(panel.getByText("Waiting for the student to confirm.")).toBeVisible();
        await rec.waitVoice();
        await say("Pagkatapos ng session, pindutin ang <b>Complete</b> at itala ang outcome. May <b>Reschedule</b>, <b>Cancel</b> at <b>Mark missed</b> din.", { wait: false });
        const fuComplete = panel.getByRole("button", { name: "Complete", exact: true }).first();
        await point(fuComplete);
        await fuComplete.click();
        d = formDialog("Complete follow-up");
        await type(d.getByLabel(/Progress and outcome/), "Maayos ang tutoring; tumaas ang scores.", 15);
        const risk = d.getByLabel(/remaining risk|Remaining risk/);
        if (await risk.count()) await risk.fill("Wala.");
        await d.getByLabel(/Next action or disposition/).fill("Isara ang case.");
        await d.getByRole("button", { name: "Record outcome" }).click();
        await expect(d).toHaveCount(0);
        await rec.waitVoice();

        // ---------------------------------------------------- Close or reopen
        await panel.evaluate((el) => el.scrollTo(0, 0));
        await tab(/Close or reopen/).click();
        await page.waitForTimeout(1000);
        await say("<b>5 Close or reopen</b><br>Patakbuhin ang <b>Run closure review</b>.",
            { voice: "Sa Close or reopen, pindutin ang Run closure review. Ililista nito ang anumang bukas pa, gaya ng intervention, referral, follow-up, o checkpoint.", wait: false });
        const review = panel.getByRole("button", { name: "Run closure review" });
        await point(review);
        await review.click();
        await page.waitForTimeout(2500);
        await rec.waitVoice();
        const openProcs = panel.getByRole("button", { name: "Open procedures" });
        if (await openProcs.count()) {
            await say("May <b>blocker</b>: dapat <b>Complete</b> na ang mga procedure. Pindutin ang link para pumunta doon.",
                { voice: "May lumabas na blocker. Kailangang naka-Complete na ang mga kinumpirmang procedure. Pindutin ang link para direktang pumunta doon.", wait: false });
            await point(openProcs, 1500);
            await openProcs.click();
            await page.waitForTimeout(1000);
            const procBox = panel.locator("section", { hasText: "Applicable procedures and references" });
            await center(procBox);
            const completes = procBox.getByRole("button", { name: "Complete", exact: true });
            const n = await completes.count();
            for (let i = 0; i < n; i += 1) {
                const item = completes.nth(i).locator("xpath=../..");
                if ((await item.innerText()).match(/completed/)) continue;
                await center(item);
                await item.locator("input").first().fill("Natapos ang lahat ng checkpoint.");
                await completes.nth(i).click();
                await page.waitForTimeout(1500);
            }
            await rec.waitVoice();
            await panel.evaluate((el) => el.scrollTo(0, 0));
            await tab(/Close or reopen/).click();
            await page.waitForTimeout(800);
            await say("Patakbuhin ulit ang closure review.", { wait: false });
            await point(review, 800);
            await review.click();
            await page.waitForTimeout(2500);
            await rec.waitVoice();
        }
        const closeCase = panel.getByRole("button", { name: "Close case" });
        await say("Kapag handa na, suriin ang closing summary na makikita ng student, tapos <b>Close case</b>.",
            { voice: "Kapag wala nang blocker, may handang closing summary na makikita ng student. Suriin ito, tapos pindutin ang Close case. Magiging read-only ang case.", wait: false });
        await point(closeCase, 1500);
        await closeCase.click();
        d = page.getByRole("dialog").filter({ hasText: "Close this case?" });
        await d.getByRole("button", { name: "Close case" }).click();
        await expect(panel.getByRole("button", { name: "Reopen case" })).toBeVisible();
        await rec.waitVoice();
        await say("Para buksan ulit: <b>Reopen case</b>, ilagay ang dahilan at stage. Nananatili ang closure sa history.",
            { voice: "Kung kailangang buksan ulit, pindutin ang Reopen case, isulat ang dahilan, at piliin kung saang stage babalik. Nananatili sa history ang dating closure." });
        await point(panel.getByRole("button", { name: "Reopen case" }), 1200);
        await say("Pagkatapos, puwede itong ilipat sa <b>Records Archive</b>.", { voice: "Kapag tapos na ang case, puwede itong ilipat sa Records Archive.", wait: false });
        const toArchive = panel.getByRole("button", { name: "Move to records archive" });
        await point(toArchive);
        await toArchive.click();
        d = formDialog("Move to records archive");
        await type(d.locator("textarea"), "Tapos na ang case at naisara nang maayos.", 20);
        await d.getByRole("button", { name: "Archive" }).click();
        await page.waitForTimeout(2000);
        await rec.waitVoice();
        await panel.getByRole("button", { name: "Print Report" }).scrollIntoViewIfNeeded();
        await showPopup(page, () => panel.getByRole("button", { name: "Print Report" }).click(), 7, rec,
            "<b>Print Report</b>: printable na case report.",
            "Sa loob ng case, ang Print Report ay nagbubukas ng printable na report. Gamitin ang print dialog ng browser para i-print o i-save bilang PDF.");
        await page.waitForTimeout(1500);

        // ------------------------------------------------- Withdrawal decision
        await say("<b>Step 9: Withdrawal request</b>", { voice: "Step 9. Pagdedesisyon sa withdrawal request.", wait: false });
        await openCase(C3);
        await tab(/Close or reopen/).click();
        await page.waitForTimeout(1000);
        await say("Basahin ang dahilan, tapos <b>Approve</b> o <b>Reject</b>, may internal note at paliwanag sa student.",
            { voice: "Basahin ang dahilan ng student. Pindutin ang Approve o Reject. Maglagay ng internal note, at paliwanag para sa student.", wait: false });
        const approveW = panel.getByRole("button", { name: "Approve", exact: true });
        await point(approveW);
        await approveW.click();
        d = formDialog("Approve withdrawal request");
        await type(d.getByLabel(/Internal decision note/), "Nakumpirma sa adviser na naayos na.", 20);
        await type(d.getByLabel(/Explanation for the student/), "Na-approve ang iyong request. Lumapit lang kung kailangan mo ng tulong.", 15);
        await d.getByRole("button", { name: "Approve" }).click();
        await expect(d).toHaveCount(0);
        await rec.waitVoice();
        await panel.getByRole("button", { name: "Close", exact: true }).click();

        // ---------------------------------------------- Archive and reports
        await say("<b>Step 10: Records Archive at Reports</b>",
            { voice: "Step 10. Records Archive at mga report. Pindutin ang Records Archive para makita ang naka-archive na mga case. Dito rin ang Restore para ibalik sa active queue.", wait: false });
        const archBtn = page.getByRole("button", { name: "Records Archive" });
        await point(archBtn);
        await archBtn.click();
        await page.waitForTimeout(2500);
        await rec.waitVoice();
        await page.getByRole("button", { name: "Back to Active Concerns" }).click();
        await page.waitForTimeout(1000);
        await showPopup(page, () => page.getByRole("button", { name: /Generate Overall Report/i }).click(), 8, rec,
            "<b>Generate Overall Report</b>: buod ng lahat ng concern.",
            "Ang Generate Overall Report ay buod ng lahat ng concern, kasama ang mga student na lumabas sa dalawa o higit pang concern ngayong school year. Kung hindi bumukas, i-allow ang pop-ups.");

        // ---------------------------------------------------- School years
        await say("<b>Step 11: School Years</b>", { voice: "Step 11. School Years.", wait: false });
        await page.getByRole("link", { name: "School Years" }).filter({ visible: true }).click();
        await page.waitForTimeout(2000);
        await rec.waitVoice();
        await say("Isa lang ang active na school year. Ang <b>Create &amp; Activate</b> ay magsisimula ng revalidation ng LAHAT ng returning students.",
            { voice: "Isa lang ang active na school year sa isang pagkakataon. Ang Create and Activate ay gagawa ng bagong school year at magsisimula ng revalidation ng lahat ng returning student. Gawin lang ito kapag bukas na ang enrollment." });
        const createSy = page.getByRole("button", { name: /Create/ }).first();
        if (await createSy.count()) await point(createSy, 1500);
        await say("Ang <b>Activate</b> ay lilipat sa ibang school year, at ang <b>Archive</b> ay gagawing view-only ang nakaraang taon.", { wait: false });
        await page.mouse.wheel(0, 400);
        await page.waitForTimeout(2000);
        await rec.waitVoice();
        const viewReport = page.getByRole("button", { name: "View Report" }).first();
        if (await viewReport.count()) {
            await center(viewReport);
            await showPopup(page, () => viewReport.click(), 7, rec,
                "<b>View Report</b>: buod ng enrollment, status, revalidation at concerns ng school year.",
                "Ang View Report ay printable na buod ng school year: enrollment validations, student statuses, revalidations, concerns ayon sa status at category, at students ayon sa grade at section.");
        }

        // ------------------------------------------------ Notifications/out
        await page.goto("/dashboard");
        await page.waitForTimeout(1500);
        await say("<b>Step 12: Notifications</b>",
            { voice: "Step 12. Ipinapakita ng bell ang notifications kapag may bagong concern o message, at kapag may follow-up na naka-assign, due ngayon, o overdue. Ang overdue na High-Risk follow-up ay may markang URGENT. Nakakatanggap din ng email ang Guidance Office sa bawat bagong concern.", wait: false });
        const bell = page.getByRole("button", { name: /^Notifications/ });
        await point(bell, 1000);
        await bell.click();
        await page.waitForTimeout(3500);
        await page.mouse.click(300, 300);
        await rec.waitVoice();
        const logout = page.getByRole("button", { name: "Logout" }).filter({ visible: true });
        await say("Pindutin ang <b>Logout</b> kapag tapos na.", { wait: false });
        await point(logout, 1000);
        await logout.click();
        await page.waitForTimeout(1500);
        await rec.waitVoice();
        await say("Tapos na ang counselor tutorial.<br>Para sa tulong: 301420@deped.gov.ph",
            { voice: "Iyan ang mga pangunahing gamit ng system para sa mga guidance counselor. Salamat!" });
        await page.waitForTimeout(1200);
    } finally {
        rec.save();
        await ana?.context.close();
        const video = page.video();
        await context.close();
        if (video) {
            mkdirSync("output/video", { recursive: true });
            renameSync(await video.path(), "output/video/counselor-raw.webm");
        }
    }
    void c1;
});
