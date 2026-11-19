// These are selective foil impressions over the photographic print. Coordinates
// are in card space so cropping a cover never stretches the grating.
const common = `
  uniform float paperAspect;
  varying vec2 paperUV;
  varying vec3 foilEye;

  vec3 nacre(float phase) {
    vec3 diffraction = .61 + .34 * cos(6.283185 * (phase + vec3(.04, .70, .39)));
    return mix(diffraction, vec3(.90, .93, .91), .22);
  }

  vec3 printFoil(vec3 ink, vec3 reflected, float coverage) {
    return mix(ink, diffuse * pow(reflected, vec3(2.2)), clamp(coverage, 0., 1.));
  }`;

const satin = `
  vec3 finishPrint(vec3 ink, vec2 p, vec2 gaze) {
    float rake = dot(gaze, vec2(.74, -.53));
    float across = dot(p, vec2(.82, -.56)) - .32 + .73 * rake;
    float veil = exp(-across * across * 28.09);
    float fine = (across + .048) * 13.;
    float strand = exp(-fine * fine);
    float nap = .5 + .5 * sin(110. * dot(p, vec2(.65, .81)));
    vec3 pearl = nacre(.55 + across * 1.4 + p.y * .32 + .42 * gaze.x);
    pearl = mix(pearl, vec3(.92, .90, .87), .42 + .24 * strand);
    float clearCentre = smoothstep(.093, .235, length(p));
    return printFoil(ink, pearl, clearCentre * (.042 * veil + strand * (.105 + .006 * nap)));
  }`;

const orbit = `
  vec3 finishPrint(vec3 ink, vec2 p, vec2 gaze) {
    float radius = length(p);
    vec2 radial = p / max(.001, radius);
    vec2 lamp = gaze + vec2(-.64, .41);
    lamp /= max(.001, length(lamp));
    vec2 fill = mat2(.896, .444, -.444, .896) * lamp;
    float glint = pow(clamp(.5 + .5 * dot(radial, lamp), 0., 1.), 5.);
    float echo = pow(clamp(.5 - .5 * dot(radial, fill), 0., 1.), 8.);
    float aperture = smoothstep(.145, .225, radius) * (1. - smoothstep(.53, .68, radius));
    float angleLight = max(glint, .70 * echo);
    // A ruled copper plate with grouped rings. Remove unresolved lines in the distance.
    float ruling = radius * 64.;
    float sharp = 1. - smoothstep(.27, .72, fwidth(ruling));
    float cut = 1. - smoothstep(.05, .21 + fwidth(ruling) * .33, abs(fract(ruling + .5) - .5));
    float group = .5 + .5 * cos(6.283185 * (radius * 8. + .15 * radial.x * radial.y));
    float inked = cut * sharp * (.17 + .83 * group);
    vec3 metal = nacre(.08 + .70 * radius + dot(radial, vec2(.31, -.28)) + dot(gaze, vec2(.54, -.60)));
    metal = mix(metal, vec3(.85, .87, .85), .34);
    return printFoil(ink, metal, aperture * (.006 * angleLight + (.008 + .39 * angleLight) * inked));
  }`;

const ribbon = `
  uniform sampler2D ribbonDie;
  vec3 finishPrint(vec3 ink, vec2 p, vec2 gaze) {
    bool portrait = paperAspect < 1.;
    vec2 anchor = portrait ? vec2(.67, .24) : vec2(.755, .28);
    vec2 dieCentre = portrait ? vec2(.50, .475) : vec2(.59, .485);
    vec2 ratio = vec2(paperAspect / (portrait ? .625 : 1.6), 1.);
    vec2 imprint = (paperUV - anchor) * ratio / (portrait ? .49 : .57) + dieCentre;
    vec2 die = texture2D(ribbonDie, clamp(imprint, .001, .999)).rg;
    float field = smoothstep(.03, .14, die.r);
    float relief = smoothstep(.22, .66, die.r);
    float tilt = dot(gaze, vec2(.81, -.66));
    float litFold = .5 + .5 * cos(6.283185 * (.75 * imprint.x - .28 * imprint.y + .39 * die.g + .72 * tilt));
    float specular = pow(litFold, 3.);
    vec3 leaf = nacre(.38 + .31 * imprint.x - .32 * imprint.y + .31 * die.g + tilt * .51);
    vec3 silver = mix(vec3(.13, .19, .22), vec3(.96, .96, .86), relief);
    leaf = mix(silver, leaf * (.29 + .71 * relief), .28 + .36 * specular);
    leaf += vec3(.13, .13, .11) * pow(relief, 4.) * (.32 + .68 * litFold);
    // The paper shows between incisions. At a raking angle adjacent facets flash apart.
    float coverage = field * (.31 + .39 * specular);
    return printFoil(ink, leaf, coverage);
  }`;

const finishes = new Map([['satin', satin], ['orbit', orbit], ['ribbon', ribbon]]);

export function applyFaceFinish(material, finish, aspect, plate) {
  const pattern = finishes.get(finish);
  if (!pattern) return;
  material.customProgramCacheKey = () => 'kysoul-face-' + finish;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.paperAspect = {value: aspect};
    if (finish === 'ribbon') shader.uniforms.ribbonDie = {value: plate};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 paperUV;\nvarying vec3 foilEye;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        paperUV = uv;
        vec3 incident = isOrthographic ? vec3(0., 0., 1.) : normalize(-mvPosition.xyz);
        foilEye = vec3(dot(incident, normalize(modelViewMatrix[0].xyz)),
                       dot(incident, normalize(modelViewMatrix[1].xyz)),
                       dot(incident, normalize(normalMatrix * normal)));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', common + pattern + '\nvoid main() {')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 printPosition = (paperUV - .5) * vec2(paperAspect, 1.);
        diffuseColor.rgb = finishPrint(diffuseColor.rgb, printPosition, normalize(foilEye).xy);`);
  };
}
