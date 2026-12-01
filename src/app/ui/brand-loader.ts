import { Component, computed, input, signal } from '@angular/core';
import { orbitPathData } from './loading-orbit';
import { BRAND_LOADER_PRESET, BrandLoaderSettings } from './brand-loader-preset';

export type BrandLoaderSize = 'standard' | 'compact';

@Component({
  selector: 'dp-brand-loader',
  templateUrl: './brand-loader.html',
  styleUrl: './brand-loader.css',
  host: { '[style.--loader-scale]': 'scale()' },
})
export class BrandLoader {
  readonly label = input('Loading');
  readonly showPath = input(false);
  readonly size = input<BrandLoaderSize>('standard');
  protected readonly scale = computed(() => this.size() === 'compact' ? 0.5 : 1);
  readonly paused = signal(false);
  readonly preset = input<BrandLoaderSettings>(BRAND_LOADER_PRESET, { alias: 'settings' });
  protected readonly pathData = orbitPathData([48, 48, -8, 0], 86, -1.55);
  protected readonly path = `path("${this.pathData}")`;

  togglePlayback(): void {
    this.paused.update(value => !value);
  }

  readonly orbitDuration = computed(() => 2 * (this.preset().crossingMs + this.preset().outerEndMs));
  readonly orbitEasing = computed(() => {
    const { crossingMs: crossing, outerEndMs: ends } = this.preset();
    const common = Math.min(crossing, ends);
    const integral = (phase: number): number => {
      const region = Math.floor(phase), u = phase - region;
      const target = region % 2 === 0 ? crossing : ends;
      let elapsed = Math.floor(region / 2) * (crossing + ends);
      if (region % 2) elapsed += crossing;
      return elapsed + common*u + (target-common)*(u-Math.sin(2*Math.PI*u)/(2*Math.PI));
    };
    const start = integral(.5), duration = this.orbitDuration();
    return 'linear(' + Array.from({ length: 513 }, (_, i) => {
      const progress = i / 512;
      return progress.toFixed(7) + ' ' + (100*(integral(progress*4+.5)-start)/duration).toFixed(7) + '%';
    }).join(',') + ')';
  });

}
