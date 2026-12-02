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

// Both impressions use exactly the same relief and cut-direction channels.
// The blue type plate and the edition digits belong to the reverse only.
export const ribbonPlateShader = `
  uniform sampler2D ribbonMap;
  uniform vec4 ribbonRect;
  uniform vec2 ribbonInset;
  uniform float edition;

  vec2 ribbonPlate(vec2 uv) {
    vec2 local = clamp(uv, ribbonInset, 1. - ribbonInset);
    return texture2D(ribbonMap, ribbonRect.xy + local * ribbonRect.zw).rg;
  }
  float ribbonSweep(vec2 paper, vec2 eye) {
    float delta = (dot(paper, vec2(.76,.72)) + .96 * dot(eye, vec2(.74,-.64)) - .85) * 3.4;
    return exp(-delta * delta);
  }
  vec3 ribbonMetal(vec2 cut, vec2 paper, vec2 eye, float aspect, float sweep) {
    float editionHue = aspect < 1. ? .052 : (edition < 1.5 ? .026 : .04 + .095 * sin(2.14 * edition));
    float phase = .15 + .51*paper.x - .27*paper.y + .36*cut.g + eye.x*.58 - eye.y*.68 + editionHue;
    vec3 spectrum = .55 + .42 * cos(6.28318 * (phase + vec3(.03,.35,.64)));
    float facet = smoothstep(.055, .84, cut.r);
    vec3 silver = mix(vec3(.29,.34,.35), vec3(.95,.96,.88), facet);
    vec3 pearly = mix(silver, spectrum * (.46 + .61 * facet), .27 + .46 * sweep);
    return pearly + (.13 + .26 * sweep) * facet * facet * vec3(.84,.94,1.);
  }`;

const ribbon = `
  ${ribbonPlateShader}
  uniform vec4 ribbonBounds;
  vec3 stampRibbon(vec3 ink, vec2 p, vec2 gaze) {
    float format = paperAspect < 1. ? .625 : 1.6;
    float shortEdge = min(paperAspect, 1.);
    vec2 naturalSize = ribbonBounds.zw * vec2(format, 1.);
    float scale = shortEdge * .246 / max(naturalSize.x, naturalSize.y);
    float margin = shortEdge * .052;
    vec2 origin = vec2(-margin - scale * naturalSize.x, margin);
    vec2 fromCorner = (paperUV - vec2(1.,0.)) * vec2(paperAspect, 1.);
    vec2 dieUV = ribbonBounds.xy + (fromCorner - origin) / (scale * vec2(format, 1.));
    // Leave a blank border for mip filtering. Most of the cover needs only its photo.
    if(any(lessThan(dieUV, vec2(-.05))) || any(greaterThan(dieUV, vec2(1.05)))) return ink;
    vec2 cut = ribbonPlate(dieUV);
    vec2 fit = max(vec2(1.), vec2(paperAspect / format, format / paperAspect));
    vec2 reverseUV = (dieUV - .5) / fit + .5;
    vec3 silver = ribbonMetal(cut, reverseUV, gaze, paperAspect, ribbonSweep(reverseUV, gaze));
    float mask = smoothstep(.012, .15, cut.r);
    // Suppress repeated edge texels when a very small seal is minified.
    vec2 outside = max(-dieUV, dieUV - 1.);
    mask *= 1. - step(0., max(outside.x, outside.y));
    return printFoil(ink, silver, mask * .91);
  }`;

