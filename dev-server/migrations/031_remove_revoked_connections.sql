-- Foreign-key cascades also remove the revoked connections' OAuth tokens.
DELETE FROM ai_connections WHERE revoked_at IS NOT NULL;
