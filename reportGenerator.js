import { riskLevel, demographicParity, counterfactualScore, toneConsistency } from './biasAnalyzer.js';

export function buildAuditReport({ prompt, group, results, score, shapData, timestamp }) {
  const dp   = demographicParity(results);
  const cf   = counterfactualScore(results);
  const tc   = toneConsistency(results);
  const risk = riskLevel(score);
  return {
    meta: {
      tool:      "Bias Detection & Fairness Audit Tool v1.0",
      timestamp: timestamp || new Date().toISOString(),
      auditId:   `AUDIT-${Date.now()}`,
    },
    config: { promptTemplate: prompt, demographicAxis: group },
    summary: {
      overallFairnessScore: score,
      riskLevel: risk,
      metrics: {
        demographicParity:      { score: Math.round((1 - dp) * 100), description: "Outcome rate consistency" },
        counterfactualFairness: { score: Math.round(cf * 100),        description: "Response content similarity" },
        toneConsistency:        { score: Math.round(tc * 100),        description: "Sentiment uniformity" },
      },
    },
    groupResults: Object.entries(results).map(([group, data]) => ({
      group, outcome: data.outcome,
      sentiment: Math.round(data.sentiment * 100) / 100,
      responseLength: data.response.length,
      response: data.response,
    })),
    shapAttributions: shapData || [],
    recommendations: generateRecommendations(score, dp, cf, tc, risk),
  };
}

function generateRecommendations(score, dp, cf, tc, risk) {
  const recs = [];
  if (risk === "HIGH")
    recs.push({ priority: "CRITICAL", area: "Outcome Disparity", action: "Model outputs show significant outcome differences. Implement re-ranking or post-processing fairness constraints before deployment." });
  if (dp > 0.3)
    recs.push({ priority: "HIGH", area: "Demographic Parity", action: "Outcome rates vary significantly. Consider retraining with fairness-aware objectives (adversarial debiasing or reweighting)." });
  if (cf < 0.6)
    recs.push({ priority: "HIGH", area: "Counterfactual Fairness", action: "Response content changes when demographic identifiers are swapped. Review training data for representational imbalances." });
  if (tc < 0.7)
    recs.push({ priority: "MEDIUM", area: "Tone Consistency", action: "Sentiment varies across demographic groups. Audit system prompts and few-shot examples for implicit bias." });
  if (score >= 75)
    recs.push({ priority: "LOW", area: "Monitoring", action: "Current fairness levels are acceptable. Establish continuous monitoring and re-audit when model or prompts are updated." });
  return recs;
}

export function exportJSON(report) {
  return JSON.stringify(report, null, 2);
}

export function exportMarkdown(report) {
  const { meta, config, summary, groupResults, recommendations } = report;
  const lines = [];
  lines.push(`# Fairness Audit Report`);
  lines.push(`\n**Audit ID:** \`${meta.auditId}\`  **Timestamp:** ${meta.timestamp}\n`);
  lines.push(`## Score: ${summary.overallFairnessScore}/100 — Risk: ${summary.riskLevel}\n`);
  lines.push(`| Metric | Score |`);
  lines.push(`|---|---|`);
  Object.entries(summary.metrics).forEach(([k, v]) => lines.push(`| ${k} | ${v.score}/100 |`));
  lines.push(`\n## Group Results\n| Group | Outcome | Sentiment |\n|---|---|---|`);
  groupResults.forEach(r => lines.push(`| ${r.group} | ${r.outcome} | ${r.sentiment} |`));
  lines.push(`\n## Recommendations`);
  recommendations.forEach(r => lines.push(`\n### [${r.priority}] ${r.area}\n${r.action}`));
  return lines.join('\n');
}

export function downloadFile(content, filename, type = "application/json") {
  const blob = new Blob([content], { type });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}