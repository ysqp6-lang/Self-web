// Width of a recovered sheet at successive heights (y, left edge, right edge).
// A surviving straight factory edge next to a long shear or a missing corner
// makes the break legible even when a pane is small on screen.
export const paneProfiles = {
  lance: {
    slices:[[0,-.44,-.29],[.18,-.42,.03],[.43,-.43,.17],[.50,-.39,.13],[.77,-.46,.46],[1,-.43,.30]],
    tilt:.22, ridge:.82
  },
  cleft: {
    slices:[[0,-.06,.46],[.18,-.31,.45],[.34,-.25,.43],[.41,-.43,.42],[.69,-.48,.30],[.77,-.25,.33],[.86,-.31,.10],[1,-.23,-.13]],
    tilt:-.16, ridge:1.3
  },
  fan: {
    slices:[[0,-.37,-.19],[.24,-.41,.03],[.41,-.39,.25],[.48,-.41,.18],[.73,-.46,.49],[1,-.20,.32]],
    tilt:-.28, ridge:.65
  },
  splinter: {
    slices:[[0,.21,.32],[.25,-.09,.30],[.36,-.05,.37],[.66,-.41,.41],[1,-.34,-.23]],
    tilt:.20, ridge:1.1
  },
  shoulder: {
    slices:[[0,-.36,.22],[.24,-.44,.45],[.52,-.39,.46],[.63,-.46,.21],[.73,-.42,.24],[1,-.26,-.10]],
    tilt:.28, ridge:.75
  },
  flake: {
    slices:[[0,-.38,.02],[.24,-.44,.28],[.50,-.35,.47],[.64,-.16,.41],[.72,-.20,.26],[1,.07,.16]],
    tilt:-.24, ridge:.94
  },
  spur: {
    slices:[[0,-.11,.38],[.29,-.43,.43],[.48,-.38,.37],[.56,-.25,.40],[.79,-.33,.12],[1,-.30,-.21]],
    tilt:-.18, ridge:1.18
  }
};

// Map the closed subdivided blank before bending it. The through-thickness
// ledge and the receding back lip give the exposed walls their own normals.
export function fracturePoint(point, profile, width, height, thickness) {
  const u=point.x/width+.5, v=point.y/height+.5, z=point.z/thickness+.5;
  const rows=profile.slices;
  let i=1;
  while(i<rows.length-1 && v>rows[i][0]) i++;
  const a=rows[i-1], b=rows[i], t=(v-a[0])/(b[0]-a[0]);
  const left=a[1]+(b[1]-a[1])*t, right=a[2]+(b[2]-a[2])*t;
  const x=left+(right-left)*u;
  const y=(v-.5)*.79+profile.tilt*x;
  const crest=.48+.12*Math.sin(5*x+7*y);
  const ridge=Math.min(z/crest,(1-z)/(1-crest));
  const inset=.12*(1-z)-.048*ridge*profile.ridge;
  point.x=width*x*(1-inset)+.14*thickness*(1-z);
  point.y=height*y*(1-inset*.65);
}
