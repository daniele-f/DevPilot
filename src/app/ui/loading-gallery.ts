import { Component, output, signal } from '@angular/core';
import { BrandLoader } from './brand-loader';
import { BRAND_LOADER_PRESET, BrandLoaderSettings } from './brand-loader-preset';
type NumericKey = Exclude<keyof BrandLoaderSettings, 'shrinkArrow' | 'showPath'>;
interface Control { key: NumericKey; label: string; min: number; max: number; unit: string; end: string; }
const control = (key: NumericKey, label: string, min: number, max: number, unit: string, end: string): Control => ({ key, label, min, max, unit, end });
@Component({ selector: 'dp-loading-gallery', imports: [BrandLoader], templateUrl: './loading-gallery.html', styleUrl: './loading-gallery.css' })
export class LoadingGallery {
  readonly closed = output<void>();
  readonly settings = signal<BrandLoaderSettings>({ ...BRAND_LOADER_PRESET });
  readonly edits = signal<Partial<Record<NumericKey, string>>>({});
  readonly ending = control('endingMs', 'Total ending duration', 100, 20000, 'ms', 'Stopped after the selected duration');
  readonly groups = [
    { target: 'arrow', label: 'Arrow', sections: [
      { label: 'Animation', controls: [control('crossingMs', 'Crossing duration', 500, 20000, 'ms', 'Stopped (no orbit)'), control('outerEndMs', 'Outer-end duration', 500, 20000, 'ms', 'Stopped (no orbit)')] }
    ] },
    { target: 'box', label: 'Box', sections: [
      { label: 'Tilt', controls: [control('boxTiltMs', 'Tilt duration', 500, 20000, 'ms', 'Stopped'), control('boxTiltDegrees', 'Tilt angle \u00b1', 0, 180, 'degrees', 'Fixed 350\u00b0 (\u221210\u00b0), no rocking')] }
    ] }
  ];
  text(c: Control): string { return this.edits()[c.key] ?? String(this.settings()[c.key]); }
  error(c: Control): string {
    const text = this.text(c), value = Number(text);
    return text.trim() && Number.isSafeInteger(value) && value >= c.min && value <= c.max ? '' : 'Enter a whole number from ' + c.min + ' to ' + c.max + ' ' + c.unit + '.';
  }
  set(c: Control, text: string): void {
    this.edits.update(value => ({ ...value, [c.key]: text }));
    if (!this.error(c)) this.settings.update(value => ({ ...value, [c.key]: Number(text) }));
  }
  toggle(key: 'showPath' | 'shrinkArrow', enabled: boolean): void { this.settings.update(value => ({ ...value, [key]: enabled })); }
}
