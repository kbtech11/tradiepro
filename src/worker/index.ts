import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  processPendingBackgroundJobs,
  runPeriodicMaintenanceTick,
} from "../lib/queue";
import { prisma } from "../lib/prisma";

const envPath = resolve(process.cwd(), ".env");
if (existsSync(envPath)) {
  for (const rawLine of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const sep = line.indexOf("=");
    if (sep < 1) continue;
    const key = line.slice(0, sep).trim();
    let value = line.slice(sep + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

let running = true;

async function main() {
  console.log("[TradiePro Worker] Started background queue & follow-up runner.");

  let tickCount = 0;
  while (running) {
    try {
      if (tickCount % 4 === 0) {
        const res = await runPeriodicMaintenanceTick();
        if (
          res.queue.processed > 0 ||
          res.followUps.processed > 0 ||
          res.docAlerts > 0 ||
          res.invoices.recurringCreated > 0
        ) {
          console.log("[TradiePro Worker] Tick summary:", JSON.stringify(res));
        }
      } else {
        const res = await processPendingBackgroundJobs(25);
        if (res.processed > 0 || res.failed > 0) {
          console.log("[TradiePro Worker] Queue summary:", JSON.stringify(res));
        }
      }
    } catch (err) {
      console.error("[TradiePro Worker] Loop error:", err);
    }
    tickCount++;
    await new Promise((r) => setTimeout(r, 15_000));
  }

  await prisma.$disconnect();
  console.log("[TradiePro Worker] Stopped gracefully.");
}

process.on("SIGINT", () => {
  running = false;
});
process.on("SIGTERM", () => {
  running = false;
});

void main();
