const cross = (a,b,c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const byXY = (a,b) => a.x-b.x || a.y-b.y;

// Order the vertices of a card rim for its convex collision prism.
export function convexOutline(points,hull) {
  points.sort(byXY);
  hull.length=0;
  for(const p of points) {
    while(hull.length>=2 && cross(hull[hull.length-2],hull[hull.length-1],p)<=0) hull.pop();
    hull.push(p);
  }
  const lower=hull.length;
  for(let i=points.length-2;i>=0;i--) {
    const p=points[i];
    while(hull.length>lower && cross(hull[hull.length-2],hull[hull.length-1],p)<=0) hull.pop();
    hull.push(p);
  }
  hull.pop();
}
