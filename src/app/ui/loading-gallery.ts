import { Component, output, signal } from '@angular/core';

@Component({
  selector: 'dp-loading-gallery',
  templateUrl: './loading-gallery.html',
  styleUrl: './loading-gallery.css',
})
export class LoadingGallery {
  readonly closed = output<void>();
  readonly paused = signal(false);
  readonly selected = signal<number | null>(null);
  readonly variants = [
    { name: 'Hover', motion: 'hover', detail: 'A gentle vertical float.' },
    { name: 'Cruise', motion: 'cruise', detail: 'A steady side-to-side flight.' },
    { name: 'Takeoff', motion: 'takeoff', detail: 'Climb, fade and return.' },
    { name: 'Orbit', motion: 'orbit', detail: 'A circular flight path.' },
    { name: 'Bank', motion: 'bank', detail: 'Rock from wing to wing.' },
    { name: 'Breathe', motion: 'breathe', detail: 'A slow expansion and release.' },
    { name: 'Heartbeat', motion: 'heartbeat', detail: 'Two pulses, then a rest.' },
    { name: 'Barrel roll', motion: 'roll', detail: 'One full rotation in place.' },
    { name: 'Flip', motion: 'flip', detail: 'Turn around the vertical axis.' },
    { name: 'Somersault', motion: 'somersault', detail: 'Turn around the horizontal axis.' },
    { name: 'Figure eight', motion: 'eight', detail: 'Two crossing loops.' },
    { name: 'Wave', motion: 'wave', detail: 'Sweep through a rising wave.' },
    { name: 'Launch', motion: 'launch', detail: 'Accelerate forward, then reset.' },
    { name: 'Landing', motion: 'landing', detail: 'Descend and settle softly.' },
    { name: 'Pendulum', motion: 'pendulum', detail: 'Swing from an overhead pivot.' },
    { name: 'Drift', motion: 'drift', detail: 'Trace a diagonal diamond.' },
    { name: 'Beacon', motion: 'beacon', detail: 'Fade softly without moving.' },
    { name: 'Spring', motion: 'spring', detail: 'Squash, stretch and bounce.' },
    { name: 'Turbulence', motion: 'turbulence', detail: 'A short flutter followed by calm.' },
    { name: 'Spiral', motion: 'spiral', detail: 'Circle inward and unwind.' },
  ];
}
