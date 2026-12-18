import { Component, input } from "@angular/core";
const paths: Record<string, string> = {
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 7.5h.01M11 11h1v5h1",
  warning: "M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v4.5M12 17h.01",
  error: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9l6 6M15 9l-6 6",
  sparkles: "m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3M20 2v4m-2-2h4M4 18v4m-2-2h4",
  filter: "M3 4h18l-7 8v7l-4 2v-9z",
  user: "M20 21v-2a7 7 0 0 0-14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  keyboard: "M2 5h20v14H2zM6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M7 16h10",
  'chevron-up': "m6 15 6-6 6 6",
  'chevron-down': "m6 9 6 6 6-6",
  'collapse-all': "m6 4 6 6 6-6M6 20l6-6 6 6",
  'expand-all': "m6 9 6-6 6 6M6 15l6 6 6-6",
  activity: "M12 8v4l3 2M4 7V3m0 4h4M4 7a9 9 0 1 1-1 8",
  history: "M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM20 8a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM6 9v12m0-5h7a4 4 0 0 0 4-4v-1",
  plus: "M12 5v14M5 12h14",
  paperclip: "m21 11-8.5 8.5a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.5-8.5",
  'lane-collapse': "m14 6-6 6 6 6",
  'lane-expand': "m10 6 6 6-6 6",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  pencil: "m16 3 5 5M4 15 16 3a2.1 2.1 0 0 1 5 5L9 20l-6 1z",
  link: "m10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 1 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0",
  refresh:
    "M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-2l2 3M4 16l2 3a7 7 0 0 0 12-2",
  close: "m6 6 12 12M6 18 18 6",
  expand: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5",
  minimise: "M5 12h14",
  'panel-right': "M3 4h18v16H3zM15 4v16",
  'diff-unified': "M5 4h14q1 0 1 1v14q0 1-1 1H5q-1 0-1-1V5q0-1 1-1z",
  'diff-split': "M5 4h14q1 0 1 1v14q0 1-1 1H5q-1 0-1-1V5q0-1 1-1zM12 4v16",
  'dock-left': "M3 4h18v16H3zM9 4v16M6 8v8",
  'dock-right': "M3 4h18v16H3zM15 4v16M18 8v8",
  board: "M3 4h18v16H3zM9 4v16m6-16v16",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  search: "m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  archive: "M3 3h18v5H3zM5 8v13h14V8M10 12h4",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  moon: "M20.8 13A9 9 0 0 1 11 3.2 9 9 0 1 0 20.8 13z",
  menu: "M4 6h16M4 12h16M4 18h16",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  "sidebar-collapse": "M3 4h18v16H3zM9 4v16m7-11-3 3 3 3",
  "sidebar-expand": "M3 4h18v16H3zM9 4v16m4-11 3 3-3 3",
  folder: "M3 5h6l2 2h10v13H3z",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  'arrow-up': "M12 19V5m-6 6 6-6 6 6",
  'arrow-down': "M12 5v14m-6-6 6 6 6-6",
  'arrow-left': "M19 12H5m6-6-6 6 6 6",
  'sort-ascending': "M4 6h4M4 12h7M4 18h10M18 18V6m-3 3 3-3 3 3",
  'sort-descending': "M4 6h10M4 12h7M4 18h4M18 6v12m-3-3 3 3 3-3",
  logout: "M9 4H4v16h5m5-13 5 5-5 5M8 12h12",
  settings: "M4 7h16M4 17h16M8 4v6m8 4v6",
  gear: "M10 2.5h4l.6 2.8 1.6.9 2.7-.9 2 3.5-2.1 1.9v2.6l2.1 1.9-2 3.5-2.7-.9-1.6.9-.6 2.8h-4l-.6-2.8-1.6-.9-2.7.9-2-3.5 2.1-1.9v-2.6L3.1 8.8l2-3.5 2.7.9 1.6-.9z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0z",
  check: "m5 12 4 4L19 6",
  note: "M6 3h9l4 4v14H6zM14 3v5h5M9 12h7m-7 4h5",
  grip: "M8 6h.01M16 6h.01M8 12h.01M16 12h.01M8 18h.01M16 18h.01",
};
@Component({
  selector: "dp-icon",
  host: { "aria-hidden": "true" },
  template:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path [attr.d]="path()" /></svg>',
  styles: [
    ":host{display:inline-flex;width:18px;height:18px;flex-shrink:0}svg{width:100%;height:100%}",
  ],
})
export class Icon {
  readonly name = input.required<string>();
  path(): string {
    return paths[this.name()] ?? paths["folder"];
  }
}
