import { Component, output } from '@angular/core';
import { BrandLoader } from './brand-loader';

@Component({
  selector: 'dp-loading-gallery',
  imports: [BrandLoader],
  templateUrl: './loading-gallery.html',
  styleUrl: './loading-gallery.css',
})
export class LoadingGallery {
  readonly closed = output<void>();
}
