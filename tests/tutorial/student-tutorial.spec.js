import { test, expect } from "@playwright/test";
import { mkdirSync, renameSync } from "node:fs";
import { center, createRecorder, overlayScript, point, rpcAs, type, userIdOf } from "./recorder.js";

// Records the narrated student tutorial:
//   npm run tutorial:student   (records, then mixes the voice-over into an MP4)
// Only the student's browser is recorded. The counselor's part (approving the
// account, replying, scheduling a follow-up, deciding the withdrawal, asking
// for revalidation) runs off camera in a second browser and is cut out.
// Uses .env.e2e like the e2e tests. Afterwards, clear the test data with
// tests/e2e/cleanup-test-data.sql (the addresses are cupangnhs+e2e...).

const ts = Date.now();
const tag = String(ts).slice(-4);
const INBOX = process.env.E2E_GMAIL_INBOX;
const STUDENT = {
    firstName: "Juan",
    lastName: "Dela Cruz",
    email: `${INBOX}+e2etutorial${ts}@gmail.com`,
    grade: "9",
    section: "Rizal",
    lrn: `109323${String(ts).slice(-6)}`,
    parentName: "Maria Dela Cruz",
    parentEmail: `${INBOX}+e2etutorialparent${ts}@gmail.com`,
    parentContact: "09171234567",
    username: `juan.delacruz${tag}`,
    password: `Tutorial-${String(ts).slice(-6)}!`,
};
// A classmate, registered off camera, to show "Involved Students".
const CLASSMATE = {
    firstName: "Pedro",
    // Names allow letters only; vary the surname so earlier runs don't match.
    lastName: ["Santos", "Reyes", "Garcia", "Ramos", "Mendoza", "Torres", "Aquino", "Bautista", "Navarro", "Villanueva"][ts % 10],
    email: `${INBOX}+e2etutorialmate${ts}@gmail.com`,
    lrn: `109323${String(ts + 1).slice(-6)}`,
    username: `pedro.santos${tag}`,
};
const CONCERN_TITLE = `Nahihirapan ako sa Math (TEST ${tag})`;
const CONCERN_DESC =
    "Nahihirapan po ako sa Math ngayong quarter dahil may mga klase akong na-miss noong week 3. " +
    "Gusto ko po sanang humingi ng tulong para makahabol.";
const STUDENT_MESSAGE = "Dagdag lang po: available po ako tuwing hapon pagkatapos ng 3 PM.";
const COUNSELOR_REPLY = "Salamat sa pag-share, Juan. Mag-usap tayo sa Guidance Office para maplano ang tutoring.";
const COUNSELOR_USERNAME = process.env.E2E_COUNSELOR_USERNAME;
const COUNSELOR_PASSWORD = process.env.E2E_COUNSELOR_PASSWORD;

const localInput = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

async function register(page, person, { slow }) {
    const fill = slow ? (sel, v) => type(page.locator(sel), v) : (sel, v) => page.fill(sel, v);
    await fill('input[name="firstName"]', person.firstName);
    await fill('input[name="lastName"]', person.lastName);
    await fill('input[name="email"]', person.email);
    await page.selectOption('select[name="gradeLevel"]', person.grade || STUDENT.grade);
    await fill('input[name="section"]', person.section || STUDENT.section);
    await fill('input[name="lrn"]', person.lrn);
}

async function registerClassmate(browser, counselorPage) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/register");
    await page.getByRole("button", { name: "Continue to Registration" }).click();
    await register(page, CLASSMATE, { slow: false });
    await page.fill('input[name="parentName"]', "Ana Santos");
    await page.fill('input[name="parentEmail"]', `${INBOX}+e2etutorialmateparent${ts}@gmail.com`);
    await page.fill('input[name="parentContact"]', "09181234567");
    await page.locator('input[type="file"]').setInputFiles("public/images/cunhs_logo.png");
    await page.fill('input[name="username"]', CLASSMATE.username);
    await page.fill('input[name="password"]', STUDENT.password);
    await page.fill('input[name="confirmPassword"]', STUDENT.password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/login/);
    await context.close();
    await approve(counselorPage, CLASSMATE.username);
}

async function counselorSession(browser) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/login");
    await page.fill("#identifier", COUNSELOR_USERNAME);
    await page.fill("#password", COUNSELOR_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
    return { context, page };
}

