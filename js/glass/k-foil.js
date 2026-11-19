import * as THREE from './vendor/three.module.min.js';
import { createKGeometry, createKInk } from './orbit-letters.js?study=front';
import { createSatinKMaterial } from './k-satin.js';
import { createSatinKGeometry } from './k-chamfer.js';
export { createSatinKGeometry };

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
  float gaussian(float v) { return exp(-v * v); }

  void main() {
    vec2 p = local.xy;
    vec3 eye = normalize(viewRay);
    // Register the two quarter-round engraving dies to a common tangent and
    // line phase at the throat. The lower foot continues its die into a straight.
    vec2 upperRadial = vec2(p.x + .27, min(p.y - .946, 0.));
    vec2 lowerRadial = vec2(p.x + .27, max(p.y + .528, 0.));
    float shoulder = smoothstep(-.038, .44, p.y + .028 * sin(5. * p.x + .6));
    float armLane = mix(.81 - length(lowerRadial), length(upperRadial) - .668, shoulder);
    vec2 armGrain = mix(-normalize(lowerRadial + vec2(.00001, 0.)),
                         normalize(upperRadial + vec2(.00001, 0.)), shoulder);
    float upperArc = atan(upperRadial.x, max(-upperRadial.y, .002));
    float lowerArc = atan(lowerRadial.x, max(lowerRadial.y, .002));
    float armTravel = mix(-.668 * lowerArc + min(0., p.y + .528), .668 * upperArc, shoulder);

    // Let the shoulder print enter deep into the stem at the saddle. A broad
    // curved overlap keeps the ruling continuous across the full-width face.
    float saddle = gaussian((p.y - .20) * 3.2);
    float arm = smoothstep(-.265 - .18 * saddle, .005 - .07 * saddle, p.x);
    float lateral = mix(p.x + .401, armLane, arm);
    vec2 across = normalize(mix(vec2(1., 0.), armGrain, arm) + vec2(0., -.0001));
    float travel = mix(p.y - .20, armTravel, arm);
    float fold = lateral * 4.7 + .76 * sin(2.3 * travel + .64) + .17 * travel;
    vec3 relief = vec3(across * sin(fold), cos(fold) * sign(surface.z + .00001));
    vec3 ray = reflect(-eye, relief);

    // A curved dark flag and two softboxes give the broad half-twist its
    // silver crest and the dark fold underneath. Only the crest splits colour.
    float studio = dot(ray, normalize(vec3(.74, -.52, .33)));
    float key = gaussian((studio - .25) * 2.20);
    float flag = gaussian((studio + .39) * 6.);
    float fill = .5 + .5 * dot(ray, normalize(vec3(-.52, .82, .20)));
    float light = clamp(.12 + .63 * key + .23 * fill - .21 * flag, .055, .98);
    float phase = .28 + .12 * travel + .14 * lateral + .23 * studio
                + dot(eye.xy, vec2(.45, -.43));
    vec3 spectrum = .57 + .40 * cos(TAU * (phase + vec3(.03, .35, .64)));
    vec3 nacre = mix(vec3(.86, .89, .86), spectrum, .25 + .42 * key);
    float silver = gaussian((studio - .33) * 5.9);
    vec3 cap = vec3(.052, .066, .084) + light * nacre + .24 * silver * vec3(.98, .95, .90);

    // The grooves are ruled along the actual stroke. Let them average into
    // the foil below pixel resolution instead of producing a moving moiré.
    float grating = 48. * lateral + .36 * sin(2.8 * travel);
    float resolved = 1. - smoothstep(.22, .66, fwidth(grating));
    float groove = cos(TAU * grating);
    cap *= 1. + resolved * ((.041 + .086 * key) * groove - .049 * pow(max(0., -groove), 5.));

    // Reflection from finite studio panels moves in depth even on a straight
    // cut. The long cut remains darker than the laminated face.
    vec3 normal = normalize(surface);
    vec3 wallRay = reflect(-eye, normal);
    float band = dot(wallRay, normalize(vec3(-.48, .79, .38))) + .88 * local.z
               + .16 * p.y + .08 * sin(2.65 * p.y + .8 * local.z);
    float panel = gaussian((band - .10) * 2.85);
    float strip = gaussian((band - .23) * 6.2);
    float satin = .5 + .5 * wallRay.y;
    float wallPhase = .29 + .27 * band + .29 * local.z + dot(eye.xy, vec2(.31, -.27));
    vec3 sheen = .59 + .29 * cos(TAU * (wallPhase + vec3(.03, .35, .64)));
    vec3 wall = mix(vec3(.065, .078, .101), vec3(.16, .18, .21), satin)
              + panel * mix(vec3(.31, .33, .34), sheen * .64, .54)
              + strip * vec3(.085, .088, .083);
    float cutting = local.z * 34. + .36 * sin(2.1 * p.y + p.x);
    wall *= 1. + panel * .019 * cos(TAU * cutting) * (1. - smoothstep(.23, .63, fwidth(cutting)));
    vec3 color = mix(wall, cap, smoothstep(.06, .96, abs(normal.z)));
    gl_FragColor = vec4(pow(max(color, vec3(0.)), vec3(2.2)) * clamp(reveal, 0., 1.), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Made for the unscaled homepage K in local space (+Z front, +Y up).
export function createKFoilMaterial(finish = 'foil') {
  if (finish === 'spectrum') return createSatinKMaterial();
  if (finish === 'black') return createKInk(1);
  return new THREE.ShaderMaterial({
    uniforms: {reveal: {value: 1}},
    vertexShader,
    fragmentShader
  });
}

// The centered solid measures about 1.09 × 1.92 × .678, including the bevel.
export function createStudyK(finish = 'foil') {
  const geometry = finish === 'spectrum' ? createSatinKGeometry() : createKGeometry().geometry;
  const material = createKFoilMaterial(finish);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.dispose = () => {
    geometry.dispose();
    material.dispose();
  };
  return mesh;
}
