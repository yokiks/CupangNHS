// Local demo backend: test database, port 5200, no real email, demo counselor.
// Run with: node --env-file=server/.env.test tests/demo/start-demo-server.mjs
// Values set here take priority over server/.env (dotenv never overrides).
Object.assign(process.env, {
    NODE_ENV: "development",
    PORT: "5200",
    CLIENT_ORIGIN: "http://localhost:3200",
    FRONTEND_URL: "http://localhost:3200",
    FEATURE_STUDENT_CONCERN_INTAKE: "true",
    FEATURE_SPECIALIZED_WORKFLOW: "false",
    GUIDANCE_ADMIN_USERNAME: "demo_counselor",
    GUIDANCE_ADMIN_PASSWORD: "Demo-5f3a6bcbf7!A1",
    GUIDANCE_ADMIN_FIRST_NAME: "Demo",
    GUIDANCE_ADMIN_LAST_NAME: "Counselor",
    GUIDANCE_ADMIN_EMAIL: "demo.counselor@example.test",
    GMAIL_USER: "",
    GMAIL_FROM: "",
    GMAIL_CLIENT_ID: "",
    GMAIL_CLIENT_SECRET: "",
    GMAIL_REFRESH_TOKEN: "",
});
await import("../../server/server.js");
