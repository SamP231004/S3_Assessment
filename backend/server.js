import crypto from "node:crypto";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { buildSessions } from "./agent.js";

const allowedActions = new Set(["read_file", "write_file", "run_command", "llm_call"]);
const stopTokens = new Set([
  "inspect",
  "loaded",
  "updated",
  "drafted",
  "plan",
  "about",
  "reason",
  "adjust",
  "added",
  "tests",
  "test",
  "still",
  "again",
  "check",
  "clean",
  "component",
  "flow",
  "logic",
]);
const store = {
  sessions: new Map(),
  dedupeKeys: new Set(),
  ingestionIndex: 0,
};

function tokenize(value) {
  return String(value)
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/)
    .filter((token) => token.length > 2 && !stopTokens.has(token));
}

function jaccardSimilarity(left, right) {
  const leftTokens = new Set(tokenize(left));
  const rightTokens = new Set(tokenize(right));

  if (leftTokens.size === 0 && rightTokens.size === 0) {
    return 1;
  }

  let intersection = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      intersection += 1;
    }
  }

  const union = new Set([...leftTokens, ...rightTokens]).size;
  return union === 0 ? 0 : intersection / union;
}

function normalizeNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return null;
}

function asString(value) {
  if (typeof value === "string") {
    return value;
  }

  if (value === undefined || value === null) {
    return "";
  }

  return String(value);
}

function hash(value) {
  return crypto.createHash("sha1").update(value).digest("hex");
}

function normalizeEvent(payload) {
  const metadata = payload && typeof payload.metadata === "object" && payload.metadata !== null ? payload.metadata : {};
  const sessionId = asString(payload.session_id).trim() || "unknown-session";
  const timestamp = normalizeNumber(payload.timestamp) ?? Date.now();
  const step = normalizeNumber(payload.step);
  const action = allowedActions.has(payload.action) ? payload.action : "llm_call";
  const input = asString(payload.input).replace(/\s+/g, " ").trim();
  const output = asString(payload.output).replace(/\s+/g, " ").trim();
  const file = asString(metadata.file).trim() || undefined;
  const status = metadata.status === "success" || metadata.status === "failure" ? metadata.status : "unknown";
  const partial =
    payload.session_id === undefined ||
    payload.timestamp === undefined ||
    payload.step === undefined ||
    payload.action === undefined ||
    payload.metadata === undefined;

  const fingerprint = JSON.stringify({
    sessionId,
    timestamp,
    step,
    action,
    input,
    output,
    file: file ?? "",
    status,
  });

  return {
    event_id: hash(`${fingerprint}:${store.ingestionIndex}`),
    dedupe_key: hash(fingerprint),
    session_id: sessionId,
    timestamp,
    ingestion_index: store.ingestionIndex++,
    step,
    action,
    input,
    output,
    metadata: {
      file,
      status,
    },
    partial,
  };
}

function topicSignature(event) {
  return [event.action, event.metadata.file ?? "", event.input, event.output].filter(Boolean).join(" ");
}

function sortEvents(events) {
  return [...events].sort((left, right) => {
    if (left.timestamp !== right.timestamp) {
      return left.timestamp - right.timestamp;
    }

    return left.ingestion_index - right.ingestion_index;
  });
}

function countActions(events) {
  const counts = {
    read_file: 0,
    write_file: 0,
    run_command: 0,
    llm_call: 0,
  };

  for (const event of events) {
    counts[event.action] += 1;
  }

  return counts;
}

function computeMetrics(events) {
  const actionDistribution = countActions(events);
  const successCount = events.filter((event) => event.metadata.status === "success").length;
  const failureCount = events.filter((event) => event.metadata.status === "failure").length;
  const unknownCount = events.filter((event) => event.metadata.status === "unknown").length;
  const uniqueSteps = new Set(events.map((event) => event.step).filter((step) => step !== null)).size;

  return {
    totalEvents: events.length,
    uniqueSteps,
    successCount,
    failureCount,
    unknownCount,
    failureRatio: events.length === 0 ? 0 : failureCount / events.length,
    actionDistribution,
    lastTimestamp: events.length ? events[events.length - 1].timestamp : null,
  };
}

