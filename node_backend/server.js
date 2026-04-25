import http from "node:http";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import dotenv from "dotenv";
import {
  compareAdjacentLegislativeStages,
  compareBillVersions,
  fetchBillVersions,
} from "./bill_compare_service.js";

// Load repo-root `.env.local` so CONGRESS_API_KEY is shared with Next.js (file is gitignored).
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env.local") });

const PORT = Number(process.env.PORT || 3000);

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload, null, 2));
}

function parseBillRoute(pathname) {
  const versionsMatch = pathname.match(/^\/api\/bills\/(\d+)\/([a-z]+)\/(\d+)\/versions$/i);
  if (versionsMatch) {
    return {
      action: "versions",
      congress: versionsMatch[1],
      billType: versionsMatch[2].toLowerCase(),
      billNumber: versionsMatch[3],
    };
  }

  const compareMatch = pathname.match(/^\/api\/bills\/(\d+)\/([a-z]+)\/(\d+)\/compare$/i);
  if (compareMatch) {
    return {
      action: "compare",
      congress: compareMatch[1],
      billType: compareMatch[2].toLowerCase(),
      billNumber: compareMatch[3],
    };
  }

  const compareStagesMatch = pathname.match(
    /^\/api\/bills\/(\d+)\/([a-z]+)\/(\d+)\/compare-stages$/i
  );
  if (compareStagesMatch) {
    return {
      action: "compare-stages",
      congress: compareStagesMatch[1],
      billType: compareStagesMatch[2].toLowerCase(),
      billNumber: compareStagesMatch[3],
    };
  }

  return null;
}

const server = http.createServer(async (req, res) => {
  if (!req.url || req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === "/health") {
    return sendJson(res, 200, { ok: true });
  }

  const route = parseBillRoute(url.pathname);
  if (!route) {
    return sendJson(res, 404, { error: "Not found." });
  }

  try {
    if (route.action === "versions") {
      const versions = await fetchBillVersions(route.congress, route.billType, route.billNumber);
      return sendJson(res, 200, {
        bill: {
          congress: Number(route.congress),
          billType: route.billType,
          billNumber: Number(route.billNumber),
        },
        totalVersions: versions.length,
        versions,
      });
    }

    if (route.action === "compare") {
      const from = url.searchParams.get("from");
      const to = url.searchParams.get("to");
      if (!from || !to) {
        return sendJson(res, 400, {
          error:
            "Missing required query params. Provide ?from=<index|version-type>&to=<index|version-type>.",
        });
      }

      const result = await compareBillVersions({
        congress: route.congress,
        billType: route.billType,
        billNumber: route.billNumber,
        fromVersion: from,
        toVersion: to,
      });
      return sendJson(res, 200, result);
    }

    if (route.action === "compare-stages") {
      const result = await compareAdjacentLegislativeStages({
        congress: route.congress,
        billType: route.billType,
        billNumber: route.billNumber,
      });
      return sendJson(res, 200, result);
    }

    return sendJson(res, 404, { error: "Not found." });
  } catch (error) {
    return sendJson(res, 500, {
      error: error instanceof Error ? error.message : "Unexpected server error.",
    });
  }
});

server.listen(PORT, () => {
  console.log(`Bill comparison API listening on http://localhost:${PORT}`);
});
