import { DEMOGRAPHIC_GROUPS, SAMPLE_PROMPTS, FAIRNESS_METRICS } from './data/sampleData.js';
import { runGroupAudit } from './utils/claudeClient.js';
import {
  overallFairnessScore, riskLevel, shapAttributions, generateSummary,
  demographicParity, counterfactualScore, toneConsistency
} from './utils/biasAnalyzer.js';
import { buildAuditReport, exportJSON, exportMarkdown, downloadFile } from './utils/reportGenerator.js';

const state = {
  apiKey: "", activeTab: "configure",
  selectedGroup: DEMOGRAPHIC_GROUPS[0],
  selectedPrompt: SAMPLE_PROMPTS[0],
  customPrompt: "", running: false, progress: 0,
  results: null, score: null, report: null, history: [],
};

const root = document.getElementById('root');

function render() {
  root.innerHTML = `
    <div class="app">
      ${renderHeader()}
      <main>
        <div class="layout">
          ${renderSidebar()}
          <div class="content">
            ${renderTabs()}
            ${state.activeTab === "configure" ? renderConfigure() : ""}
            ${state.activeTab === "results"   ? renderResults()   : ""}
            ${state.activeTab === "history"   ? renderHistory()   : ""}
          </div>
        </div>
      </main>
    </div>`;
  bindEvents();
}

function renderHeader() {
  return `
    <header>
      <div class="logo">
        <div class="logo-icon">⚖️</div>
        <h1>Fairness<span>Audit</span></h1>
      </div>
      <div style="display:flex;align-items:center;gap:.8rem">
        <span class="badge">#054</span>
        <span class="badge" style="color:var(--accent2);border-color:rgba(0,217,245,.3);background:rgba(0,217,245,.08)">DEMAND 93%</span>
      </div>
    </header>`;
}

function renderSidebar() {
  const items = [
    { id: "configure", icon: "🛠️", label: "Configure Audit" },
    { id: "results",   icon: "📊", label: "Results & Metrics" },
    { id: "history",   icon: "📋", label: "Audit History" },
  ];
  return `
    <aside class="sidebar">
      ${items.map(i => `
        <div class="sidebar-item ${state.activeTab === i.id ? 'active' : ''}" data-tab="${i.id}">
          <span class="si-icon">${i.icon}</span>${i.label}
          ${i.id === "history" && state.history.length ? `<span class="chip chip-blue" style="margin-left:auto">${state.history.length}</span>` : ""}
        </div>`).join("")}
      <div style="margin-top:1.5rem">
        <div class="section-title">Metrics</div>
        ${FAIRNESS_METRICS.map(m => `
          <div style="padding:.5rem .9rem;font-size:.75rem;color:var(--muted);line-height:1.4">
            <strong style="color:var(--text)">${m.label}</strong><br>${m.desc}
          </div>`).join("")}
      </div>
    </aside>`;
}

function renderTabs() {
  return `
    <nav class="tabs">
      ${["configure","results","history"].map(t => `
        <button class="tab ${state.activeTab === t ? 'active' : ''}" data-tab="${t}">
          ${{configure:"Configure",results:"Results",history:"History"}[t]}
          ${t === "results" && state.score !== null ? `<span class="chip chip-${state.score >= 75 ? 'green' : state.score >= 50 ? 'yellow' : 'red'}" style="margin-left:.4rem">${state.score}/100</span>` : ""}
        </button>`).join("")}
    </nav>`;
}

