import { Component, computed, DestroyRef, ElementRef, inject, output, signal } from '@angular/core';
import { orbitPath, centeredLevelOrbitPath } from './loading-orbit';

interface Variant { name: string; motion: string; detail: string; orbitPath?: string; pathData?: string; }

// Closed cubic paths have matching tangent directions at every join, including
// the loop seam. The initial and final tangents point directly right.
const orbitRoutes = [
  [48,48,-8,0], [62,62,-8,0], [43,43,-6,0], [48,48,-24,0],
  [48,48,20,0], [48,48,-12,0], [48,48,-3,0], [54,54,-20,0],
  [48,48,-5,0], [48,48,-8,0], [48,48,-8,0], [48,54,-8,16],
  [48,54,-24,-8], [64,44,-8,0], [44,64,-8,0], [58,58,-16,0],
  [44,44,-6,0], [48,48,-8,0], [52,52,-16,0], [56,52,-12,4],
];

@Component({
  selector: 'dp-loading-gallery',
  templateUrl: './loading-gallery.html',
  styleUrl: './loading-gallery.css',
})
export class LoadingGallery {
  readonly closed = output<void>();
  readonly activeTab = signal(0);
  private readonly collectionStates = [false, true].map(icon => ({
    paused: signal(false), showPath: signal(false), shrinkArrow: signal(true), finishing: signal(false), ended: signal(false),
    timing: {
      arrowTravel: { label: 'Crossing duration', value: signal(700), text: signal('700') },
      arrowEnds: { label: 'Outer-end duration', value: signal(500), text: signal('500') },
      endSettle: { label: 'End animation duration', value: signal(500), text: signal('500') },
    },
    tilt: {
      arrow: { angle: signal(icon ? 0 : 5), duration: signal(3000), text: signal('3000') },
      box: { angle: signal(icon ? 0 : 25), duration: signal(7000), text: signal('7000') },
    },
  }));
  get paused() { return this.collectionStates[this.activeTab()].paused; }
  get shrinkArrow() { return this.collectionStates[this.activeTab()].shrinkArrow; }
  get showPath() { return this.collectionStates[this.activeTab()].showPath; }
  get finishing() { return this.collectionStates[this.activeTab()].finishing; }
  get ended() { return this.collectionStates[this.activeTab()].ended; }
  get timing() { return this.collectionStates[this.activeTab()].timing; }
  get tilt() { return this.collectionStates[this.activeTab()].tilt; }
  changeTab(index: number): void {
    if (!this.finishing()) this.activeTab.set(index);
  }
  readonly direction = signal(0);
  readonly directionText = signal('0');
  readonly directionError = computed(() => {
    const text = this.directionText(), value = Number(text);
    return /^-?\d+$/.test(text) && Number.isInteger(value) && value >= -360 && value <= 360
      ? '' : 'Enter a whole number from -360 to 360 degrees.';
  });
  setDirection(text: string): void {
    this.directionText.set(text);
    if (!this.directionError()) this.direction.set(Number(text));
  }
  readonly boxAngle = signal(0);
  readonly boxAngleText = signal('0');
  readonly boxAngleError = computed(() => {
    const text = this.boxAngleText(), value = Number(text);
    return /^-?\d+$/.test(text) && Number.isInteger(value) && value >= -360 && value <= 360
      ? '' : 'Enter a whole number from -360 to 360 degrees.';
  });
  setBoxAngle(text: string): void {
    this.boxAngleText.set(text);
    if (!this.boxAngleError()) this.boxAngle.set(Number(text));
  }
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
        const animation = part.animate([
          { translate: (old.bounds.x + old.bounds.width / 2 - after.x - after.width / 2) + 'px ' + (old.bounds.y + old.bounds.height / 2 - after.y - after.height / 2) + 'px', rotate: old.rotate },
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

  readonly minEndDuration = 100;
  readonly minDuration = 500;
  readonly maxDuration = 20000;

  readonly arrowTimingKeys = ['arrowTravel', 'arrowEnds'] as const;
  timingError(key: keyof typeof this.timing): string {
    const text = this.timing[key].text(), value = Number(text);
    const minimum = key === 'endSettle' ? this.minEndDuration : this.minDuration;
    return /^\d+$/.test(text) && Number.isSafeInteger(value) && value >= minimum && value <= this.maxDuration
      ? '' : `Enter a whole number from ${minimum} to ${this.maxDuration} milliseconds.`;
  }
  setTiming(key: keyof typeof this.timing, text: string): void {
    this.timing[key].text.set(text);
    if (!this.timingError(key)) this.timing[key].value.set(Number(text));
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

  tiltDurationError(target: 'arrow' | 'box'): string {
    const text = this.tilt[target].text(), value = Number(text);
    return /^\d+$/.test(text) && Number.isSafeInteger(value) && value >= this.minDuration && value <= this.maxDuration
      ? '' : 'Enter a whole number from 500 to 20000 milliseconds.';
  }
  setTiltDuration(target: 'arrow' | 'box', text: string): void {
    this.tilt[target].text.set(text);
    if (!this.tiltDurationError(target)) this.tilt[target].duration.set(Number(text));
  }
  setAngle(target: 'arrow' | 'box', text: string): void {
    const value = Number(text);
    if (text.trim() && Number.isInteger(value) && value >= 0 && value <= 180) this.tilt[target].angle.set(value);
  }
  readonly positionGroups = [
    { target: 'arrow', label: 'Arrow', controls: [{ key: 'arrowX', label: 'X position' }, { key: 'arrowY', label: 'Y position' }] },
    { target: 'box', label: 'Box', controls: [{ key: 'boxX', label: 'X position' }, { key: 'boxY', label: 'Y position' }] },
  ] as const;
  readonly positions = signal({ boxX: 0, boxY: 0, arrowX: 0, arrowY: 0 });
  setPosition(key: 'boxX' | 'boxY' | 'arrowX' | 'arrowY', text: string): void {
    const value = Number(text);
    if (text.trim() && Number.isInteger(value) && value >= -60 && value <= 60) {
      this.positions.update(current => ({ ...current, [key]: value }));
    }
  }
  resetPositions(target: 'arrow' | 'box'): void {
    this.positions.update(current => target === 'arrow'
      ? { ...current, arrowX: 0, arrowY: 0 }
      : { ...current, boxX: 0, boxY: 0 });
  }
  readonly selected = signal<number | null>(null);
  readonly tabs = ['Orbit', 'Icon start'];
  readonly variants: Variant[] = [
    { name: 'Original orbit', motion: 'orbit-standard', detail: 'An outlined arrow flies point-first behind the box and back.' },
    { name: 'Wide orbit', motion: 'orbit-wide', detail: 'A wider sweep around the box.' },
    { name: 'Close orbit', motion: 'orbit-close', detail: 'A tighter circuit near the box edges.' },
    { name: 'High arc', motion: 'orbit-high', detail: 'Climb on the way behind the box.' },
    { name: 'Low arc', motion: 'orbit-low', detail: 'Dip below before passing behind.' },
    { name: 'Deep perspective', motion: 'orbit-deep', detail: 'Shrink farther into the distance behind the box.' },
    { name: 'Flat circuit', motion: 'orbit-flat', detail: 'Keep a nearly constant size through the orbit.' },
    { name: 'Sweeping turn', motion: 'orbit-banked', detail: 'Follow a wider, deeper curve around the box.' },
    { name: 'Shallow circuit', motion: 'orbit-level', detail: 'A shallow arc with the point following the flight path.' },
    { name: 'Steep box', motion: 'orbit-steep', detail: 'Launch from a more steeply tilted box.' },
    { name: 'Gentle box', motion: 'orbit-gentle', detail: 'A shallow box tilt and a gentle return.' },
    { name: 'Rising return', motion: 'orbit-rising', detail: 'Approach from the lower left before docking.' },
    { name: 'Descending return', motion: 'orbit-descending', detail: 'Approach from the upper left before docking.' },
    { name: 'Long departure', motion: 'orbit-long', detail: 'Fly farther right before turning behind.' },
    { name: 'Long approach', motion: 'orbit-approach', detail: 'Reappear farther left for a longer approach.' },
    { name: 'Leisurely loop', motion: 'orbit-leisurely', detail: 'A slow, broad orbit with a pronounced depth change.' },
    { name: 'Swift loop', motion: 'orbit-swift', detail: 'A quicker compact orbit with a shallow bank.' },
    { name: 'Dashed outline', motion: 'orbit-dashed', detail: 'A permanent dashed green outline follows the circuit.' },
    { name: 'Bold outline', motion: 'orbit-bold', detail: 'A heavier outline and a stronger turning bank.' },
    { name: 'Gliding loop', motion: 'orbit-gliding', detail: 'A continuous, even-paced orbit around the box.' },
  ].map((variant, index) => ({ ...variant,
    orbitPath: centeredLevelOrbitPath(orbitRoutes[index], ({ 'orbit-deep': .35, 'orbit-flat': .95, 'orbit-leisurely': .45, 'orbit-bold': .55 } as Record<string, number>)[variant.motion] ?? .65),
    detail: 'A level box with a perspective arrow orbit and tip-pivot turns.',
  })).map(variant => ({ ...variant, pathData: variant.orbitPath.slice(6, -2) }));
  readonly iconVariants: Variant[] = this.variants.map((variant, index) => {
    // Branding carrier center is 1.55px above the stage center.
    const path = orbitPath(orbitRoutes[index], 86, -1.55);
    return { ...variant, orbitPath: path, pathData: path.slice(6, -2),
      detail: 'Icon-angle departure with perspective and tip-pivot flips.' };
  });
  readonly groups = [this.variants, this.iconVariants];
  readonly visibleVariants = computed<Variant[]>(() => this.groups[this.activeTab()]);
  readonly favorite = computed(() => {
    const id = this.selected();
    return id === null ? 'No favorite selected.' : `Favorite: ${id + 1} — ${this.groups.flat()[id].name}`;
  });
  tabKeydown(event: KeyboardEvent): void {
    if (this.finishing()) return;
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!delta && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const index = delta ? (this.activeTab() + delta + this.tabs.length) % this.tabs.length : event.key === 'Home' ? 0 : this.tabs.length - 1;
    this.changeTab(index);
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
  }
}
