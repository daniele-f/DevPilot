import { Component, input } from '@angular/core';

export type LoadingDotsVariant = 'fade' | 'reveal' | 'pulse' | 'wave';

@Component({
  selector: 'dp-loading-dots',
  host: {
    'aria-hidden': 'true',
    '[class.pulse]': "variant() === 'pulse'",
    '[class.wave]': "variant() === 'wave'",
    '[class.paused]': 'paused()',
  },
  template: `
    @if (variant() === 'reveal') {
      <span class="reveal">&hellip;</span>
    } @else {
      <span class="dot">.</span><span class="dot">.</span><span class="dot">.</span>
    }
  `,
  styles: `
    :host, span { display: inline-block; }
    :host { white-space: nowrap; }

    @media (prefers-reduced-motion: no-preference) {
      .dot { animation: loading-dot-fade 1.2s ease-in-out infinite; }
      .dot:nth-child(2) { animation-delay: 150ms; }
      .dot:nth-child(3) { animation-delay: 300ms; }
      .reveal { animation: loading-dots-reveal 1.2s steps(3, end) infinite; }
      :host(.pulse) .dot { animation-name: loading-dot-pulse; }
      :host(.wave) .dot { animation-name: loading-dot-wave; }
      :host(.paused) span { animation-play-state: paused; }

      @keyframes loading-dot-fade {
        0%, 60%, 100% { opacity: 0.35; }
        25% { opacity: 1; }
      }
      @keyframes loading-dots-reveal {
        from { clip-path: inset(0 100% 0 0); }
        75%, to { clip-path: inset(0); }
      }
      @keyframes loading-dot-pulse {
        0%, 60%, 100% { transform: scale(1); }
        25% { transform: scale(1.5); }
      }
      @keyframes loading-dot-wave {
        0%, 60%, 100% { transform: translateY(0); }
        25% { transform: translateY(-0.2em); }
      }
    }
  `,
})
export class LoadingDots {
  readonly variant = input<LoadingDotsVariant>('fade');
  readonly paused = input(false);
}
