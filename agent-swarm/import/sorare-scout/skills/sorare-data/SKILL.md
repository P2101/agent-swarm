---
name: sorare-data
description: Fetch and normalize read-only Sorare account, player, score, and fixture data for Sorare Scout.
---

# Sorare data retrieval

1. Check the Sorare connection status before querying private account data.
2. Use only the approved Sorare read-only MCP tools: `sorare_connection_status`, `sorare_profile`, and `sorare_graphql_read`.
3. Keep queries narrow and paginate where needed. Respect Sorare's rate limits; do not rapidly retry a 429 response.
4. Include the query time, source, requested window, observation count, and null/missing fields in the result.
5. Return raw score observations and fixture facts without converting them into unsupported probabilities.
6. Never request or echo a password, OAuth access/refresh token, API key, wallet key, or recovery phrase. Never call mutations.

The GraphQL schema can change. If a query fails or a field is missing, inspect the current Sorare schema or report the unavailable data; never pretend that live Sorare data was fetched.