async function approve(page, username) {
    await page.goto("/dashboard");
    const registration = page
        .locator("div.border-gray-200", { hasText: `Username: ${username}` })
        .filter({ has: page.getByRole("button", { name: "Approve", exact: true }) });
    await registration.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByText("Action completed successfully.")).toBeVisible();
    await expect(registration).toHaveCount(0);
}

async function counselorRepliesAndSchedules(page) {
    await page.goto("/dashboard");
    const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
    await card.getByRole("button", { name: /View \/ Review/i }).click();
    const panel = page.getByRole("dialog", { name: "Concern Review", exact: true });
    await panel.getByRole("button", { name: /Messages/ }).click();
    await panel.getByPlaceholder("Write a message...").fill(COUNSELOR_REPLY);
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    await expect(panel.getByText(COUNSELOR_REPLY)).toBeVisible();

    await panel.getByRole("button", { name: /Follow up/ }).click();
    const singleOwner = panel.getByText(/Follow-up owner:/);
    const ownerSelect = panel.locator("select").filter({ hasText: "Follow-up owner" });
    await expect(singleOwner.or(ownerSelect.locator("option").nth(1))).toBeAttached();
    if (!(await singleOwner.count())) await ownerSelect.selectOption({ index: 1 });
    const when = new Date(Date.now() + 3 * 86400000);
    when.setHours(14, 0, 0, 0);
    await panel.locator('input[type="datetime-local"]').fill(localInput(when));
    await panel.getByPlaceholder("Planned next action").fill("Plan math tutoring with the student.");
    await panel.getByLabel(/Share approved appointment details/).check();
    await panel.getByPlaceholder("Student-safe appointment note").fill("Pumunta sa Guidance Office, Room 104.");
    await panel.getByRole("button", { name: "Schedule follow-up" }).click();
    await expect(panel.getByText("Waiting for the student to confirm.")).toBeVisible();
    await panel.getByRole("button", { name: "Close", exact: true }).click();
}