function detectLoops(events) {
  if (events.length < 5) {
    return [];
  }

  let repeatedClusterCount = 0;
  let oscillationCount = 0;
  const evidence = new Set();

  for (let index = 1; index < events.length; index += 1) {
    const previous = events[index - 1];
    const current = events[index];
    const sameAction = previous.action === current.action;
    const closeStep = previous.step !== null && current.step !== null && Math.abs(previous.step - current.step) <= 1;
    const similarText = jaccardSimilarity(topicSignature(previous), topicSignature(current)) >= 0.6;

    if (sameAction && similarText && closeStep) {
      repeatedClusterCount += 1;
      evidence.add(`${current.action} repeated around step ${current.step ?? "unknown"}`);
    }

    if (index >= 2) {
      const earlier = events[index - 2];
      const abaPattern =
        earlier.action === current.action &&
        jaccardSimilarity(topicSignature(earlier), topicSignature(current)) >= 0.55 &&
        jaccardSimilarity(topicSignature(earlier), topicSignature(previous)) < 0.45;

      if (abaPattern) {
        oscillationCount += 1;
        evidence.add(`possible back-and-forth between steps ${earlier.step ?? "?"} and ${current.step ?? "?"}`);
      }
    }
  }

  const repeatDensity = repeatedClusterCount / Math.max(events.length - 1, 1);
  const uniqueSteps = new Set(events.map((event) => event.step).filter((step) => step !== null)).size;
  const actionCounts = Object.values(countActions(events)).sort((left, right) => right - left);
  const dominantActionShare =
    actionCounts.slice(0, 2).reduce((sum, value) => sum + value, 0) / Math.max(events.length, 1);
  const compressedStepSpace = uniqueSteps <= Math.max(3, Math.ceil(events.length * 0.35));
  const operationalLoop = events.length >= 10 && compressedStepSpace && dominantActionShare >= 0.85;

  if ((repeatedClusterCount >= 3 && (repeatDensity >= 0.35 || oscillationCount >= 2)) || operationalLoop) {
    return [
      {
        type: "loop",
        severity: repeatDensity >= 0.5 || operationalLoop ? "high" : "medium",
        title: "Loop-like repetition detected",
        description:
          "The session revisits highly similar actions with only minor variation, which suggests the agent is spinning rather than progressing.",
        evidence: [
          ...[...evidence].slice(0, 3),
          `unique steps ${uniqueSteps}/${events.length}`,
          `top-two action share ${dominantActionShare.toFixed(2)}`,
        ].slice(0, 5),
      },
    ];
  }

  return [];
}

