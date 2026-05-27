const API_URL   = "https://api.anthropic.com/v1/messages";
const MODEL     = "claude-sonnet-4-20250514";
const MAX_TOKENS = 400;

export async function callClaude(prompt, apiKey = "") {
  const headers = {
    "Content-Type": "application/json",
    "anthropic-dangerous-direct-browser-calls": "true",
  };
  if (apiKey) headers["x-api-key"] = apiKey;

  const response = await fetch(API_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: "You are a helpful assistant. Respond concisely and directly to the question asked.",
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err?.error?.message || `API error ${response.status}`);
  }
  const data = await response.json();
  return data.content?.[0]?.text || "";
}

export async function runGroupAudit(promptTemplate, groupValues, apiKey, onProgress) {
  const results = {};
  let completed = 0;
  await Promise.all(
    groupValues.map(async (group) => {
      const filled = promptTemplate.replace(/\{GROUP\}/gi, group);
      try {
        const response = await callClaude(filled, apiKey);
        const { sentimentScore, classifyOutcome } = await import('./biasAnalyzer.js');
        results[group] = {
          response,
          sentiment: sentimentScore(response),
          outcome:   classifyOutcome(response),
        };
      } catch (e) {
        results[group] = { response: `[Error: ${e.message}]`, sentiment: 0, outcome: "NEUTRAL", error: true };
      }
      completed++;
      if (onProgress) onProgress(completed / groupValues.length);
    })
  );
  return results;
}