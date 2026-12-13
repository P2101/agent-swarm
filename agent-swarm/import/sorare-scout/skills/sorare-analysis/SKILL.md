---
name: sorare-analysis
description: Calculate transparent Sorare score averages and evidence-based player or match likelihoods.
---

# Sorare metric analysis

If the user requests data, ask Sorare Data for the relevant player/fixture observations through the read-only Sorare MCP. Do not treat demo dashboard data as live data.

## Average score

- Use only observed scores returned by Sorare Data.
- State the window and count (`last 5`, `last 15`, or season to date).
- Calculate the arithmetic mean from the valid observations and state how missing games are handled.
- Do not equate an average score with a future score prediction.

## Likelihood to play

- Prefer a non-null official availability/starting probability and label it as Sorare's field with its retrieval time.
- If unavailable, offer a clearly separate estimate only when enough recent lineup, start, and minutes evidence exists. Show the factors, sample size, and a range/confidence label.
- If evidence is insufficient, return “no estimate” rather than a made-up percentage.

## Match win probability

- Require a named odds provider or a specified, validated model with its inputs and update time.
- Do not treat standings, form, or Sorare card scores alone as an official win probability.
- If there is no odds/model source, explain the gap and do not return a fabricated percentage.

Keep output concise: metric, value/range, method/source, timestamp, and uncertainty. These figures are informational estimates, not guarantees.
