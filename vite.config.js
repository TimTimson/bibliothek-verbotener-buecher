import fs from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { CLUSTERS } from "./src/clusters.js";

// Händische Themen-Zuordnung (Ansicht #zuordnen): Im Dev-Server speichert POST /api/themen
// die Zuordnungen nach public/data/themen_manuell.json, damit sie im Projekt landen.
const MANUAL = path.resolve("public/data/themen_manuell.json");
const ALLOWED = new Set([...CLUSTERS.map((c) => c[0]), "rest"]);
function themenStore() {
  return {
    name: "themen-store",
    configureServer(server) {
      server.middlewares.use("/api/themen", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          return res.end();
        }
        let body = "";
        req.on("data", (c) => {
          body += c;
        });
        req.on("end", () => {
          try {
            const obj = JSON.parse(body);
            const clean = {};
            for (const k of Object.keys(obj).sort((a, b) => a - b)) {
              if (!/^\d+$/.test(k) || !ALLOWED.has(obj[k]))
                throw new Error(`ungültig: ${k} → ${obj[k]}`);
              clean[k] = obj[k];
            }
            fs.writeFileSync(MANUAL, JSON.stringify(clean, null, 1) + "\n");
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify({ ok: true, n: Object.keys(clean).length }));
          } catch (e) {
            res.statusCode = 400;
            res.end(String(e.message));
          }
        });
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), themenStore()],
  // die Zuordnungsdatei nicht beobachten, sonst lädt die Seite bei jedem Speichern neu
  server: { watch: { ignored: ["**/public/data/themen_manuell.json"] } },
});