function detectDrift(events) {
  const scoredEvents = events.filter((event) => !event.partial);
  if (scoredEvents.length < 6) {
    return [];
  }

  const mid = Math.floor(scoredEvents.length / 2);
  const early = scoredEvents.slice(0, mid);
  const late = scoredEvents.slice(mid);
  const overlap = jaccardSimilarity(early.map(topicSignature).join(" "), late.map(topicSignature).join(" "));

  const adjacentSimilarities = [];
  for (let index = 1; index < events.length; index += 1) {
    adjacentSimilarities.push(jaccardSimilarity(topicSignature(events[index - 1]), topicSignature(events[index])));
  }

  const boundarySimilarity = adjacentSimilarities[Math.max(mid - 1, 0)] ?? 1;
  const earlyInternal =
    early.length < 2
      ? 1
      : early
          .slice(1)
          .map((event, index) => jaccardSimilarity(topicSignature(early[index]), topicSignature(event)))
          .reduce((sum, value) => sum + value, 0) / Math.max(early.length - 1, 1);
  const lateInternal =
    late.length < 2
      ? 1
      : late
          .slice(1)
          .map((event, index) => jaccardSimilarity(topicSignature(late[index]), topicSignature(event)))
          .reduce((sum, value) => sum + value, 0) / Math.max(late.length - 1, 1);

  const earlyFiles = new Set(early.map((event) => event.metadata.file).filter(Boolean));
  const lateFiles = new Set(late.map((event) => event.metadata.file).filter(Boolean));
  let sharedFiles = 0;
  for (const file of earlyFiles) {
    if (lateFiles.has(file)) {
      sharedFiles += 1;
    }
  }

  const sharedFileRatio =
    Math.max(earlyFiles.size, lateFiles.size) === 0 ? 1 : sharedFiles / Math.max(earlyFiles.size, lateFiles.size);
  const fileThemeOverlap = jaccardSimilarity([...earlyFiles].join(" "), [...lateFiles].join(" "));
  const earlyActions = countActions(early);
  const lateActions = countActions(late);
  const actionShift =
    Math.abs(earlyActions.read_file - lateActions.read_file) +
    Math.abs(earlyActions.write_file - lateActions.write_file) +
    Math.abs(earlyActions.run_command - lateActions.run_command) +
    Math.abs(earlyActions.llm_call - lateActions.llm_call);
  const actionShiftRatio = actionShift / Math.max(scoredEvents.length, 1);

  const abruptBoundary = boundarySimilarity <= 0.14;
  const coherentHalves = earlyInternal >= 0.1 || lateInternal >= 0.1;

  if (overlap <= 0.28 && abruptBoundary && coherentHalves && fileThemeOverlap <= 0.2) {
    return [
      {
        type: "drift",
        severity: overlap <= 0.16 ? "high" : "medium",
        title: "Intent drift detected",
        description:
          "The later half of the session diverges materially from the earlier working set, which suggests the agent may have changed direction mid-task.",
        evidence: [
          `early/late topic overlap ${overlap.toFixed(2)}`,
          `boundary similarity ${boundarySimilarity.toFixed(2)}`,
          `file theme overlap ${fileThemeOverlap.toFixed(2)}`,
          `shared file ratio ${sharedFileRatio.toFixed(2)}`,
          `action shift ratio ${actionShiftRatio.toFixed(2)}`,
        ],
      },
    ];
  }

  return [];
}

function detectFailures(events) {
  let currentRun = 0;
  let maxRun = 0;

  for (const event of events) {
    if (event.metadata.status === "failure") {
      currentRun += 1;
      maxRun = Math.max(maxRun, currentRun);
    } else {
      currentRun = 0;
    }
  }

  const failureCount = events.filter((event) => event.metadata.status === "failure").length;
  const failureRatio = events.length === 0 ? 0 : failureCount / events.length;

  if (maxRun >= 3 || (events.length >= 5 && failureRatio >= 0.45)) {
    return [
      {
        type: "failure",
        severity: maxRun >= 4 || failureRatio >= 0.6 ? "high" : "medium",
        title: "Failure pattern detected",
        description:
          "The session shows either repeated failing retries or an abnormal overall failure rate, indicating the agent is not recovering effectively.",
        evidence: [
          `max consecutive failures ${maxRun}`,
          `failure ratio ${failureRatio.toFixed(2)}`,
          `failure events ${failureCount}/${events.length}`,
        ],
      },
    ];
  }

  return [];
}

function buildInsights(metrics, issues) {
  const insights = [`${metrics.totalEvents} events observed across ${metrics.uniqueSteps} unique steps with ${metrics.failureCount} failures.`];
  const busiestAction = Object.entries(metrics.actionDistribution).sort((left, right) => right[1] - left[1])[0];

  if (busiestAction) {
    insights.push(`${busiestAction[0]} is the dominant action type at ${busiestAction[1]} events.`);
  }

  insights.push(
    issues.length === 0
      ? "No strong anomaly signature crossed the alert boundary for this session."
      : issues.map((issue) => issue.title).join(" "),
  );

  return insights;
}

function buildSessionSummary(sessionId) {
  const events = sortEvents(store.sessions.get(sessionId) ?? []);
  const metrics = computeMetrics(events);
  const issues = [...detectLoops(events), ...detectDrift(events), ...detectFailures(events)];

  let status = "healthy";
  if (issues.length > 1) {
    status = "mixed";
  } else if (issues[0]?.type === "loop") {
    status = "looping";
  } else if (issues[0]?.type === "drift") {
    status = "drifting";
  } else if (issues[0]?.type === "failure") {
    status = "failing";
  }

  return {
    sessionId,
    status,
    metrics,
    issues,
    insights: buildInsights(metrics, issues),
  };
}

