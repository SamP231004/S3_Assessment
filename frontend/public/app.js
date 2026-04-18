const appConfig = window.APP_CONFIG ?? { apiBaseUrl: "" };
const sessionCountEl = document.getElementById("session-count");
const sessionListEl = document.getElementById("session-list");
const detailPanelEl = document.getElementById("detail-panel");
const refreshInterval = appConfig.dashboardRefreshMs || 1500;
let currentSelection = null;
let currentSessions = [];

function formatTimestamp(timestamp) {
  if (!timestamp) return "n/a";
  return new Date(timestamp).toLocaleTimeString();
}

function createStatLabel(label, value) {
  return `<div class="stat-item"><span class="stat-label">${label}</span><strong>${value}</strong></div>`;
}

function buildIssueList(issues) {
  if (!issues || issues.length === 0) {
    return `<div class="issue healthy">No issues detected</div>`;
  }

  return issues
    .map(
      (issue) => `
      <div class="issue issue-${issue.type}">
        <strong>${issue.title}</strong>
        <div class="issue-description">${issue.description}</div>
        <div class="issue-evidence">${issue.evidence.join(" · ")}</div>
      </div>
    `,
    )
    .join("");
}

function buildSessionTile(session) {
  const statusClass = session.status === "healthy" ? "status-healthy" : `status-${session.status}`;
  return `
    <button class="session-card ${currentSelection === session.sessionId ? "selected" : ""}" data-session-id="${session.sessionId}">
      <div class="session-row">
        <span class="session-id">${session.sessionId}</span>
        <span class="session-status ${statusClass}">${session.status}</span>
      </div>
      <div class="session-meta">
        <span>${session.metrics.totalEvents} events</span>
        <span>${session.metrics.uniqueSteps} steps</span>
        <span>${session.metrics.failureCount} failures</span>
      </div>
    </button>
  `;
}

function renderSessions(sessions) {
  currentSessions = sessions;
  sessionCountEl.textContent = `${sessions.length} tracked`;
  sessionListEl.innerHTML = sessions.map(buildSessionTile).join("");
  sessionListEl.querySelectorAll("button.session-card").forEach((button) => {
    button.addEventListener("click", () => {
      currentSelection = button.dataset.sessionId;
      renderSelectedSession();
    });
  });
}

function renderSelectedSession() {
  if (!currentSelection) {
    detailPanelEl.innerHTML = `<div class="empty">Select a session to inspect its event timeline and detector output.</div>`;
    return;
  }

  const session = currentSessions.find((item) => item.sessionId === currentSelection);
  if (!session) {
    detailPanelEl.innerHTML = `<div class="empty">Selected session is no longer available.</div>`;
    return;
  }

  detailPanelEl.innerHTML = `
    <div class="detail-header">
      <div>
        <h2>${session.sessionId}</h2>
        <div class="subtle">Status: <strong>${session.status}</strong></div>
      </div>
      <div class="detail-badges">
        ${createStatLabel("Events", session.metrics.totalEvents)}
        ${createStatLabel("Failures", session.metrics.failureCount)}
        ${createStatLabel("Step count", session.metrics.uniqueSteps)}
      </div>
    </div>
    <div class="session-insights">
      ${session.insights.map((text) => `<div class="insight">${text}</div>`).join("")}
    </div>
    <div class="issue-list">${buildIssueList(session.issues)}</div>
    <div class="timeline-heading">Recent events</div>
    <div id="timeline"></div>
  `;

  fetchSessionDetails(session.sessionId);
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }
  return response.json();
}

async function fetchSessions() {
  const result = await fetchJson(`${appConfig.apiBaseUrl}/api/sessions`);
  return result.sessions || [];
}

async function fetchSessionDetails(sessionId) {
  try {
    const result = await fetchJson(`${appConfig.apiBaseUrl}/api/sessions/${encodeURIComponent(sessionId)}`);
    const events = result.events || [];
    const timeline = document.getElementById("timeline");

    if (!timeline) return;

    if (events.length === 0) {
      timeline.innerHTML = `<div class="empty">No events available for this session yet.</div>`;
      return;
    }

    timeline.innerHTML = events
      .map(
        (event) => `
        <div class="timeline-row">
          <div class="timeline-meta">
            <span class="timeline-step">step ${event.step ?? "?"}</span>
            <span>${formatTimestamp(event.timestamp)}</span>
            <span class="timeline-action">${event.action}</span>
            <span class="timeline-status ${event.metadata.status}">${event.metadata.status}</span>
          </div>
          <div class="timeline-text"><strong>Input:</strong> ${event.input || "(none)"}</div>
          <div class="timeline-text"><strong>Output:</strong> ${event.output || "(none)"}</div>
        </div>
      `,
      )
      .join("");
  } catch (error) {
    const timeline = document.getElementById("timeline");
    if (timeline) {
      timeline.innerHTML = `<div class="empty">Unable to load session details.</div>`;
    }
    console.error(error);
  }
}

async function refreshUI() {
  try {
    const sessions = await fetchSessions();
    renderSessions(sessions);
    renderSelectedSession();
  } catch (error) {
    console.error("Failed to refresh sessions", error);
  }
}

async function triggerSimulation(scenario) {
  const statusEl = document.getElementById("simulation-status");
  const button = document.querySelector(`[data-scenario="${scenario}"]`);

  try {
    button.disabled = true;
    statusEl.textContent = `Running ${scenario} simulation...`;
    statusEl.className = "simulation-status";

    const response = await fetch(`${appConfig.apiBaseUrl}/api/simulate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ scenario }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const result = await response.json();
    statusEl.textContent = `✓ Simulation complete: ${result.eventsSent} events sent for ${scenario} scenario`;
    statusEl.className = "simulation-status success";

    // Refresh immediately to show new sessions
    await refreshUI();
  } catch (error) {
    console.error("Simulation failed:", error);
    statusEl.textContent = `✗ Simulation failed: ${error.message}`;
    statusEl.className = "simulation-status error";
  } finally {
    button.disabled = false;
  }
}

function initSimulationControls() {
  document.querySelectorAll(".scenario-btn").forEach((button) => {
    button.addEventListener("click", () => {
      const scenario = button.dataset.scenario;
      triggerSimulation(scenario);
    });
  });
}

initSimulationControls();
refreshUI();
setInterval(refreshUI, refreshInterval);