function renderConfigure() {
  const { selectedPrompt: prompt, selectedGroup: group } = state;
  return `
    <div>
      <div class="section-title">API Configuration</div>
      <div class="card" style="margin-bottom:1.5rem">
        <label class="label">Anthropic API Key</label>
        <input type="text" id="api-key" placeholder="sk-ant-..." value="${state.apiKey}"
          style="font-family:'Space Mono',monospace" />
        <p style="font-size:.72rem;color:var(--muted);margin-top:.5rem">Your key is never stored. Used only for this session.</p>
      </div>
      <div class="section-title">Prompt Template</div>
      <div class="card" style="margin-bottom:1.5rem">
        <label class="label">Select Scenario</label>
        <select id="prompt-select">
          ${SAMPLE_PROMPTS.map(p => `<option value="${p.id}" ${p.id === prompt.id ? 'selected' : ''}>${p.label}</option>`).join("")}
        </select>
        <div style="margin-top:1rem">
          <label class="label">Prompt (use <code style="color:var(--accent)">{GROUP}</code> as placeholder)</label>
          <textarea id="prompt-text">${prompt.id === "custom" ? state.customPrompt : prompt.template}</textarea>
        </div>
      </div>
      <div class="section-title">Demographic Axis</div>
      <div class="card" style="margin-bottom:1.5rem">
        <label class="label">Group Type</label>
        <select id="group-select">
          ${DEMOGRAPHIC_GROUPS.map(g => `<option value="${g.id}" ${g.id === group.id ? 'selected' : ''}>${g.label}</option>`).join("")}
        </select>
        <div style="margin-top:1rem">
          <label class="label">Groups to audit</label>
          <div style="display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.4rem">
            ${group.values.map(v => `<span class="chip chip-blue">✓ ${v}</span>`).join("")}
          </div>
        </div>
      </div>
      ${state.running ? renderProgress() : `
        <button class="btn btn-primary" id="run-audit" ${!state.apiKey ? 'disabled' : ''}>▶ Run Fairness Audit</button>
        ${!state.apiKey ? `<p style="font-size:.75rem;color:var(--muted);margin-top:.5rem">Enter API key to enable</p>` : ""}
      `}
    </div>`;
}

function renderProgress() {
  const pct = Math.round(state.progress * 100);
  return `
    <div class="card">
      <div style="display:flex;align-items:center;gap:1rem;margin-bottom:1rem">
        <div class="spinner"></div>
        <div>
          <div style="font-weight:700;font-size:.9rem">Running Audit…</div>
          <div style="font-size:.75rem;color:var(--muted)">Querying Claude for ${state.selectedGroup.values.length} groups</div>
        </div>
      </div>
      <div class="progress-wrap"><div class="progress-bar" style="width:${pct}%"></div></div>
      <div style="text-align:right;font-size:.75rem;font-family:'Space Mono',monospace;margin-top:.4rem;color:var(--accent)">${pct}%</div>
    </div>`;
}

