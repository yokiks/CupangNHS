import "./config/env.js";
import express from "express";
import cors from "cors";
import authRoutes from "./routes/authRoutes.js";
import concernRoutes from "./routes/concernRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import studentRoutes from "./routes/studentRoutes.js";
import schoolYearRoutes from "./routes/schoolYearRoutes.js";
import revalidationRoutes from "./routes/revalidationRoutes.js";
import concernMetadataRoutes from "./routes/concernMetadataRoutes.js";
import followUpRoutes from "./routes/followUpRoutes.js";
import governanceRoutes from "./routes/governanceRoutes.js";
import path from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import { rolloutFeatures } from "./config/features.js";
import pool from "./config/db.js";

const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:3000";

const app = express();

// Behind a reverse proxy (nginx, a load balancer, a hosting platform), Express
// sees the proxy's address on every request. TRUST_PROXY tells it which proxies
// to believe for X-Forwarded-For/-Proto, so rate limiting keys on the real
// client IP and req.secure reflects HTTPS. Use a hop count ("1" for a single
// nginx) or Express address names ("loopback"); leave unset when the server
// faces the internet directly, otherwise clients could spoof their IP.
const parseTrustProxy = (rawValue) => {
    const value = String(rawValue || "").trim();
    if (!value || value.toLowerCase() === "false") return null;
    if (value.toLowerCase() === "true") return true;
    if (/^\d+$/.test(value)) return Number(value);
    return value;
};
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
if (trustProxy !== null) {
    app.set("trust proxy", trustProxy);
}

// Attach a correlation ID to every request so support logs can trace a single
// browser action without exposing request contents to the client.
app.use((req, res, next) => {
    const suppliedRequestId = String(req.headers["x-request-id"] || "");
    req.requestId = /^[A-Za-z0-9._-]{1,100}$/.test(suppliedRequestId) ? suppliedRequestId : randomUUID();
    res.setHeader("X-Request-ID", req.requestId);
    next();
});

// Baseline browser hardening without adding a runtime dependency. These do not
// replace a full reverse-proxy/WAF policy, but prevent common unsafe defaults.
app.disable("x-powered-by");
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (req.secure || req.headers["x-forwarded-proto"] === "https") {
        res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
});

app.use(
    cors({
        origin: CLIENT_ORIGIN,
        credentials: true,
    })
);
app.use(express.json());

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDirectory = path.join(__dirname, "uploads");

// Profile photos are display assets. Concern evidence and enrollment proofs are
// deliberately excluded and are served only by authenticated download routes.
app.use("/uploads", (req, res, next) => {
    const requestedName = path.basename(req.path);
    if (!requestedName.startsWith("profile_")) {
        return res.status(404).json({ message: "File not found." });
    }
    return express.static(uploadsDirectory, {
        fallthrough: false,
        index: false,
        dotfiles: "deny",
        setHeaders: (response) => {
            response.setHeader("X-Content-Type-Options", "nosniff");
            response.setHeader("Cache-Control", "private, max-age=300");
        },
    })(req, res, next);
});

app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString(), rolloutFeatures: rolloutFeatures() });
});

// Readiness is intentionally separate from the liveness health check. A process
// can be running while its database is unavailable or migrations are incomplete.
app.get("/api/readiness", async (req, res) => {
    try {
        await pool.query("SELECT 1 AS database_ok");
        return res.json({ status: "ready", database: "ok", timestamp: new Date().toISOString() });
    } catch (error) {
        console.error("Readiness check failed:", error.message);
        return res.status(503).json({ status: "not_ready", database: "unavailable" });
    }
});

app.use("/api/auth", authRoutes);
app.use("/api/concerns", concernRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/school-years", schoolYearRoutes);
app.use("/api/revalidation-requests", revalidationRoutes);
app.use("/api/concern-metadata", concernMetadataRoutes);
app.use("/api/follow-ups", followUpRoutes);
app.use("/api/governance", governanceRoutes);

app.use((err, req, res, next) => {
    console.error(`[${req.requestId || "unknown-request"}]`, err);
    const status = err.status || 500;
    const message = process.env.NODE_ENV === "production"
        ? "Internal server error."
        : (err.message || "Internal server error.");
    res.status(status).json({ message, requestId: req.requestId });
});

export default app;
