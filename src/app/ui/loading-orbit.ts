// The same geometry drives the CSS path and its visible horizontal bounds.
function curves([right, left, height, approach]: number[], center: number): number[][][] {
  return [
    [[center,52], [center+right*.55,52], [center+right,52], [center+right,52+height/2]],
    [[center+right,52+height/2], [center+right,52+height], [center-left,52+height], [center-left,52+height/2]],
    [[center-left,52+height/2], [center-left,52+approach], [center-left*.55,52], [center,52]],
  ];
}

export function orbitPath(route: number[], center = 86, yOffset = 0): string {
  const segments = curves(route, center).map(curve => curve.map(([x, y]) => [x, y + yOffset]));
  return `path("M ${center} ${52 + yOffset} ${segments.map(points => `C ${points.slice(1).map(point => point.join(' ')).join(' ')}`).join(' ')} Z")`;
}

export function orbitHorizontalBounds(route: number[], depth: number, samples = 192): { min: number; max: number } {
  const points: { x: number; y: number; distance: number }[] = [];
  let distance = 0;
  for (const curve of curves(route, 0)) {
    for (let step = 0; step <= samples; step++) {
      const t = step / samples, u = 1-t;
      const coordinate = (axis: number) => u*u*u*curve[0][axis] + 3*u*u*t*curve[1][axis] + 3*u*t*t*curve[2][axis] + t*t*t*curve[3][axis];
      const x = coordinate(0), y = coordinate(1), previous = points.at(-1);
      if (previous) distance += Math.hypot(x-previous.x, y-previous.y);
      points.push({ x, y, distance });
    }
  }
  let min = Infinity, max = -Infinity;
  const size = 34, viewBox = 22, tip = 20.389*size/viewBox;
  for (const point of points) {
    const progress = point.distance / distance;
    const phase = Math.max(0, Math.min(1, (progress-.125)*4)) - Math.max(0, Math.min(1, (progress-.625)*4));
    const angle = Math.PI*phase, scale = 1+(depth-1)*Math.min(progress*2, (1-progress)*2);
    // Include the round 1.1-unit outline and the parent's 180px perspective.
    for (const edge of [1.611-.55, 20.389+.55]) {
      const relative = edge*size/viewBox-tip;
      const z = -relative*Math.sin(angle);
      const projected = (tip-size/2+relative*Math.cos(angle))/(1-z/180);
      const x = point.x+scale*projected;
      min = Math.min(min, x); max = Math.max(max, x);
    }
  }
  return { min, max };
}

export function centeredLevelOrbitPath(route: number[], depth: number): string {
  const bounds = orbitHorizontalBounds(route, depth);
  return orbitPath(route, 86-(bounds.min+bounds.max)/2);
}
