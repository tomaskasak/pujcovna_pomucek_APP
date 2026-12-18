import { Router } from "express";
import { pool } from "../db.js";
import { asyncHandler } from "../asyncHandler.js";
import { mapProtocol } from "../mappers.js";

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(`SELECT id, client_id, reservation_ids, created_at FROM protocols ORDER BY created_at`);
    res.json(rows.map(mapProtocol));
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: "Protokol nenalezen." });
    const { rows } = await pool.query(`SELECT * FROM protocols WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: "Protokol nenalezen." });
    res.json({ ...mapProtocol(rows[0]), html: rows[0].html });
  })
);

// Uložení podepsaného protokolu. Podepsaný protokol se už nepřepisuje —
// při opravě se smaže a podepíše nový.
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const { clientId, reservationIds, html } = req.body || {};
    const ids = Array.isArray(reservationIds) ? reservationIds.filter((x) => UUID.test(String(x))) : [];
    if (ids.length === 0 || typeof html !== "string" || !html.trim()) {
      return res.status(400).json({ error: "Chybí výpůjčka nebo obsah protokolu." });
    }
    if (html.length > 3_000_000) return res.status(413).json({ error: "Protokol je příliš velký." });
    const { rows: found } = await pool.query(`SELECT id FROM reservations WHERE id = ANY($1::uuid[])`, [ids]);
    if (found.length !== ids.length) return res.status(404).json({ error: "Výpůjčka nenalezena." });
    const { rows } = await pool.query(
      `INSERT INTO protocols (client_id, reservation_ids, html) VALUES ($1, $2::uuid[], $3) RETURNING *`,
      [UUID.test(String(clientId)) ? clientId : null, ids, html]
    );
    res.status(201).json(mapProtocol(rows[0]));
  })
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: "Protokol nenalezen." });
    await pool.query(`DELETE FROM protocols WHERE id = $1`, [req.params.id]);
    res.status(204).end();
  })
);

export default router;
