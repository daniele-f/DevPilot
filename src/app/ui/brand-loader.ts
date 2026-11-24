import { Component, computed, DestroyRef, ElementRef, inject, input, output, signal } from '@angular/core';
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
  readonly settled = output<void>();
  readonly paused = signal(false);
  readonly finishing = signal(false);
  readonly ended = signal(false);
  readonly preset = input<BrandLoaderSettings>(BRAND_LOADER_PRESET, { alias: 'settings' });
  protected readonly pathData = orbitPathData([48, 48, -8, 0], 86, -1.55);
  protected readonly path = `path("${this.pathData}")`;
  private readonly timing = {
    arrowTravel: { value: () => this.preset().crossingMs },
    arrowEnds: { value: () => this.preset().outerEndMs },
    endSettle: { value: () => this.preset().endingMs },
  };
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private generation = 0;
  private settling: Animation[] = [];

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.generation++;
      this.settling.forEach(animation => animation.cancel());
    });
  }

  togglePlayback(): void {
    if (this.finishing()) return;
    if (this.ended()) {
      this.host.nativeElement.querySelectorAll('.orbit-scene').forEach(scene => {
        scene.classList.remove('docked', 'box-docked', 'arrow-docked');
        scene.getAnimations({ subtree: true }).forEach(animation => {
          animation.effect?.updateTiming({ iterations: Infinity });
          animation.playbackRate = 1;
          animation.currentTime = 0;
          animation.play();
        });
      });
      this.ended.set(false);
      this.paused.set(false);
      return;
    }
    this.paused.update(value => !value);
    this.host.nativeElement.querySelectorAll('.orbit-scene').forEach(scene => {
      scene.getAnimations({ subtree: true }).forEach(animation => {
        if (this.paused()) animation.pause(); else animation.play();
      });
    });
  }

  async endAnimation(): Promise<void> {
    if (this.finishing() || this.ended()) return;
    const generation = ++this.generation;
    this.finishing.set(true);
    this.paused.set(false);
    const scenes = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.orbit-scene'));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const total = this.timing.endSettle.value();
    const started = Number(document.timeline.currentTime ?? 0);
    // Capture the visible pose before disabling tilt and position offsets.
    const settle = (scene: HTMLElement, selector: string, dockClass: string, start: number, duration: number): void => {
      const parts = Array.from(scene.querySelectorAll<HTMLElement>(selector));
      const before = parts.map(part => ({
        rotate: getComputedStyle(part).rotate,
        bounds: part.firstElementChild!.getBoundingClientRect(),
      }));
      const headings = parts.flatMap(part => Array.from(part.querySelectorAll<HTMLElement | SVGElement>('.tip-spin, .orbit-box')))
        .map(element => ({ element, rotate: getComputedStyle(element).rotate }));
      scene.classList.add(dockClass);
      if (reduced) return;
      parts.forEach((part, index) => {
        const after = part.firstElementChild!.getBoundingClientRect();
        const old = before[index];
        // DOM bounds use viewport pixels. Convert back to the scene's units.
        const x = (old.bounds.left + old.bounds.width / 2 - after.left - after.width / 2) / this.scale();
        const y = (old.bounds.top + old.bounds.height / 2 - after.top - after.height / 2) / this.scale();
        const animation = part.animate([
          { translate: `${x}px ${y}px`, rotate: old.rotate },
          { translate: '0px 0px', rotate: '-10deg' },
        ], { duration, easing: 'ease-out' });
        animation.startTime = start;
        this.settling.push(animation);
      });
      headings.forEach(({ element, rotate }) => {
        const animation = element.animate([{ rotate }, { rotate: '0deg' }], { duration, easing: 'ease-out' });
        animation.startTime = start;
        this.settling.push(animation);
      });
    };
    try {
      // Both settles share the same deadline: box uses the full duration,
      // arrow uses the final quarter after completing its current orbit.
      scenes.forEach(scene => settle(scene, '.box-layer', 'box-docked', started, total));
      if (!reduced) {
        await Promise.all(scenes.flatMap(scene => scene.getAnimations().map(animation => {
          const duration = Number(animation.effect?.getComputedTiming().duration);
          if (!Number.isFinite(duration) || duration <= 0) return Promise.resolve();
          const current = Number(animation.currentTime ?? 0);
          const end = (Math.floor(current / duration) + 1) * duration;
          // Finish only the current iteration, in the first 75% of total time.
          const rate = (end - current) / (total * .75);
          animation.effect?.updateTiming({ iterations: end / duration, fill: 'forwards' });
          animation.playbackRate = rate;
          animation.play();
          animation.startTime = started - current / rate;
          scene.querySelectorAll('.arrow-tilt').forEach(part => part.getAnimations().forEach(tilt => {
            tilt.playbackRate = rate;
            tilt.play();
          }));
          return animation.finished;
        })));
      }
      if (generation !== this.generation) return;
      scenes.forEach(scene => {
        settle(scene, '.front-tilt', 'arrow-docked', started + total * .75, total / 4);
        scene.classList.add('docked');
      });
      await Promise.all(this.settling.map(animation => animation.finished));
      if (generation !== this.generation) return;
      this.settling = [];
      this.ended.set(true);
      this.settled.emit();
      this.finishing.set(false);
    } catch {
      // Canceled animations (for example on component destruction) must not leave pending work.
      if (generation === this.generation) {
        this.settling.forEach(animation => animation.cancel());
        this.settling = [];
        scenes.forEach(scene => scene.classList.remove('docked', 'box-docked', 'arrow-docked'));
        scenes.forEach(scene => scene.getAnimations({ subtree: true }).forEach(animation => {
          animation.updatePlaybackRate(1);
          animation.effect?.updateTiming({ iterations: Infinity });
          animation.play();
        }));
        this.finishing.set(false);
      }
    }
  }

  readonly orbitDuration = computed(() => 2 * (this.timing.arrowTravel.value() + this.timing.arrowEnds.value()));
  readonly orbitEasing = computed(() => {
    const crossing = this.timing.arrowTravel.value(), ends = this.timing.arrowEnds.value();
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
