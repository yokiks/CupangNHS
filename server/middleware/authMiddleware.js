import jwt from "jsonwebtoken";
import { getJwtSecret } from "../config/security.js";
import pool from "../config/db.js";
import { hasPermission } from "../services/permissionService.js";
import { canAccountUseSystem } from "../services/accountAccess.js";

export const authenticate = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    let token = null;

    if (authHeader && authHeader.startsWith("Bearer ")) {
        token = authHeader.split(" ")[1];
    }

    if (!token) {
        return res.status(401).json({ message: "Authorization token missing" });
    }

    let decoded;
    try {
        decoded = jwt.verify(token, getJwtSecret());
    } catch (error) {
        return res.status(401).json({ message: "Invalid or expired token" });
    }

    // A valid token is not enough: the account may have been deleted, rejected,
    // or had its role changed since the token was issued.
    let account;
    try {
        const [rows] = await pool.query(
            "SELECT role, account_status FROM users WHERE id = ? LIMIT 1",
            [decoded.id]
        );
        account = rows[0];
    } catch (error) {
        console.error("authenticate account lookup error:", error);
        return res.status(500).json({ message: "Unable to verify account." });
    }

    if (!account || !canAccountUseSystem(account.role, account.account_status)) {
        return res.status(401).json({ message: "Your account no longer has access. Please sign in again." });
    }

    req.user = { ...decoded, role: account.role };
    next();
};

export const authorize = (roles = []) => {
    return (req, res, next) => {
        if (!roles.length || roles.includes(req.user.role)) {
            return next();
        }
        return res.status(403).json({ message: "You are not allowed to perform this action." });
    };
};

export const authorizePermission = permission => async (req, res, next) => {
    const conn = await pool.getConnection();
    try {
        if (await hasPermission(conn, req.user.role, permission)) return next();
        return res.status(403).json({ message: "You are not allowed to perform this action." });
    } catch (error) {
        console.error("permission authorization error:", error);
        return res.status(500).json({ message: "Unable to verify access permission." });
    } finally {
        conn.release();
    }
};

