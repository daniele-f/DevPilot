# Running preview attention fix

The activity drawer already receives running previews, but the attention count omits that group.

1. Add regression cases in `src/app/app.spec.ts` for simultaneous previews, overlapping review/input attention, and stopped previews. Frontend execution belongs to the user.
2. Update `App.attentionCount` in `src/app/app.ts` to include the preview group, retaining unique story counting and excluding working-only agents.
3. Run application and spec TypeScript static checks, an Angular build, and the backend overview test. Hand off badge and drawer interaction checks to the user.
