# Account display-name sync

1. Cover account isolation, first-write-wins import, persistence, invalid names, and read-only previews with backend tests.
2. Store hosted names in a Supabase table protected by owner-only RLS. Store local names in SQLite, keyed by the signed-in user. Use conflict-ignore for browser imports and upsert for explicit saves.
3. Load the account name on sign-in or reload and import the old browser copy only when eligible. Keep the profile editor and account menu on the same name state. Show the live name read-only in local previews.
4. Run the database suite, local profile and auth regression tests, Angular build and static checks. Leave interaction and visual checks to the user.
