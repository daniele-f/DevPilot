# Actionable errors

Card #10000081. Approved direction: errors explain the failed action, known cause and recovery steps, with technical details collapsed by default and copyable. Preserve existing user input and error placement. Use one shared presenter across workspace, stories, authentication, connections, settings and Codex run/preview errors.

## Approaches

Use a shared presenter and enrich API errors with safe request context. This keeps the existing string signals and backend compatibility while improving every error surface consistently. Per-screen rewrites would drift; backend-only changes would miss connection failures and older running servers. The user selected expandable technical details.

Never invent a cause or blame the user for a server failure. Distinguish missing routes from missing records. Do not include request bodies, cookies, credentials or raw server responses in diagnostics. Unknown failures explain that the cause is unknown and offer a useful reporting step.

Frontend interaction, visual acceptance and frontend test suites belong to the user. Compilation and static checks are permitted.
