# Explicit answer types

User requested replacing guessed question detection with explicit yes_no, multiple_choice and free_text labels from Codex. Add answer_type to structured attention output and persist it in existing JSON. Yes/no uses fixed Yes/No editable replies and no options; multiple_choice supplies 2–4 options; free_text supplies none. Non-question attention uses null. Legacy questions without a type fall back to free text; never infer from wording or option labels. Keep existing proposal, retry and permission flows.