test("Student tutorial", async ({ browser }) => {
    const rec = createRecorder("student");
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir: "test-results/tutorial/raw", size: { width: 1280, height: 720 } },
    });
    await context.addInitScript(overlayScript);
    const page = await context.newPage();
    rec.start(page);
    page.on("dialog", (dialog) => dialog.accept());
    const { say, offscreen } = rec;
    let counselor;
    let concernId;

    try {
        // ---------------------------------------------------------------- Intro
        await page.goto("/");
        await page.waitForTimeout(800);
        await say("Cupang NHS Student Concern System<br>Tutorial para sa mga Student",
            { voice: "Maligayang pagdating sa Cupang National High School Student Concern System. Sa tutorial na ito, ipapakita namin kung paano ito gamitin bilang student." });
        await say("Dito ka puwedeng mag-report ng concern nang <b>pribado</b> sa Guidance Office.",
            { voice: "Dito, puwede kang mag-report ng concern nang pribado sa Guidance Office. Ang Guidance Office ang hahawak dito bilang isang case hanggang maayos ito." });

        const nav = page.getByRole("navigation");
        await say("Ang <b>Home</b>, <b>About</b> at <b>Concerns</b> ay mababasa kahit hindi naka-login.", { wait: false });
        await nav.getByRole("link", { name: "About" }).filter({ visible: true }).click();
        await page.waitForTimeout(1500);
        await page.mouse.wheel(0, 900);
        await page.waitForTimeout(1500);
        await nav.getByRole("link", { name: "Concerns" }).filter({ visible: true }).click();
        await page.waitForTimeout(1500);
        await say("Sa <b>Concerns</b> page, makikita ang mga uri ng concern na puwedeng i-report.", { wait: false });
        await page.mouse.wheel(0, 700);
        await page.waitForTimeout(2500);
        await page.mouse.wheel(0, 700);
        await page.waitForTimeout(1500);

        // ------------------------------------------------------- 1. Register
        await say("<b>Step 1: Gumawa ng account</b><br>Pindutin ang <b>Login</b>, tapos <b>Create an Account</b>.",
            { voice: "Step 1. Gumawa ng account. Pindutin ang Login sa itaas, tapos ang Create an Account.", wait: false });
        const loginLink = nav.getByRole("link", { name: "Login" }).filter({ visible: true });
        await point(loginLink);
        await loginLink.click();
        const createLink = page.getByRole("link", { name: "Create an Account" });
        await point(createLink);
        await createLink.click();
        await say("Basahin ang registration notice, tapos pindutin ang <b>Continue to Registration</b>.",
            { voice: "Basahin muna ang registration notice. Paalala: ang mga student lang ang nagre-register. Ang account ng guidance counselor ay ibinibigay ng paaralan." });
        const cont = page.getByRole("button", { name: "Continue to Registration" });
        await point(cont);
        await cont.click();

        await say("<b>Student Details</b>: pangalan, Gmail, grade, section at 12-digit LRN (nagsisimula sa 109323).",
            { voice: "Sa Student Details, ilagay ang iyong pangalan, Gmail address, grade, section, at ang iyong labindalawang digit na LRN, na nagsisimula sa 1 0 9 3 2 3.", wait: false });
        await register(page, STUDENT, { slow: true });

        await say("<b>Parent / Guardian</b>: buong pangalan, Gmail at 11-digit mobile number (09...).",
            { voice: "Sa Parent o Guardian Information, ilagay ang buong pangalan, Gmail, at mobile number ng iyong magulang o guardian. Labing-isang digit ito at nagsisimula sa zero nine.", wait: false });
        await type(page.locator('input[name="parentName"]'), STUDENT.parentName);
        await type(page.locator('input[name="parentEmail"]'), STUDENT.parentEmail);
        await type(page.locator('input[name="parentContact"]'), STUDENT.parentContact);

        await say("<b>Proof of Enrollment</b>: i-upload ang school ID (JPG, PNG o PDF, hanggang 10 MB).",
            { voice: "Sa Proof of Enrollment, i-upload ang picture o scan ng iyong school ID. JPG, PNG, o PDF, hanggang sampung megabytes.", wait: false });
        const idInput = page.locator('input[type="file"]');
        await center(idInput);
        await idInput.setInputFiles("public/images/cunhs_logo.png");
        await page.waitForTimeout(1200);

        await say("<b>Login Credentials</b>: pumili ng username at password na hindi bababa sa 8 characters.",
            { voice: "Sa Login Credentials, pumili ng username, at password na hindi bababa sa walong characters. Ilagay ulit ang password para makumpirma.", wait: false });
        await type(page.locator('input[name="username"]'), STUDENT.username);
        await type(page.locator('input[name="password"]'), STUDENT.password);
        await type(page.locator('input[name="confirmPassword"]'), STUDENT.password);

        const submit = page.locator('button[type="submit"]');
        await say("Pindutin ang <b>Create Account</b>. Kapag may mali, magiging pula ang field at sasabihin kung ano ang aayusin.",
            { voice: "Pindutin ang Create Account. Kung may mali sa isang field, magiging pula ito at sasabihin kung ano ang dapat ayusin.", wait: false });
        await point(submit);
        await submit.click();
        await expect(page).toHaveURL(/\/login/);

        // --------------------------------------------- 2. Waiting for approval
        await say("<b>Step 2: Hintayin ang approval</b><br>Sinusuri ng Guidance Office ang iyong school ID.",
            { voice: "Step 2. Hintayin ang approval. Naipadala na ang registration. Susuriin ng Guidance Office ang iyong school ID bago ito i-approve." });
        await say("Habang hindi pa approved, hindi ka pa makakapag-login.", { wait: false });
        await type(page.locator("#identifier"), STUDENT.username);
        await type(page.locator("#password"), STUDENT.password);
        await page.click('button[type="submit"]');
        await page.waitForTimeout(2500);
        await say("Kung kailangan mo ng tulong agad, huwag nang maghintay: pumunta sa Guidance Office o tumawag sa mga hotline na ito.",
            { voice: "Kung kailangan mo agad ng tulong, hindi mo kailangang maghintay. Pumunta sa Guidance Office, o tumawag sa mga hotline na nakalista dito." });

        await offscreen(async () => {
            counselor = await counselorSession(browser);
            await approve(counselor.page, STUDENT.username);
            await registerClassmate(browser, counselor.page);
        });
        await say("✓ Na-approve na ng Guidance Office ang account.", { voice: "Kapag na-approve na ng Guidance Office ang account mo, puwede ka nang mag-login." });

        // ----------------------------------------------------------- 3. Login
        await page.goto("/login");
        await say("<b>Step 3: Mag-login</b><br>Gamitin ang LRN o username at ang password.",
            { voice: "Step 3. Mag-login. Ilagay ang iyong LRN o username, at ang iyong password.", wait: false });
        await type(page.locator("#identifier"), STUDENT.username);
        await type(page.locator("#password"), STUDENT.password);
        const eye = page.getByRole("button", { name: "Show password" });
        await say("Pindutin ang mata para makita ang password habang nagta-type.", { wait: false });
        await point(eye);
        await eye.click();
        await page.waitForTimeout(1200);
        await page.getByRole("button", { name: "Hide password" }).click();
        await say("Kung nakalimutan ang password, gamitin ang <b>Forgot Password?</b>. Ipapakita namin ito sa dulo.", { wait: false });
        await point(page.getByRole("link", { name: "Forgot Password?" }), 1500);
        await rec.waitVoice();
        await page.click('button[type="submit"]');
        await expect(page).toHaveURL(/\/dashboard/);

        // ------------------------------------------------------- 4. Dashboard
        await page.waitForTimeout(1200);
        await say("<b>Step 4: Ang Dashboard</b><br>Nandito ang iyong profile at account status.",
            { voice: "Step 4. Ito ang iyong Dashboard. Makikita dito ang iyong student profile, LRN, grade at section, at ang status ng iyong account." });
        await point(page.getByText("Active", { exact: true }).first(), 1500);
        await say("Pindutin ang bilog para mag-upload ng profile picture.",
            { voice: "Para maglagay ng profile picture, pindutin ang bilog sa itaas ng pangalan mo, at pumili ng larawan.", wait: false });
        const photo = page.getByLabel("Upload profile picture");
        await point(photo);
        await photo.locator('input[type="file"]').setInputFiles("public/images/school4.jpg");
        await page.waitForTimeout(1500);
        await say("Puwede itong i-zoom at i-rotate, tapos pindutin ang <b>Save Picture</b>.",
            { voice: "Puwede mong i-zoom o i-rotate ang larawan. Kapag okay na, pindutin ang Save Picture.", wait: false });
        await page.getByRole("button", { name: "Rotate Right" }).click();
        await page.waitForTimeout(800);
        await page.getByRole("button", { name: "Rotate Left" }).click();
        await page.waitForTimeout(800);
        const savePic = page.getByRole("button", { name: "Save Picture" });
        await point(savePic);
        await savePic.click();
        await expect(savePic).toHaveCount(0);
        await page.waitForTimeout(1500);

        // -------------------------------------------------- 5. Submit concern
        const newConcern = page.getByRole("button", { name: /Submit New Concern/i });
        await say("<b>Step 5: Mag-submit ng concern</b><br>Pindutin ang <b>+ Submit New Concern</b>.",
            { voice: "Step 5. Mag-submit ng concern. Pindutin ang Submit New Concern. Lumalabas lang ang button na ito kapag Active ang account mo.", wait: false });
        await point(newConcern);
        await newConcern.click();
        const form = page.locator("form").filter({ hasText: "Submit Concern" });
        await expect(page.getByText("Submit a Concern")).toBeVisible();
        await center(page.getByText("Submit a Concern"));
        await say("Pumili ng area na pinakatugma sa concern mo, tapos ang specific na concern.", { wait: false });
        await page.waitForTimeout(800);
        await form.getByRole("radio", { name: "Academic & Career" }).click();
        await page.waitForTimeout(800);
        await form.getByRole("radio", { name: /Academic concern/i }).click();
        await say("Makikita mo kung paano ka matutulungan ng paaralan para sa ganitong concern.", { wait: false });
        await point(form.getByTestId("policy-support-card"), 2500);

        await say("Ilagay ang <b>Title</b> at <b>Description</b> ng nangyari.",
            { voice: "Ilagay ang maikling title, at ikuwento sa description kung ano ang nangyari.", wait: false });
        await type(form.locator('input[type="text"]').first(), CONCERN_TITLE);
        const desc = form.locator("textarea").first();
        await center(desc);
        await desc.click();
        await desc.pressSequentially(CONCERN_DESC, { delay: 12 });

        await say("<b>Incident details</b>: kailan at saan nangyari. Puwedeng iwanang blangko kung hindi sigurado.",
            { voice: "Sa Incident details, ilagay kung kailan at saan ito nangyari, at iba pang detalyeng makakatulong. Puwede mong iwanang blangko ang hindi mo sigurado.", wait: false });
        const when = new Date(Date.now() - 2 * 86400000);
        when.setHours(9, 30, 0, 0);
        await center(page.locator("#incidentOccurredAt"));
        await page.locator("#incidentOccurredAt").fill(localInput(when));
        await type(page.locator("#incidentLocation"), "Classroom, Grade 9 - Rizal");
        await type(page.locator("#additionalInformation"), "Na-miss ko po ang mga klase dahil nagkasakit ako.", 25);

        const safety = form.getByTestId("safety-gate");
        const questions = safety.locator("fieldset");
        await say("<b>Immediate safety check</b>: sagutin ang bawat tanong nang tapat.",
            { voice: "Susunod ang Immediate safety check. Sagutin nang tapat ang bawat tanong. Puwedeng Yes, No, I am not sure, o Prefer to explain in the description." });
        await center(questions.first());
        await questions.first().getByRole("radio", { name: "Yes", exact: true }).check();
        await page.waitForTimeout(800);
        await say("Kapag <b>Yes</b> ang sagot sa tanong tungkol sa panganib, lalabas ang <b>Get immediate help now</b>. Humingi agad ng tulong!",
            { voice: "Halimbawa, kung Yes ang sagot mo sa tanong kung may nasa panganib ngayon, lalabas ang Get immediate help now. Humingi muna agad ng tulong. Pumunta sa Guidance Office o sa kahit sinong teacher, o tumawag sa nine one one." });
        await point(page.getByText(/Get immediate help now/).first(), 1500);
        await say("Sa halimbawang ito, <b>No</b> ang tamang sagot sa lahat.", { wait: false });
        for (let i = 0; i < await questions.count(); i += 1) {
            await center(questions.nth(i));
            await questions.nth(i).getByRole("radio", { name: "No", exact: true }).check();
            await page.waitForTimeout(300);
        }

        await say("<b>Involved Students</b> (optional): i-type ang pangalan o LRN, piliin, at ilagay ang role.",
            { voice: "Optional ang Involved Students. Mag-type ng kahit dalawang letra ng pangalan o LRN, piliin ang student, at ilagay ang role niya. Halimbawa, Witness.", wait: false });
        const search = page.getByPlaceholder("Search by name or LRN...");
        await type(search, CLASSMATE.lastName, 60);
        const option = page.getByRole("button", { name: new RegExp(`Pedro ${CLASSMATE.lastName}`) }).first();
        await option.waitFor();
        await page.waitForTimeout(600);
        await option.click();
        const role = page.getByLabel(`Role of Pedro ${CLASSMATE.lastName}`);
        await point(role, 600);
        await role.selectOption("witness");
        await page.waitForTimeout(800);

        await say("<b>Attachments</b> (optional): hanggang 10 files, JPG, PNG, PDF, DOC o DOCX, tig-10 MB.",
            { voice: "Optional din ang attachments. Puwede kang mag-attach ng hanggang sampung files, gaya ng picture o document, hanggang sampung megabytes bawat isa.", wait: false });
        const files = form.locator('input[type="file"]');
        await center(files);
        await files.setInputFiles("public/images/campus.jpg");
        await page.waitForTimeout(1200);

        const submitConcern = form.locator('button[type="submit"]');
        await say("Pindutin ang <b>Submit Concern</b>.", { voice: "Kapag kumpleto na, pindutin ang Submit Concern." , wait: false });
        await point(submitConcern);
        const [response] = await Promise.all([
            page.waitForResponse((r) => r.url().includes("/rest/v1/rpc/submit_concern") && r.request().method() === "POST"),
            submitConcern.click(),
        ]);
        concernId = (await response.json())?.id;
        const card = page.locator(".border.border-gray-200", { hasText: CONCERN_TITLE });
        await expect(card).toBeVisible();
        await rec.waitVoice();

        // --------------------------------------------- 6. My concerns + detail
        await say("<b>Step 6: Sundan ang concern</b><br>Nasa <b>My Concerns</b> na ito. Ikaw lang at ang Guidance Office ang nakakakita nito.",
            { voice: "Step 6. Sundan ang iyong concern. Nasa My Concerns na ito. Ikaw lang at ang awtorisadong school personnel ang nakakakita nito.", wait: false });
        await point(card, 2500);
        await rec.waitVoice();
        const searchBox = page.getByLabel("Search concerns");
        await say("Gamitin ang search box at ang filters para mahanap ang isang concern.", { wait: false });
        await type(searchBox, "Math", 80);
        await page.waitForTimeout(1500);
        const advanced = page.getByRole("button", { name: /Advanced filters/ });
        if (await advanced.count()) {
            await point(advanced, 600);
            await advanced.click();
            await page.waitForTimeout(2000);
            await advanced.click();
        }
        await page.getByRole("button", { name: "Clear search" }).click();
        await page.waitForTimeout(800);

        await say("Pindutin ang concern para buksan ito.", { wait: false });
        await center(card);
        await card.click();
        await expect(page.getByText("Messages with the Guidance Office")).toBeVisible();
        await page.waitForTimeout(1000);
        await say("Ang <b>progress bar</b> ay umaandar mula <b>Submitted</b> hanggang <b>Resolved</b>.",
            { voice: "Sa itaas makikita ang progress bar. Umaandar ito mula Submitted, Under review, Assessed, Support in progress, Referred, Follow-up, Closure review, hanggang Resolved." });
        await say("Nandito rin ang mga detalye, ang attachments, at ang <b>Case History</b>.", { wait: false });
        for (let i = 0; i < 4; i += 1) {
            await page.mouse.wheel(0, 350);
            await page.waitForTimeout(900);
        }

        // ------------------------------------------------------ 7. Messages
        await say("<b>Step 7: Magpadala ng message</b><br>Sa <b>Messages with the Guidance Office</b>.",
            { voice: "Step 7. Magpadala ng message. Dito ka puwedeng magdagdag ng detalye, sumagot sa tanong, o magpadala ng dagdag na files. Para sa emergency, pumunta agad sa Guidance Office.", wait: false });
        const box = page.getByPlaceholder("Write a message...");
        await type(box, STUDENT_MESSAGE, 30);
        const send = page.getByRole("button", { name: "Send", exact: true });
        await point(send, 600);
        await send.click();
        await expect(page.getByText(STUDENT_MESSAGE)).toBeVisible();
        await page.waitForTimeout(1000);
        await say("Naipadala na. Sasagot ang Guidance Office dito.", { voice: "Naipadala na ang message. Dito rin lalabas ang sagot ng Guidance Office." });
        await page.getByRole("button", { name: "Close", exact: true }).click();

        await offscreen(() => counselorRepliesAndSchedules(counselor.page));

        // -------------------------------------------------- 8. Notifications
        await page.goto("/dashboard");
        await say("<b>Step 8: Notifications</b><br>Ang bilang sa <b>bell</b> ay ang mga hindi pa nababasa.",
            { voice: "Step 8. Notifications. Kapag may update, gaya ng sagot ng Guidance Office o pagbabago ng status, may bilang na lalabas sa bell sa ibabang kanan.", wait: false });
        const bell = page.getByRole("button", { name: /^Notifications, \d+ unread$/ });
        await expect(bell).toBeVisible({ timeout: 30000 });
        await point(bell, 1200);
        await bell.click();
        await page.waitForTimeout(2500);
        const markAll = page.getByRole("button", { name: "Mark all read" });
        if (await markAll.count()) {
            await say("Pindutin ang <b>Mark all read</b> kapag nabasa mo na lahat.", { wait: false });
            await point(markAll);
            await markAll.click();
            await page.waitForTimeout(1500);
        }
        await page.mouse.click(300, 300);
        await page.waitForTimeout(600);
        await say("Nag-update din ang stage ng concern mo.", { voice: "Makikita mo rin na nagbago na ang stage ng iyong concern." , wait: false });
        await point(card.getByTestId("concern-stage"), 2000);

        // ---------------------------------------- 9. Reply and appointment
        await say("<b>Step 9: Basahin ang sagot at ang appointment</b>", { voice: "Step 9. Buksan ulit ang concern para basahin ang sagot.", wait: false });
        await center(card);
        await card.click();
        const reply = page.getByText(COUNSELOR_REPLY);
        await expect(reply).toBeVisible();
        await point(reply, 2500);
        const attend = page.getByRole("button", { name: "I will attend" });
        await say("Sa <b>Guidance Follow-up Appointments</b>, pindutin ang <b>I will attend</b> para kumpirmahin.",
            { voice: "May follow-up appointment din na in-schedule ang Guidance Office. Pindutin ang I will attend para kumpirmahin na pupunta ka.", wait: false });
        await point(attend, 1500);
        await attend.click();
        await expect(page.getByText("You confirmed this appointment.")).toBeVisible();
        await page.waitForTimeout(1200);
        await say("Kung hindi ka makakadalo, pindutin ang <b>Request another schedule</b> at ilagay kung kailan ka available.",
            { voice: "Kung hindi ka makakadalo, pindutin ang Request another schedule, at isulat kung kailan ka available.", wait: false });
        await page.getByRole("button", { name: "Request another schedule" }).click();
        const resched = page.getByRole("dialog", { name: "Request another schedule" });
        await type(resched.getByLabel(/When are you available/), "Martes ng hapon, pagkatapos ng 3 PM.", 30);
        await page.waitForTimeout(600);
        await resched.getByRole("button", { name: "Send request" }).click();
        await expect(page.getByText(/You asked for a new schedule/)).toBeVisible();
        await point(page.getByText(/You asked for a new schedule/), 1500);

        // ------------------------------------------------------- 10. Withdraw
        await say("<b>Step 10: Mag-request ng withdrawal</b>",
            { voice: "Step 10. Kung naayos na ang problema at gusto mong bawiin ang concern, gamitin ang Submit withdrawal request.", wait: false });
        const withdraw = page.getByRole("button", { name: "Submit withdrawal request" });
        await point(withdraw, 1500);
        await withdraw.click();
        const dialog = page.getByRole("dialog", { name: "Request withdrawal" });
        await expect(dialog).toBeVisible();
        await say("Isulat ang dahilan. Rerepasuhin ito ng Guidance Office. Hindi nabubura ang case history.",
            { voice: "Isulat ang dahilan. Rerepasuhin ito ng Guidance Office, at hindi nabubura ang school case history.", wait: false });
        await type(dialog.getByLabel(/Reason/), "Naayos na po namin ng teacher ko ang problema.", 30);
        await dialog.getByRole("button", { name: "Submit request" }).click();
        await expect(dialog).not.toBeVisible();
        await rec.waitVoice();
        await page.getByRole("button", { name: "Close", exact: true }).click();

        await offscreen(async () => {
            const detail = await rpcAs(counselor.page, "get_case_disposition", { p_concern_id: concernId });
            const request = detail.withdrawalRequests.find((r) => r.decision === "pending");
            await rpcAs(counselor.page, "decide_withdrawal", {
                p_concern_id: concernId, p_request_id: request.id, p_decision: "approved",
                p_decision_note: "Student confirmed the issue was settled with the subject teacher.",
                p_student_decision_note: "Na-approve ang iyong withdrawal request. Bukas pa rin ang Guidance Office kung kailangan mo ng tulong.",
                p_continuing_school_action: "none",
            });
            await page.reload();
            await expect(card.getByTestId("concern-stage")).toHaveText("Withdrawn");
        });
        await say("Kapag na-approve, magiging <b>Withdrawn</b> ang concern, at makikita mo ang sagot ng Guidance Office.",
            { voice: "Kapag na-approve ng Guidance Office, magiging Withdrawn ang concern. Buksan ito para makita ang kanilang sagot.", wait: false });
        await point(card.getByTestId("concern-stage"), 1500);
        await center(card);
        await card.click();
        const history = page.getByText("Withdrawal request history");
        await point(history, 2500);
        await rec.waitVoice();
        await page.getByRole("button", { name: "Close", exact: true }).click();

        // --------------------------------------------------- 11. Revalidation
        await offscreen(async () => {
            const studentId = await userIdOf(page);
            await rpcAs(counselor.page, "set_student_account_status", { p_student_id: studentId, p_status: "pending_revalidation" });
            await rpcAs(counselor.page, "allow_revalidation_submission", { p_student_id: studentId });
            await page.goto("/dashboard");
            await expect(page).toHaveURL(/\/revalidation/);
            await page.waitForTimeout(1500);
        });
        await say("<b>Step 11: Revalidation</b><br>Tuwing bagong school year, kailangang i-confirm ang enrollment.",
            { voice: "Step 11. Revalidation. Tuwing magsisimula ang bagong school year, kailangang i-confirm ng mga returning student ang kanilang enrollment. Kusang bubukas ang page na ito pagka-login." });
        await say("Piliin ang grade, ilagay ang bagong section, at i-upload ang bagong school ID.", { wait: false });
        const grade = page.locator("#gradeLevel");
        if (await grade.evaluate((el) => el.tagName === "SELECT")) {
            await center(grade);
            await grade.selectOption({ index: (await grade.locator("option").count()) - 1 });
        }
        await type(page.locator("#section"), "Mabini");
        const proof = page.locator('input[type="file"]');
        await center(proof);
        await proof.setInputFiles("public/images/cunhs_logo.png");
        await page.waitForTimeout(800);
        const upload = page.getByRole("button", { name: "Upload and Request Approval" });
        await point(upload);
        await upload.click();
        await expect(page.getByText("Revalidation request submitted")).toBeVisible();
        await say("Hindi ka muna makakapag-submit ng bagong concern hangga't hindi ito na-a-approve.",
            { voice: "Naipadala na. Hangga't hindi ito na-a-approve ng Guidance Office, hindi ka muna makakapag-submit ng bagong concern." });

        await offscreen(async () => {
            const requests = await rpcAs(counselor.page, "list_revalidation_requests");
            const studentId = await userIdOf(page);
            const mine = requests.find((r) => r.student?.id === studentId);
            await rpcAs(counselor.page, "approve_revalidation", { p_request_id: mine.id });
            await page.goto("/dashboard");
            await expect(page.getByRole("button", { name: /Submit New Concern/i })).toBeVisible();
        });
        await say("Kapag na-approve, <b>Active</b> na ulit ang account mo.", { wait: false });
        await point(page.getByText("Active", { exact: true }).first(), 2000);
        await say("Ang ibang status: <b>Inactive</b> (nababasa pa ang concerns), <b>Graduated</b>, <b>Transferred</b> o <b>Archived</b> (hindi na makakapag-login).",
            { voice: "Paalala tungkol sa account status. Kapag Inactive, nababasa mo pa ang mga dating concern pero hindi ka makakapag-submit ng bago. Kapag Graduated, Transferred, o Archived, hindi ka na makakapag-login. Lumapit sa Guidance Office kung kailangan mo ng tulong." });

        // -------------------------------------------- 12. Logout and password
        await say("<b>Step 12: Mag-logout</b><br>Lalo na sa shared o school computer.", { voice: "Step 12. Pindutin ang Logout kapag tapos ka na, lalo na kung shared o school computer ang gamit mo.", wait: false });
        const logout = page.getByRole("button", { name: "Logout" }).filter({ visible: true });
        await point(logout, 1200);
        await logout.click();
        await page.waitForTimeout(1500);
        await page.goto("/login");
        await say("Kung nakalimutan ang password, pindutin ang <b>Forgot Password?</b>", { wait: false });
        const forgot = page.getByRole("link", { name: "Forgot Password?" });
        await point(forgot, 1000);
        await forgot.click();
        await page.waitForTimeout(800);
        await say("Ilagay ang email ng account at pindutin ang <b>Send Reset Link</b>. Valid ang link nang 1 oras.",
            { voice: "Ilagay ang email ng iyong account at pindutin ang Send Reset Link. Buksan ang email, tingnan din ang Spam folder, at gamitin ang link sa loob ng isang oras para gumawa ng bagong password." , wait: false });
        await type(page.locator('input[type="email"]'), STUDENT.email, 25);
        await point(page.getByRole("button", { name: /Send Reset Link/i }), 1500);
        await rec.waitVoice();

        await page.goto("/");
        await say("Tapos na! May tanong? Pumunta sa Guidance Office.<br>Emergency: <b>911</b> · NCMH <b>1553</b> · Bantay Bata <b>163</b>",
            { voice: "Iyan ang mga pangunahing gamit ng system para sa mga student. Kung may tanong, pumunta sa Guidance Office. Sa emergency, tumawag sa nine one one, sa NCMH Crisis Hotline na one five five three, o sa Bantay Bata na one six three. Salamat!" });
        await page.waitForTimeout(1500);
    } finally {
        rec.save();
        await counselor?.context.close();
        const video = page.video();
        await context.close();
        if (video) {
            mkdirSync("output/video", { recursive: true });
            renameSync(await video.path(), "output/video/student-raw.webm");
        }
    }
});
