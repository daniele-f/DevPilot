import { InjectionToken, Signal } from '@angular/core';

export const MARKDOWN_RICH_MODE = new InjectionToken<Signal<boolean>>('Markdown rich editing mode');
