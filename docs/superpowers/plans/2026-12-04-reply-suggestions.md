# Tab-to-insert reply suggestions

1. Add a backend regression for question attention carrying an explicit suggested reply. Verify valid text survives run reload and invalid or non-question suggestions are omitted without affecting the reply controls.
2. Extend the Codex response schema with nullable `suggested_answer`. Prompt for an optional complete, plain-text answer in the same response and normalize it only for valid questions.
3. Use the shared Codex message field for both the workspace and showcase. Display the suggestion only for an empty draft, handle unmodified Tab and Enter in both editor modes, and retain the standard Send reply button and existing answer choices.
4. Run the local backend suite, production build and diff checks. Leave browser, keyboard and visual acceptance to the user.
