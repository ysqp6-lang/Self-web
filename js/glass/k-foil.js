import * as THREE from './vendor/three.module.min.js';
import { createKGeometry, createKInk } from './orbit-letters.js?study=front';

const vertexShader = `
  varying vec3 local, surface, viewRay;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.);
    vec3 eye = isOrthographic ? vec3(0., 0., 1.) : -mv.xyz;
    viewRay = vec3(dot(eye, normalize(modelViewMatrix[0].xyz)),
                   dot(eye, normalize(modelViewMatrix[1].xyz)),
                   dot(eye, normalize(modelViewMatrix[2].xyz)));
    local = position;
    surface = normal;
    gl_Position = projectionMatrix * mv;
  }`;

const fragmentShader = `
  varying vec3 local, surface, viewRay;
  uniform float reveal;
  const float TAU = 6.2831853;

  // Follow the original letter cutter: a straight stem and two quarter-round
  // shoulders. The foot of the lower shoulder continues as a vertical stroke.
  void main() {
    vec2 p = local.xy;
    vec3 eye = normalize(viewRay);
    bool upper = p.y > .20;
    vec2 radial = vec2(p.x + .27, upper ? p.y - .946 : max(p.y + .528, 0.));
    vec2 acrossArm = normalize(radial + vec2(.00001, 0.));
    float junction = 1. - smoothstep(.16, .42, abs(p.y - .20));
    float arm = smoothstep(mix(-.252, -.336, junction), mix(-.19, -.238, junction), p.x);
    float lateral = mix(p.x + .401, length(radial) - .668, arm);
    vec2 across = normalize(mix(vec2(1., 0.), acrossArm, arm));
    float turn = atan(abs(radial.y), max(radial.x, .001));
    float travel = mix(p.y, upper ? 1.16 - turn : -.78 + turn, arm);
    float fold = lateral * 4.7 + .76 * sin(2.3 * travel + .64) + .17 * travel;
    vec3 relief = vec3(across * sin(fold), cos(fold) * sign(surface.z + .00001));
    vec3 ray = reflect(-eye, relief);

    // A curved dark flag and two softboxes give the broad half-twist its
    // silver crest and the dark fold underneath. Only the crest splits colour.
    float studio = dot(ray, normalize(vec3(.74, -.52, .33)));
    float key = exp(-pow((studio - .25) * 2.20, 2.));
    float flag = exp(-pow((studio + .39) * 6., 2.));
    float fill = .5 + .5 * dot(ray, normalize(vec3(-.52, .82, .20)));
    float light = clamp(.12 + .63 * key + .23 * fill - .21 * flag, .055, .98);
    float phase = .28 + .12 * travel + .14 * lateral + .23 * studio
                + dot(eye.xy, vec2(.45, -.43));
    vec3 spectrum = .57 + .40 * cos(TAU * (phase + vec3(.03, .35, .64)));
    vec3 nacre = mix(vec3(.86, .89, .86), spectrum, .25 + .42 * key);
    float silver = exp(-pow((studio - .33) * 5.9, 2.));
    vec3 cap = vec3(.052, .066, .084) + light * nacre + .24 * silver * vec3(.98, .95, .90);

    // The grooves are ruled along the actual stroke. Let them average into
    // the foil below pixel resolution instead of producing a moving moiré.
    float grating = 48. * lateral + .36 * sin(2.8 * travel);
    float resolved = 1. - smoothstep(.22, .66, fwidth(grating));
    float groove = cos(TAU * grating);
    cap *= 1. + resolved * ((.041 + .086 * key) * groove - .049 * pow(max(0., -groove), 5.));

    // The extruded cut is a shadowed silver edge. A long strip reflected
    // on a changing wall normal defines the depth around each curve.
    vec3 wallRay = reflect(-eye, normalize(surface));
    float band = dot(wallRay, normalize(vec3(-.48, .79, .38))) - .09 * local.z;
    float rim = exp(-pow((band - .17) * 3.9, 2.));
    float satin = .5 + .5 * wallRay.y;
    vec3 wall = mix(vec3(.12, .13, .17), vec3(.32, .35, .36), satin)
              + rim * mix(vec3(.34, .33, .31), spectrum, .19);
    vec3 color = mix(wall, cap, smoothstep(.28, .96, abs(normalize(surface).z)));
    gl_FragColor = vec4(pow(max(color, vec3(0.)), vec3(2.2)) * clamp(reveal, 0., 1.), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Made for the unscaled homepage K in local space (+Z front, +Y up).
export function createKFoilMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {reveal: {value: 1}},
    vertexShader,
    fragmentShader
  });
}

// The centered solid measures about 1.09 × 1.92 × .678, including the bevel.
export function createStudyK(finish = 'foil') {
  const {geometry} = createKGeometry();
  const material = finish === 'black' ? createKInk(1) : createKFoilMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.dispose = () => {
    geometry.dispose();
    material.dispose();
  };
  return mesh;
}