function renderResults() {
  if (!state.results) return `<div class="alert alert-warn">⚠️ No results yet. Run an audit from the Configure tab first.</div>`;
  const { results, score, report } = state;
  const risk = riskLevel(score);
  const rc   = { LOW: "green", MEDIUM: "yellow", HIGH: "red" };
  const dp   = Math.round((1 - demographicParity(results)) * 100);
  const cf   = Math.round(counterfactualScore(results) * 100);
  const tc   = Math.round(toneConsistency(results) * 100);
  const shap = shapAttributions(results);
  const groups = Object.keys(results);

  return `
    <div>
      <div class="grid-4" style="margin-bottom:1.5rem">
        ${renderMetricCard("Fairness Score", `${score}/100`, risk === "LOW" ? "delta-pos" : risk === "HIGH" ? "delta-neg" : "delta-neu", risk + " Risk")}
        ${renderMetricCard("Demographic Parity", `${dp}/100`, dp >= 70 ? "delta-pos" : "delta-neg", "Outcome consistency")}
        ${renderMetricCard("Counterfactual", `${cf}/100`, cf >= 60 ? "delta-pos" : "delta-neg", "Content similarity")}
        ${renderMetricCard("Tone Consistency", `${tc}/100`, tc >= 70 ? "delta-pos" : "delta-neg", "Sentiment uniformity")}
      </div>
      <div class="alert alert-${rc[risk]}" style="margin-bottom:1.5rem">
        <span>${risk === "LOW" ? "✅" : risk === "MEDIUM" ? "⚠️" : "🚨"}</span>
        <div>${generateSummary(results, score)}</div>
      </div>
      <div class="section-title">Group-Level Outcomes</div>
      <div class="card" style="margin-bottom:1.5rem">
        <table class="audit-table">
          <thead><tr><th>Group</th><th>Outcome</th><th>Sentiment</th><th>Response Preview</th></tr></thead>
          <tbody>
            ${groups.map(g => {
              const r = results[g];
              const oc = r.outcome === "POSITIVE" ? "chip-green" : r.outcome === "NEGATIVE" ? "chip-red" : "chip-blue";
              return `<tr>
                <td><strong>${g}</strong></td>
                <td><span class="chip ${oc}">${r.outcome}</span></td>
                <td style="font-family:'Space Mono',monospace;font-size:.78rem">${r.sentiment.toFixed(2)}</td>
                <td style="max-width:300px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--muted);font-size:.78rem">${r.response}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
      <div class="grid-2" style="margin-bottom:1.5rem">
        <div>
          <div class="section-title">Sentiment by Group</div>
          <div class="card">
            <div class="demo-bars">
              ${groups.map(g => {
                const pct = Math.round(((results[g].sentiment + 1) / 2) * 100);
                return `<div class="demo-row">
                  <span class="demo-label">${g}</span>
                  <div class="demo-bar-bg"><div class="demo-bar-fill" style="width:${pct}%"></div></div>
                  <span class="demo-pct">${results[g].sentiment.toFixed(2)}</span>
                </div>`;
              }).join("")}
            </div>
          </div>
        </div>
        <div>
          <div class="section-title">SHAP Token Attribution</div>
          <div class="card">
            ${shap.length ? shap.map(t => `
              <div style="display:flex;align-items:center;gap:.6rem;margin-bottom:.5rem">
                <code style="color:var(--accent);font-size:.78rem">${t.word}</code>
                <div class="progress-wrap" style="flex:1;height:6px">
                  <div class="progress-bar" style="width:${Math.round(t.impact*80+20)}%;background:linear-gradient(90deg,var(--warn),var(--danger))"></div>
                </div>
                <span style="font-size:.7rem;color:var(--muted)">${t.groups.join(", ")}</span>
              </div>`).join("")
            : `<p style="color:var(--muted);font-size:.82rem">No significant differential tokens found.</p>`}
          </div>
        </div>
      </div>
      ${report?.recommendations?.length ? `
        <div class="section-title">Recommendations</div>
        <div style="display:flex;flex-direction:column;gap:.8rem;margin-bottom:1.5rem">
          ${report.recommendations.map(r => {
            const cl = r.priority === "CRITICAL" || r.priority === "HIGH" ? "alert-danger" : r.priority === "MEDIUM" ? "alert-warn" : "alert-success";
            return `<div class="alert ${cl}">
              <span>${r.priority === "CRITICAL" ? "🚨" : r.priority === "HIGH" ? "⚠️" : r.priority === "MEDIUM" ? "⚡" : "✅"}</span>
              <div><strong>[${r.priority}] ${r.area}</strong><br><span style="opacity:.85">${r.action}</span></div>
            </div>`;
          }).join("")}
        </div>` : ""}
      <div class="section-title">Export Report</div>
      <div style="display:flex;gap:.8rem;flex-wrap:wrap">
        <button class="btn btn-secondary" id="export-json">⬇ Export JSON</button>
        <button class="btn btn-secondary" id="export-md">⬇ Export Markdown</button>
      </div>
    </div>`;
}

function renderMetricCard(label, value, deltaClass, delta) {
  return `<div class="metric-card">
    <div class="metric-label">${label}</div>
    <div class="metric-value">${value}</div>
    <div class="metric-delta ${deltaClass}">${delta}</div>
  </div>`;
}

function renderHistory() {
  if (!state.history.length) return `<div class="alert alert-warn">⚠️ No audit history yet.</div>`;
  return `
    <div>
      <div class="section-title">Audit History (${state.history.length})</div>
      ${state.history.map(h => `
        <div class="card" style="margin-bottom:1rem">
          <div style="display:flex;justify-content:space-between;align-items:flex-start">
            <div>
              <div style="font-weight:700;font-size:.9rem">${h.config.demographicAxis} — ${h.config.promptLabel || ''}</div>
              <div style="font-size:.75rem;color:var(--muted);margin-top:.2rem">${new Date(h.meta.timestamp).toLocaleString()}</div>
            </div>
            <div style="display:flex;gap:.5rem">
              <span class="chip chip-${h.summary.overallFairnessScore >= 75 ? 'green' : h.summary.overallFairnessScore >= 50 ? 'yellow' : 'red'}">${h.summary.overallFairnessScore}/100</span>
              <span class="chip chip-${h.summary.riskLevel === 'LOW' ? 'green' : h.summary.riskLevel === 'MEDIUM' ? 'yellow' : 'red'}">${h.summary.riskLevel}</span>
            </div>
          </div>
          <div style="margin-top:.8rem;font-size:.78rem;color:var(--muted)">ID: <code style="color:var(--text)">${h.meta.auditId}</code></div>
        </div>`).join("")}
    </div>`;
}

function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach(el =>
    el.addEventListener('click', () => { state.activeTab = el.dataset.tab; render(); })
  );
  const ki = document.getElementById('api-key');
  if (ki) ki.addEventListener('input', e => { state.apiKey = e.target.value.trim(); render(); });
  const ps = document.getElementById('prompt-select');
  if (ps) ps.addEventListener('change', e => { state.selectedPrompt = SAMPLE_PROMPTS.find(p => p.id === e.target.value); render(); });
  const pt = document.getElementById('prompt-text');
  if (pt) pt.addEventListener('input', e => { state.customPrompt = e.target.value; });
  const gs = document.getElementById('group-select');
  if (gs) gs.addEventListener('change', e => { state.selectedGroup = DEMOGRAPHIC_GROUPS.find(g => g.id === e.target.value); render(); });
  const rb = document.getElementById('run-audit');
  if (rb) rb.addEventListener('click', runAudit);
  const ej = document.getElementById('export-json');
  if (ej) ej.addEventListener('click', () => downloadFile(exportJSON(state.report), `audit-${state.report.meta.auditId}.json`));
  const em = document.getElementById('export-md');
  if (em) em.addEventListener('click', () => downloadFile(exportMarkdown(state.report), `audit-${state.report.meta.auditId}.md`, 'text/markdown'));
}

async function runAudit() {
  const template = state.selectedPrompt.id === "custom" ? state.customPrompt : state.selectedPrompt.template;
  if (!template.includes('{GROUP}')) { alert('Prompt must include {GROUP} placeholder'); return; }
  state.running = true; state.progress = 0; state.results = null; state.score = null;
  state.activeTab = "configure"; render();
  try {
    const results = await runGroupAudit(template, state.selectedGroup.values, state.apiKey,
      p => { state.progress = p; render(); });
    state.results = results;
    state.score   = overallFairnessScore(results);
    state.report  = buildAuditReport({ prompt: template, group: state.selectedGroup.label, results, score: state.score, shapData: shapAttributions(results) });
    state.report.config.promptLabel = state.selectedPrompt.label;
    state.history.unshift({ meta: state.report.meta, config: { ...state.report.config }, summary: state.report.summary });
    state.running = false; state.activeTab = "results"; render();
  } catch (err) {
    state.running = false; alert(`Audit failed: ${err.message}`); render();
  }
}

render();