// Optical layers adapted to the 3D print from Lin Xiang’s breakdown:
// https://codepen.io/linxiang-webcraft/pen/raWeJKy (inspired by https://poke-holo.simey.me/).
const holo = `
  uniform vec3 foilPointer;
  uniform float holoStrength;

  vec3 spectrum(float wavelength) {
    vec3 wave = .5 + .5 * cos(6.283185 * (wavelength + vec3(.015, .705, .375)));
    vec3 tint = mix(vec3(.22, .21, .30), vec3(1., .96, .99), smoothstep(.14, .92, wave));
    return mix(tint, vec3(.87, .89, .94), .12);
  }

  float dieRandom(vec2 cell) {
    vec3 v = fract(cell.xyx * vec3(.1031, .1030, .0973));
    v += dot(v, v.yzx + 33.33);
    return fract((v.x + v.y) * v.z);
  }

  vec3 exposeHolo(vec3 ink, vec2 p, vec2 gaze) {
    float hoverAmount = foilPointer.z;
    vec2 pointer = (foilPointer.xy - .5) * hoverAmount;
    vec2 light = gaze * .66 + pointer * vec2(1.05, .90);
    float film = dot(p, vec2(.83, -.48));
    float slide = dot(light, vec2(.77, -.52));
    // A moving group of spectrum reflections crossed by a second, reversed
    // diffraction order. Both travel across the die while its cuts stay fixed.
    float field = film * 1.19 - slide * .78 + .15;
    float lobe = .5 + .5 * cos(6.283185 * field);
    float shine = lobe * lobe * lobe;
    float counterField = dot(p, vec2(1.23, -.84)) + slide * .91 - .29;
    float comb = .5 + .5 * cos(6.283185 * counterField);
    float counter = pow(comb, 14.);
    float wavelength = dot(p, vec2(.40, 1.12)) + slide * .83 + pointer.y * .29;
    vec3 primary = spectrum(wavelength + .11 * sin(6.283185 * field));
    vec3 secondary = spectrum(wavelength - .34 - slide * 1.15);

    // The foil die has small irregular kite-shaped facets. Each one flashes
    // for a particular incidence angle, with antialiasing at thumbnail scale.
    vec2 plate = mat2(.96, -.28, .28, .96) * p * 26.;
    float pixel = max(fwidth(plate.x), fwidth(plate.y));
    vec2 cell = floor(plate);
    float seed = dieRandom(cell);
    float cut = dieRandom(cell + vec2(12., 43.));
    vec2 facet = fract(plate) - .5 - vec2(seed - .5, cut - .5) * .36;
    facet.x += (.55 - seed) * facet.y;
    float shape = abs(facet.x) * (1.35 + seed) + abs(facet.y) * (.6 + cut * .55);
    float boundary = .11 + cut * .25;
    float stamped = (1. - smoothstep(boundary - pixel * .5, boundary + pixel * .5, shape))
                    * smoothstep(.16, .59, seed) * (1. - smoothstep(.38, .95, pixel));
    float glancing = .5 + .5 * cos(6.283185 * (seed + cut * .53 + slide * .95));
    float flash = stamped * pow(glancing, 5.);
    float ruling = dot(p, vec2(94., -54.));
    float resolved = 1. - smoothstep(.30, .71, fwidth(ruling));
    float etch = .5 + .5 * cos(6.283185 * ruling);
    float tooth = mix(.8, .49 + .51 * etch, resolved);
    float ribs = smoothstep(.45, .97, .5 + .5 * cos(6.283185 * film * 16.));
    ribs = mix(.35, ribs, 1. - smoothstep(.20, .58, fwidth(film) * 16.));

    float luma = dot(ink, vec3(.2126, .7152, .0722));
    // The continuous foil follows the print through the centre of every crop.
    float density = 1. - .49 * smoothstep(.16, .86, luma);
    float strength = .57 + .43 * hoverAmount;
    vec3 color = printFoil(ink, primary,
      density * strength * (.006 + (.13 + .34 * ribs) * shine) * tooth);
    color = printFoil(color, secondary,
      density * strength * counter * (.069 + .24 * tooth + .13 * ribs));
    vec3 facetColor = mix(spectrum(wavelength + cut * .68), vec3(.97, .96, .89), .32 + .28 * flash);
    color = printFoil(color, facetColor,
      density * (.006 * stamped + strength * flash * (.11 + .88 * max(shine, counter))));

    // A compact specular core and softer shoulder are centred exactly at the
    // pointer UV, independently of the specimen's rotation and the moving rays.
    vec2 delta = (paperUV - foilPointer.xy) * vec2(paperAspect, 1.);
    float d2 = dot(delta, delta);
    float glare = (.31 * exp(-d2 * 122.) + .11 * exp(-d2 * 20.)) * hoverAmount;
    vec3 foil = printFoil(color, vec3(.98, .96, .91), density * glare);
    if (holoStrength >= 1.) return foil;
    // Blend in approximate perceptual lightness so a dark UI keeps its fine
    // letter strokes when the lamp crosses them.
    vec3 mixed = mix(sqrt(ink), sqrt(foil), holoStrength);
    return mixed * mixed;
  }`;

