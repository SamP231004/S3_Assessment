import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const envPath = path.join(projectRoot, ".env");

function loadDotEnv(filePath) {
  if (!existsSync(filePath)) {
    return;
  }

  const raw = readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    let value = trimmed.slice(separatorIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!Object.hasOwn(process.env, key)) {
      process.env[key] = value;
    }
  }
}

loadDotEnv(envPath);

function asNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config = {
  projectRoot,
  host: process.env.HOST || "0.0.0.0", // Use 0.0.0.0 for cloud deployment
  port: asNumber(process.env.PORT, 3000), // Render provides PORT env var
  frontendDir: path.resolve(projectRoot, process.env.FRONTEND_DIR || "frontend/public"),
  apiBaseUrl: process.env.API_BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${asNumber(process.env.PORT, 3000)}`,
  dashboardRefreshMs: asNumber(process.env.DASHBOARD_REFRESH_MS, 1500),
  agentDelayMs: asNumber(process.env.AGENT_DELAY_MS, 120),
  maxBodyBytes: asNumber(process.env.MAX_BODY_BYTES, 1_000_000),
};
