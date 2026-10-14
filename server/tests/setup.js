import dotenv from "dotenv";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, "..", ".env.test"), override: true });

// Integration tests must never send real email or exchange production OAuth tokens.
process.env.GMAIL_USER = "";
process.env.GMAIL_FROM = "";
process.env.GMAIL_CLIENT_ID = "";
process.env.GMAIL_CLIENT_SECRET = "";
process.env.GMAIL_REFRESH_TOKEN = "";