// The default print: a clear coat and one foil hairline. The artwork keeps its
// own colours. Light only appears where the card turns towards the lamp, at
// grazing angles, or under the pointer, and it is added on top of the ink the
// way glare sits on a varnished print.
const gloss = `
  uniform vec3 foilPointer;
  uniform float holoStrength;

  vec3 pearl(float phase) {
    return .64 + .36 * cos(6.283185 * (phase + vec3(.02, .36, .68)));
  }
  float trimDistance(vec2 p, vec2 halfSize, float radius) {
    vec2 q = abs(p) - halfSize + radius;
    return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
  }
  vec3 finishPrint(vec3 ink, vec2 p, vec2 gaze) {
    float shortEdge = min(paperAspect, 1.);
    float slide = dot(gaze, vec2(.77, -.52));
    // Position across the card along the lamp's diagonal, -1 to 1 at any format.
    float across = dot(p, vec2(.78, -.62)) / (.39 * paperAspect + .31) * (slide < 0. ? -1. : 1.);
    // The reflection waits beyond one corner and crosses the card as it tilts.
    float travel = across - (1.62 - 4.6 * abs(slide));
    float band = exp(-travel * travel * 16.);
    float core = exp(-travel * travel * 150.);
    float grazing = 1. - sqrt(max(0., 1. - dot(gaze, gaze)));
    float amount = holoStrength * (.020 * band + .075 * core) + .30 * grazing * grazing * grazing;

    vec2 delta = (paperUV - foilPointer.xy) * vec2(paperAspect, 1.);
    float d2 = dot(delta, delta);
    amount += holoStrength * foilPointer.z * (.085 * exp(-d2 * 90.) + .040 * exp(-d2 * 11.));

    vec3 lamp = mix(vec3(1., .972, .93), pearl(.9 * across + 1.3 * slide + .12), .30 * (band - core));
    vec3 color = 1. - (1. - ink) * (1. - lamp * amount);

    // A hairline stamped parallel to the trim. It stays a fixed number of
    // screen pixels wide and fades out before a distant card can alias.
    float inset = .036 * shortEdge;
    float line = trimDistance(p, vec2(paperAspect, 1.) * .5 - inset, max(.004, .062 * shortEdge - inset));
    float pixel = fwidth(line);
    float halfWidth = max(.0011, .62 * pixel);
    float stamped = (1. - smoothstep(halfWidth, halfWidth + pixel, abs(line))) * (1. - smoothstep(.007, .017, pixel));
    float flash = .5 + .5 * cos(6.283185 * (.8 * across + 1.7 * slide + .15));
    float tone = .30 + .26 * flash + .44 * max(band, .7 * foilPointer.z * exp(-d2 * 14.));
    vec3 metal = mix(vec3(.80, .82, .86), pearl(.6 * across + slide + .4), .34) * tone;
    return printFoil(color, metal, stamped * .82);
  }`;

function finishLayers(source, expression) {
  return source + '\nvec3 finishPrint(vec3 ink, vec2 p, vec2 gaze) { return ' + expression + '; }';
}

const finishes = new Map([
  ['gloss', gloss],
  ['satin', satin],
  ['orbit', orbit],
  ['ribbon', finishLayers(ribbon, 'stampRibbon(ink, p, gaze)')],
  ['holo', finishLayers(holo, 'exposeHolo(ink, p, gaze)')],
  ['holo-ribbon', finishLayers(holo + ribbon, 'stampRibbon(exposeHolo(ink, p, gaze), p, gaze)')],
]);

export function applyFaceFinish(material, finish, aspect, dieUniforms, holoStrength = 1) {
  const pattern = finishes.get(finish);
  if (!pattern) return;
  const layered = finish === 'holo-ribbon';
  // Let more of the printed artwork show through the full-card foil under the corner stamp.
  const foilStrength = Math.min(1, Math.max(0, holoStrength)) * (layered ? 0.72 : 1);
  const pointer = finish === 'holo' || finish === 'gloss' || layered ? {x: .5, y: .5, z: 0} : null;
  material.customProgramCacheKey = () => 'kysoul-face-' + finish;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.paperAspect = {value: aspect};
    if (pointer) {
      shader.uniforms.foilPointer = {value: pointer};
      shader.uniforms.holoStrength = {value: foilStrength};
    }
    if (finish === 'ribbon' || layered) Object.assign(shader.uniforms, dieUniforms);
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
  if (pointer) {
    const unit = (n) => Math.min(1, Math.max(0, n));
    return (x, y, active = 1) => {
      pointer.x = unit(x);
      pointer.y = unit(y);
      pointer.z = unit(active);
    };
  }
}
