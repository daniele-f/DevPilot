function curves([right, left, height, approach]: number[], center: number): number[][][] {
  return [
    [[center,52], [center+right*.55,52], [center+right,52], [center+right,52+height/2]],
    [[center+right,52+height/2], [center+right,52+height], [center-left,52+height], [center-left,52+height/2]],
    [[center-left,52+height/2], [center-left,52+approach], [center-left*.55,52], [center,52]],
  ];
}

export function orbitPathData(route: number[], center = 86, yOffset = 0): string {
  const segments = curves(route, center).map(curve => curve.map(([x, y]) => [x, y + yOffset]));
  return `M ${center} ${52 + yOffset} ${segments.map(points => `C ${points.slice(1).map(point => point.join(' ')).join(' ')}`).join(' ')} Z`;
}
