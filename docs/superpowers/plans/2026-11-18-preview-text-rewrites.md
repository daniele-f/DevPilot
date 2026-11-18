# Preview text rewrite support

Approved scope: allow AI text rewriting in previews through trusted host code,
while keeping coding-agent, workspace and integration actions blocked.

1. Add a trusted rewrite handler using read-only live authentication and project
   configuration. Reuse the tool-disabled TextRewrites service without constructing
   CodexRuns or writing to the live workspace.
2. Route only exact POST rewrite and cancellation endpoints to that handler from
   the host preview gateway; keep other requests behind existing guards.
3. Wire the handler into the preview launcher and allow the rewrite UI to request
   suggestions in previews. Retain explicit acceptance before changing drafts.
4. Verify real HTTP/stdio rewrite generation, session and ownership checks,
   origin checks, cancellation, unchanged live data, and blocked agent routes.
   Run focused backend tests, build, and diff checks. Frontend testing stays with
   the user. Existing host processes need the updated launcher to use this code.