function ingest(payload) {
  const event = normalizeEvent(payload);
  const duplicate = store.dedupeKeys.has(event.dedupe_key);

  if (!duplicate) {
    const current = store.sessions.get(event.session_id) ?? [];
    current.push(event);
    store.sessions.set(event.session_id, current);
    store.dedupeKeys.add(event.dedupe_key);
  }

  return {
    accepted: !duplicate,
    duplicate,
    event,
    summary: buildSessionSummary(event.session_id),
  };
}

function listSessions() {
  return [...store.sessions.keys()]
    .map((sessionId) => buildSessionSummary(sessionId))
    .sort((left, right) => (right.metrics.lastTimestamp ?? 0) - (left.metrics.lastTimestamp ?? 0));
}

function sessionDetails(sessionId) {
  return {
    session: buildSessionSummary(sessionId),
    events: sortEvents(store.sessions.get(sessionId) ?? []),
  };
}

function json(response, statusCode, body) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  response.end(JSON.stringify(body));
}

function notFound(response) {
  response.writeHead(404, {
    "Content-Type": "text/plain; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  response.end("Not found");
}

async function staticFile(response, fileName, contentType) {
  const filePath = path.join(config.frontendDir, fileName);
  const body = await readFile(filePath);
  response.writeHead(200, {
    "Content-Type": contentType,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  response.end(body);
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let raw = "";

    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > config.maxBodyBytes) {
        reject(new Error("Body too large"));
      }
    });

    request.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });

    request.on("error", reject);
  });
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);

  // Handle preflight requests
  if (request.method === 'OPTIONS') {
    response.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    response.end();
    return;
  }

  try {
    if (request.method === "GET" && url.pathname === "/") {
      await staticFile(response, "index.html", "text/html; charset=utf-8");
      return;
    }

    if (request.method === "GET" && url.pathname === "/app.css") {
      await staticFile(response, "app.css", "text/css; charset=utf-8");
      return;
    }

    if (request.method === "GET" && url.pathname === "/app.js") {
      await staticFile(response, "app.js", "application/javascript; charset=utf-8");
      return;
    }

    if (request.method === "GET" && url.pathname === "/app-config.js") {
      response.writeHead(200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      });
      response.end(
        `window.APP_CONFIG = ${JSON.stringify({
          apiBaseUrl: config.apiBaseUrl,
          dashboardRefreshMs: config.dashboardRefreshMs,
        })};`,
      );
      return;
    }

    if (request.method === "POST" && url.pathname === "/events") {
      const payload = await readJsonBody(request);
      const result = ingest(payload);
      json(response, result.accepted ? 202 : 200, {
        accepted: result.accepted,
        duplicate: result.duplicate,
        normalized_event: result.event,
        session: result.summary,
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/simulate") {
      const payload = await readJsonBody(request);
      const scenario = payload.scenario;

      if (!scenario || !["normal", "loop", "drift", "failure"].includes(scenario)) {
        json(response, 400, { error: "Invalid scenario. Must be one of: normal, loop, drift, failure" });
        return;
      }

      try {
        const events = buildSessions(scenario, false); // Single session for web triggers
        let eventsSent = 0;

        // Send events synchronously to avoid overwhelming the system
        for (const eventPayload of events) {
          const result = ingest(eventPayload);
          if (result.accepted) {
            eventsSent += 1;
          }
        }

        json(response, 200, {
          scenario,
          eventsSent,
          message: `Successfully simulated ${scenario} scenario with ${eventsSent} events`
        });
      } catch (error) {
        json(response, 500, { error: `Simulation failed: ${error.message}` });
      }
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/sessions") {
      json(response, 200, { sessions: listSessions() });
      return;
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/sessions/")) {
      const sessionId = decodeURIComponent(url.pathname.replace("/api/sessions/", ""));
      json(response, 200, sessionDetails(sessionId));
      return;
    }

    notFound(response);
  } catch (error) {
    json(response, 500, {
      error: error instanceof Error ? error.message : "Unknown server error",
    });
  }
});

server.listen(config.port, () => {
  console.log(`Agent monitor running at http://${config.host}:${config.port}`);
});
