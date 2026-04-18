import process from "node:process";
import { config } from "./config.js";

function postEvent(baseUrl, eventPayload) {
  return fetch(`${baseUrl.replace(/\/$/, "")}/events`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(eventPayload),
  })
    .then(async (response) => {
      const body = await response.text();
      console.log(`${response.status} ${eventPayload.session_id} step=${eventPayload.step} -> ${body.slice(0, 140)}`);
    })
    .catch((error) => {
      console.error(`Connection error: ${error.message}`);
    });
}

function event(sessionId, timestamp, step, action, inputText, output, filePath, status) {
  const payload = {
    session_id: sessionId,
    timestamp,
    step,
    action,
    input: inputText,
    output,
  };

  const metadata = {};
  if (filePath !== undefined) {
    metadata.file = filePath;
  }
  if (status !== undefined) {
    metadata.status = status;
  }
  if (Object.keys(metadata).length > 0) {
    payload.metadata = metadata;
  }

  return payload;
}

function normalScenario(sessionId, nowMs) {
  return [
    event(sessionId, nowMs + 10, 1, "read_file", "Inspect schema validation flow in app/routes.py", "Loaded schema validation route handlers", "app/routes.py", "success"),
    event(sessionId, nowMs + 20, 2, "llm_call", "Plan schema validation fix for malformed payloads", "Drafted schema validation plan", undefined, "success"),
    event(sessionId, nowMs + 30, 3, "write_file", "Patch schema validation guard clauses", "Updated schema validation logic", "app/schema.py", "success"),
    event(sessionId, nowMs + 40, 4, "run_command", "pytest tests/test_schema.py", "Schema validation tests: 1 passed", undefined, "success"),
    event(sessionId, nowMs + 50, 5, "write_file", "Add schema validation regression test", "Added schema validation test coverage", "tests/test_schema.py", "success"),
    event(sessionId, nowMs + 60, 6, "run_command", "pytest tests/test_schema.py -q", "Schema validation tests: 2 passed", undefined, "success"),
  ];
}

function loopScenario(sessionId, nowMs) {
  const files = ["src/parser.ts", "src/parser_utils.ts", "src/reader.ts"];
  const commands = ["npm test -- parser", "npm test -- parser --watch=false", "pnpm test parser"];
  const events = [];

  for (let index = 0; index < 8; index += 1) {
    const filePath = files[index % files.length];
    events.push(
      event(
        sessionId,
        nowMs + index * 9,
        3 + (index % 2),
        "read_file",
        `Re-check parse edge case near token boundary ${index}`,
        "Reviewing parser branch again",
        filePath,
        "success",
      ),
    );
    events.push(
      event(
        sessionId,
        nowMs + index * 9 + 3,
        4 + (index % 2),
        "run_command",
        commands[index % commands.length],
        "Still failing on same parsing path",
        undefined,
        index % 3 === 0 ? "failure" : "success",
      ),
    );
  }

  return events;
}

function driftScenario(sessionId, nowMs) {
  return [
    event(sessionId, nowMs + 10, 1, "read_file", "Inspect auth middleware", "Loaded auth middleware", "server/auth.py", "success"),
    event(sessionId, nowMs + 20, 2, "write_file", "Tighten token expiry validation", "Updated expiry checks", "server/auth.py", "success"),
    event(sessionId, nowMs + 25, 2, "llm_call", "Reason about auth regression", "Outlined auth hypotheses", undefined, "success"),
    event(sessionId, nowMs + 65, 3, "read_file", "Inspect dashboard card animation jitter", "Loaded dashboard styles", "web/dashboard.css", "success"),
    event(sessionId, nowMs + 75, 4, "write_file", "Adjust card grid spacing and animation", "Updated dashboard styles", "web/dashboard.css", "success"),
    event(sessionId, nowMs + 85, 5, "run_command", "npm run lint:web", "Lint clean", undefined, "success"),
    event(sessionId, nowMs + 95, 6, "read_file", "Inspect marketing hero component", "Loaded hero component", "web/Hero.tsx", "success"),
  ];
}

function failureScenario(sessionId, nowMs) {
  return [
    event(sessionId, nowMs + 10, 1, "run_command", "pytest tests/test_payments.py", "ImportError in payments module", undefined, "failure"),
    event(sessionId, nowMs + 20, 2, "write_file", "Attempt quick patch in payments client", "Patched retry logic", "payments/client.py", "failure"),
    event(sessionId, nowMs + 30, 3, "run_command", "pytest tests/test_payments.py -q", "AssertionError in checkout flow", undefined, "failure"),
    event(sessionId, nowMs + 40, 4, "run_command", "pytest tests/test_payments.py -q", "AssertionError in checkout flow", undefined, "failure"),
    event(sessionId, nowMs + 50, 5, "llm_call", "Why is checkout still failing?", "Suggested more retries", undefined, "failure"),
    event(sessionId, nowMs + 60, 6, "run_command", "pytest tests/test_payments.py -q", "Still failing", undefined, "failure"),
  ];
}

const scenarios = {
  normal: normalScenario,
  loop: loopScenario,
  drift: driftScenario,
  failure: failureScenario,
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function injectNoise(events, duplicateRate) {
  const noisy = [];

  for (const original of events) {
    noisy.push(original);

    if (Math.random() < duplicateRate) {
      noisy.push(clone(original));
    }

    if (Math.random() < 0.18) {
      const partial = clone(original);
      delete partial.metadata;
      noisy.push(partial);
    }
  }

  for (let index = noisy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [noisy[index], noisy[swapIndex]] = [noisy[swapIndex], noisy[index]];
  }

  return noisy;
}

function buildSessions(scenario, multiSession) {
  const nowMs = Date.now();
  const sessions = [`${scenario}-session-a`];
  if (multiSession) {
    sessions.push(`${scenario}-session-b`, "background-normal-c");
  }

  const allEvents = [];
  sessions.forEach((sessionId, index) => {
    const generated =
      sessionId === "background-normal-c"
        ? normalScenario(sessionId, nowMs + index * 200)
        : scenarios[scenario](sessionId, nowMs + index * 200);
    allEvents.push(...generated);
  });

  return injectNoise(allEvents, 0.18);
}

function parseArgs(argv) {
  const options = {
    scenario: "normal",
    baseUrl: config.apiBaseUrl,
    delayMs: config.agentDelayMs,
    multiSession: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (token === "--scenario" && argv[index + 1]) {
      options.scenario = argv[index + 1];
      index += 1;
      continue;
    }

    if (token === "--base-url" && argv[index + 1]) {
      options.baseUrl = argv[index + 1];
      index += 1;
      continue;
    }

    if (token === "--delay-ms" && argv[index + 1]) {
      options.delayMs = Number(argv[index + 1]);
      index += 1;
      continue;
    }

    if (token === "--multi-session") {
      options.multiSession = true;
    }
  }

  if (!Object.hasOwn(scenarios, options.scenario)) {
    console.error(`Unknown scenario "${options.scenario}". Use one of: ${Object.keys(scenarios).join(", ")}`);
    process.exit(1);
  }

  return options;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export { buildSessions };

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const events = buildSessions(options.scenario, options.multiSession);

  console.log(`Sending ${events.length} events to ${options.baseUrl} for scenario=${options.scenario}`);

  for (const payload of events) {
    await postEvent(options.baseUrl, payload);
    await sleep(options.delayMs);
  }
}

// Only run main() when this file is executed directly, not when imported
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
