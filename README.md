# 🚀 S3 Assessment: Agent Behavior Monitor

This project implements a **lightweight monitoring system for unreliable AI development agents** 🤖⚡

It ingests **noisy, real-world event streams**, normalizes and deduplicates them, computes **per-session metrics**, detects behavioral issues like **loops 🔁, drift 🧭, and failures ❌**, and surfaces insights through a **minimal interactive dashboard 📊**.

> 💡 Built with a focus on **real-world robustness, practical heuristics, and system design thinking** — not just ideal-case logic.

---

## 🧠 What This System Does

* 📥 **Ingests agent activity** via API
* 🧹 **Cleans messy data** (duplicates, missing fields, out-of-order events)
* 🧠 **Analyzes behavior patterns** using heuristics
* 🚨 **Detects anomalies** (looping, drifting, failing)
* 📊 **Generates session-level insights**
* 🖥️ **Visualizes everything in a dashboard**
* 🤖 **Simulates realistic agent behavior** for testing

---

## ⚙️ Tech Stack

* 🟢 **Node.js** HTTP server (API + UI serving)
* 🌐 **Browser-based dashboard** (no build step)
* ⚡ **In-memory event store** (fast + simple setup)
* 🤖 **Node CLI simulator** (multi-session + noisy data)
* 🔧 `.env`-based configuration

---

## 🚀 Setup

1. Configure environment:

```bash
copy .env.example .env
```

2. Start the server:

```bash
npm start
# or
node server.js
```

3. Simulate agent behavior:

```bash
node agent.js --scenario normal
node agent.js --scenario loop --multi-session
node agent.js --scenario drift --multi-session
node agent.js --scenario failure
```

Or simply use the **dashboard buttons** 🖱️ to trigger simulations.

4. Open:

```
http://localhost:3000
```

---

## 🗂️ Project Structure

* `backend/` → API, detection logic, simulator
* `frontend/public/` → dashboard UI
* `.env` → runtime configuration
* `server.js`, `agent.js` → root entry points

---

## 🔌 API Overview

### 📥 `POST /events`

Accepts raw agent events.

Handles:

* ⏱️ Out-of-order timestamps
* 🔁 Duplicate events
* ⚠️ Missing metadata
* 🔢 Duplicate step numbers
* ⚡ High-frequency bursts
* 🔀 Mixed sessions

👉 Uses **content fingerprinting** to prevent duplicate inflation.

---

### 🤖 `POST /api/simulate`

Triggers simulation directly from UI:

```json
{
  "scenario": "normal | loop | drift | failure"
}
```

---

### 📊 `GET /api/sessions`

Returns session summaries.

### 📈 `GET /api/sessions/:id`

Returns session details + timeline.

---

## 🏗️ Architecture Overview

The system is designed to be **simple, transparent, and runnable locally**:

* Backend handles ingestion, ordering, metrics, and detection
* Events stored **per session in memory**
* Sessions recomputed from ordered event streams
* Frontend polls backend every ~1.5s

> ⚡ Focus: **correctness + clarity over premature optimization**

---

## 🧠 Detection Logic

### 🔁 Loop Detection

Avoids naive equality checks.

Uses:

* action similarity
* token overlap (input/output/file)
* step proximity
* oscillation patterns (A → B → A)

👉 Detects **repetitive behavior with variations**

---

### 🧭 Drift Detection

Compares early vs late session:

* topic/text overlap
* file usage
* action distribution

👉 Flags when agent **changes direction mid-task**

---

### ❌ Failure Detection

Based on:

* consecutive failures
* overall failure ratio

👉 Detects **retry loops + unstable sessions**

---

## 💾 Storage Choice

**In-memory store** chosen for:

* ⚡ fast setup
* 🧪 easy testing
* 🧠 simpler reasoning

**Trade-offs:**

* no persistence
* no scaling
* data loss on restart

---

## ⏱️ Real-Time vs Batch

* Near real-time updates
* UI polling (~1.5s)
* recompute-on-read

**Trade-off:**

* simpler than websockets
* less efficient at scale

---

## ⚖️ Time-Constrained Trade-offs

* No database (in-memory only)
* Polling instead of streaming
* Heuristic detection (no ML)
* No authentication layer
* No formal test suite (simulator used instead)

---

## 🧩 Notes

* Partial payloads are normalized (not rejected)
* Missing status → `unknown`
* Events sorted by timestamp + ingestion order

---

## 🌍 Environment Variables

* `PORT`
* `API_BASE_URL`
* `DASHBOARD_REFRESH_MS`
* `MAX_BODY_BYTES`

---

## 👨‍💻 About Me

Full-Stack Software Developer with strong experience building scalable SaaS applications using React.js, Next.js, Node.js, Express,
MongoDB, and AWS. Proven ability to design secure payment systems, implement real-time and AI-powered features, and deliver
production-grade web platforms. Proficient in CI/CD pipelines, API integrations, and cloud-native deployments. Active open-source
contributor with multiple merged PRs across community projects, driven to ship high-impact solutions in real-world environments.

---

## 🔗 Links

* 🌐 Portfolio: [https://samp231004.github.io/Portfolio/](https://samp231004.github.io/Portfolio/)
* 💻 GitHub: [https://github.com/SamP231004](https://github.com/SamP231004)
* 📄 Resume: [https://drive.google.com/file/d/1Ci5U-3jc_Xhmj7oOVeFsdix1uGfOCAom/view?usp=sharing](https://drive.google.com/file/d/1Ci5U-3jc_Xhmj7oOVeFsdix1uGfOCAom/view?usp=sharing)

---