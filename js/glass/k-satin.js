import * as THREE from './vendor/three.module.min.js';

// A broad, shallow emboss pressed into a single sheet before cutting the K.
// A workstation softbox reflects across that sheet as the solid turns.
const vertexShader = `
  varying vec3 sheet, surface, eye;
  varying vec3 axisX, axisY, axisZ;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.);
    sheet = position;
    surface = normal;
    eye = isOrthographic ? vec3(0., 0., 1.) : -mv.xyz;
    axisX = normalize(normalMatrix[0]);
    axisY = normalize(normalMatrix[1]);
    axisZ = normalize(normalMatrix[2]);
    gl_Position = projectionMatrix * mv;
  }`;

const fragmentShader = `
  varying vec3 sheet, surface, eye;
  varying vec3 axisX, axisY, axisZ;
  uniform float reveal;

  vec3 viewNormal(vec3 n) { return normalize(axisX * n.x + axisY * n.y + axisZ * n.z); }

  void main() {
    vec2 p = sheet.xy;
    vec3 v = normalize(eye);
    vec3 cut = normalize(surface);
    float face = abs(cut.z);
    float arc = p.y + .88 * p.x + .35 * p.x * p.y - .48 * p.x * p.x + .09;
    vec2 slope = vec2(-.10 + .18 * p.y - .12 * p.x,
                       .47 * sin(1.18 * arc) + .10 * p.x + .035);
    // The ruling spans the whole blank; it never wraps each stroke as a tube.
    vec3 brushed = normalize(cut + vec3(slope * cut.z, 0.) * smoothstep(.60, .98, face));
    vec3 ray = reflect(-v, viewNormal(brushed));
    float u = ray.y + .29 * ray.x + .14 * p.y - .12 * p.x + .07;
    float panel = 1. - smoothstep(.10, .56, abs(u));
    float silverLip = exp(-42. * (u - .07) * (u - .07));

    // Most of the foil reflects black flags. The softbox alone exposes the
    // colour separation, from champagne silver through rose and pale sage.
    vec2 localEye = vec2(dot(v, axisX), dot(v, axisY));
    float order = .5 + .5 * sin(2.8 * p.x - .64 * p.y + 3.7 * localEye.x - 2.2 * localEye.y + .45);
    vec3 silver = vec3(.90, .905, .875);
    vec3 pearl = mix(vec3(.55, .82, .69), vec3(.85, .57, .76), smoothstep(.03, .51, order));
    pearl = mix(pearl, vec3(.95, .78, .53), smoothstep(.51, .99, order));
    vec3 lamp = mix(pearl, silver, .16 + .26 * silverLip);
    float broadFill = .5 + .5 * dot(ray, normalize(vec3(-.56, .77, .30)));
    vec3 ink = mix(vec3(.025, .030, .035), vec3(.105, .108, .112), broadFill * broadFill);
    vec3 cap = ink + panel * lamp * (.60 + .27 * silverLip);

    // Fine polish is just visible in the bright reflection, never dense at
    // the fork. Sub-pixel ruling averages away at home-page scale.
    float lines = 27. * (.89 * p.x + .24 * p.y + .19 * arc * arc);
    float grain = cos(6.28318 * lines) * (1. - smoothstep(.22, .58, fwidth(lines)));
    cap *= 1. + grain * panel * .016;

    // The cut wall is one dark metal plane per original contour segment.
    // A finite panel grazes it along the extrusion, keeping its faces distinct.
    vec3 reflectedCut = reflect(-v, viewNormal(cut));
    float w = dot(reflectedCut, normalize(vec3(-.55, .67, .50)))
            + .64 * sheet.z + .10 * p.y - .04 * p.x;
    float wallPanel = 1. - smoothstep(.06, .46, abs(w - .12));
    float sky = .5 + .5 * reflectedCut.y;
    vec3 wall = mix(vec3(.052, .059, .070), vec3(.125, .135, .145), sky);
    wall += wallPanel * mix(vec3(.21, .22, .215), pearl * .29, .50);
    float bevel = smoothstep(.05, .43, face) * (1. - smoothstep(.72, .99, face));
    float bevelLight = .14 + .62 * smoothstep(-.48, .84, dot(reflectedCut, normalize(vec3(-.45, .66, .59))));
    vec3 color = mix(wall, cap, smoothstep(.16, .95, face)) + bevel * bevelLight * silver;
    gl_FragColor = vec4(pow(clamp(color, 0., 1.), vec3(2.2)) * clamp(reveal, 0., 1.), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createSatinKMaterial() {
  return new THREE.ShaderMaterial({uniforms: {reveal: {value: 1}}, vertexShader, fragmentShader});
}
