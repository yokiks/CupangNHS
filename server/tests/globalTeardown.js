import { closePool } from "../config/db.js";

export default async function teardown() {
    await closePool();
}
