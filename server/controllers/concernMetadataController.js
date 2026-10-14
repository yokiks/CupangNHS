import pool from "../config/db.js";
import {
    getCategoryPolicyMapping,
    listActiveCategories,
    listGlobalPolicyReferences,
    listLegacyCategories,
    listSpecialClassifications,
} from "../services/policyMappingService.js";

export const getConcernCategories = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const categories = await listActiveCategories(conn);
        const groupMap = new Map();
        for (const category of categories) {
            if (!groupMap.has(category.groupKey)) {
                groupMap.set(category.groupKey, {
                    key: category.groupKey,
                    label: category.groupLabel,
                    categories: [],
                });
            }
            groupMap.get(category.groupKey).categories.push(category);
        }

        let legacyCategoryReport;
        if (req.user.role === "guidance_counselor") {
            const [legacyRows] = await conn.query(
                `SELECT cc.\`key\`, cc.label, COUNT(c.id) AS concern_count
                 FROM concern_categories cc
                 LEFT JOIN concerns c ON c.category_id = cc.id
                 WHERE cc.active = 0
                 GROUP BY cc.id, cc.\`key\`, cc.label
                 ORDER BY cc.display_order`
            );
            legacyCategoryReport = legacyRows.map((row) => ({
                key: row.key,
                label: row.label,
                concernCount: Number(row.concern_count || 0),
            }));
        }

        return res.json({
            categories,
            legacyCategories: await listLegacyCategories(conn),
            groups: [...groupMap.values()],
            globalPolicyReferences: await listGlobalPolicyReferences(conn),
            legacyCategoryReport,
        });
    } catch (error) {
        console.error("getConcernCategories error:", error);
        return res.status(500).json({ message: "Unable to load concern categories." });
    } finally {
        conn.release();
    }
};

export const getCategoryProcedures = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const mapping = await getCategoryPolicyMapping(conn, req.params.categoryKey, {
            studentOnly: req.user.role === "student",
        });
        if (!mapping || !mapping.category.active) {
            return res.status(404).json({ message: "Concern category not found." });
        }
        return res.json({
            ...mapping,
            notice: "These are initial system suggestions for authorized assessment; they are not legal findings or final case classifications.",
        });
    } catch (error) {
        console.error("getCategoryProcedures error:", error);
        return res.status(500).json({ message: "Unable to load category procedures." });
    } finally {
        conn.release();
    }
};

export const getSpecialClassifications = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        return res.json({ classifications: await listSpecialClassifications(conn) });
    } catch (error) {
        console.error("getSpecialClassifications error:", error);
        return res.status(500).json({ message: "Unable to load special classifications." });
    } finally {
        conn.release();
    }
};
