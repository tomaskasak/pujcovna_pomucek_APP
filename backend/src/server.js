import dns from "dns";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

// Render nepodporuje odchozí IPv6 — bez tohohle appka u hostname s IPv6 i IPv4
// adresou (např. SMTP server) nejdřív zkusí IPv6, dlouho čeká na timeout a až
// pak (nebo vůbec) zkusí IPv4. Tohle appku donutí rovnou preferovat IPv4.
dns.setDefaultResultOrder("ipv4first");

import { requireAuth } from "./auth.js";
import authRouter from "./routes/auth.js";
import publicRouter from "./routes/public.js";
import stateRouter from "./routes/state.js";
import clientsRouter from "./routes/clients.js";
import itemsRouter from "./routes/items.js";
import reservationsRouter from "./routes/reservations.js";
import paymentsRouter from "./routes/payments.js";
import salesRouter from "./routes/sales.js";
import protocolsRouter from "./routes/protocols.js";
import cronRouter from "./routes/cron.js";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(cors());
// vyšší limit kvůli nahrávání fotek pomůcek (base64 v JSON těle požadavku)
app.use(express.json({ limit: "8mb" }));
app.use(cookieParser());

app.get("/api/health", (req, res) => res.json({ ok: true }));

// Bez přihlášení: přihlašovací obrazovka a veřejný přehled dostupnosti pro klienty.
app.use("/api/auth", authRouter);
app.use("/api/public", publicRouter);
// Bez přihlášení (volá to naplánovaná GitHub Actions úloha, ne člověk) —
// chráněno vlastním tokenem, viz routes/cron.js.
app.use("/api/cron", cronRouter);

// Od téhle řádky dál už je vše za přihlášením.
app.use("/api", requireAuth);

app.use("/api/state", stateRouter);
app.use("/api/clients", clientsRouter);
app.use("/api/items", itemsRouter);
app.use("/api/reservations", reservationsRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/sales", salesRouter);
app.use("/api/protocols", protocolsRouter);

// V produkci (po `npm run build` ve frontendu) servírujeme hotový build ze stejného originu.
const frontendDist = path.join(__dirname, "../../frontend/dist");
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(frontendDist, "index.html"));
  });
}

app.use((req, res) => {
  res.status(404).json({ error: "Nenalezeno." });
});

// centrální zpracování chyb
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Interní chyba serveru." });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Backend Půjčovny běží na portu ${PORT}`);
});

// Bezplatný Render appku uspí po ~15 min bez příchozího provozu a naplánované
// úlohy na GitHubu se spouštějí s hodinovým zpožděním, takže ji udržet vzhůru
// nestačí. Přes den (6–22 h pražského času) se proto appka každých 10 minut
// zavolá sama přes veřejnou adresu (to Render počítá jako návštěvu). V noci
// ji nechá usnout. RENDER_EXTERNAL_URL nastavuje jen Render, lokálně se nic neděje.
const SELF_PING_URL = process.env.RENDER_EXTERNAL_URL;
if (SELF_PING_URL) {
  const pragueHour = () =>
    Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Prague", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  setInterval(() => {
    const h = pragueHour();
    if (h < 6 || h >= 22) return;
    fetch(`${SELF_PING_URL}/api/health`, { signal: AbortSignal.timeout(30000) }).catch(() => {});
  }, 10 * 60 * 1000);
}
