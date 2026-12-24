/** GLSL of the live board. Units: hex radii; x right, y down, z towards the viewer. */

export const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform float u_time;
uniform vec4 u_bounds;        // board rectangle: x, y, width, height

float hash1(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * .53 + noise(p * 2.03 + 7.1) * .27 + noise(p * 4.1 + 3.3) * .13 + noise(p * 8.3) * .07; }
`;

export const TILE_VS = COMMON + /* glsl */ `
layout(location=0) in vec3 a_pos;       // x, y in the tile picture; z = part: 0 top, 1 side top, 2 side bottom, 3 back
layout(location=1) in vec4 a_home;      // centre x, y; rotation; layer
layout(location=2) in vec4 a_kind;      // fluid, seed, lift, own opacity
layout(location=3) in vec4 a_move;      // x, y, z, spin
layout(location=4) in vec4 a_turn;      // tilt, axis, scale, opacity
layout(location=5) in vec4 a_state;     // dissolve, age since landing, extra scale, height above its place
uniform sampler2DArray u_data;
uniform sampler2D u_imageHeight;
uniform int u_pass;                     // 0 board, 1 maps (seen straight from above)
uniform vec4 u_view;                    // px per unit, offset x, offset y, camera height
uniform vec2 u_canvas;                  // px
uniform vec2 u_vanish;                  // vanishing point, units
uniform vec2 u_sway;                    // parallax: shift per unit of height
uniform float u_relief;
uniform float u_gap;
uniform float u_skirt;                  // longer sides while there is a pit: they are its walls
uniform float u_object;                 // 1 when drawing objects
out vec2 v_uv;
out vec2 v_local;                       // unrotated position on the tile
out vec3 v_world;                       // where it is now
out vec2 v_home;                        // where it belongs (textures that cross tiles)
flat out vec4 v_kind;
flat out vec4 v_state;
flat out float v_layer;
flat out float v_alpha;
flat out mat3 v_basis;                  // tile picture -> board directions
out float v_part;
out float v_depth;

void main() {
  float part = a_pos.z;
  vec2 p = a_pos.xy;
  v_uv = p * .5 + .5;
  float ca = cos(a_home.z), sa = sin(a_home.z);
  mat2 turn = mat2(ca, sa, -sa, ca);
  vec2 q = turn * p;
  float h = 0.;
  if (a_home.w >= 0. && part < 1.5) {
    h = textureLod(u_data, vec3(v_uv, a_home.w * 2.), 1.).b * 2.6 - 1.;
    if (u_object > .5) h *= textureLod(u_data, vec3(v_uv, a_home.w * 2.), 1.).a;
  }
  h *= u_relief;
  if (part > 1.5) h = (abs(a_kind.x - 4.) < .5 ? -.7 : -.34) - (part < 2.5 ? u_skirt : 0.);  // chasms are deeper than a tile
  float scale = a_turn.z * a_state.z * u_gap;
  vec3 L = vec3(q * scale, h * a_turn.z * (u_object > .5 ? a_state.z : 1.));

  float cs = cos(a_move.w), ss = sin(a_move.w);
  mat3 spin = mat3(cs, ss, 0., -ss, cs, 0., 0., 0., 1.);
  vec3 ax = vec3(cos(a_turn.y), sin(a_turn.y), 0.);
  float ct = cos(a_turn.x), st = sin(a_turn.x);
  mat3 tilt = mat3(
    ct + ax.x * ax.x * (1. - ct), ax.y * ax.x * (1. - ct), -ax.y * st,
    ax.x * ax.y * (1. - ct), ct + ax.y * ax.y * (1. - ct), ax.x * st,
    ax.y * st, -ax.x * st, ct);
  mat3 basis = tilt * spin;
  vec3 pivot = vec3(0., 0., -.17) * step(.001, abs(a_turn.x));
  vec3 W = basis * (L - pivot) + pivot + vec3(a_home.xy + a_move.xy, a_move.z + a_kind.z);

  v_local = p;
  v_world = W;
  v_home = a_home.xy + q * a_state.z;
  v_kind = a_kind;
  v_state = a_state;
  v_layer = a_home.w;
  v_alpha = a_turn.w * a_kind.w;
  v_basis = basis * mat3(ca, sa, 0., -sa, ca, 0., 0., 0., 1.);
  v_part = part;
  v_depth = W.z;

  if (u_pass == 1) {
    vec2 n = (W.xy - u_bounds.xy) / u_bounds.zw * 2. - 1.;
    gl_Position = vec4(n, -clamp(W.z, -3., 3.) / 3., 1.);
    return;
  }
  float cam = u_view.w;
  float w = max(cam - W.z, cam * .02) / cam;
  vec2 S = u_vanish + (W.xy - u_vanish) / w + u_sway * W.z;
  vec2 px = S * u_view.x + u_view.yz;
  vec2 ndc = vec2(px.x / u_canvas.x * 2. - 1., 1. - px.y / u_canvas.y * 2.);
  float z = 1. - 2. * (W.z + 12.) / (cam + 12.);
  gl_Position = vec4(ndc * w, z * w, w);
}`;

/** Height of the landed tiles (red) and light they give off, for shadows and glow. */
export const MAP_FS = COMMON + /* glsl */ `
in vec2 v_uv; in vec2 v_home; in vec3 v_world; in float v_part;
flat in float v_layer; flat in float v_alpha; flat in vec4 v_kind; flat in vec4 v_state;
uniform sampler2DArray u_color;
uniform sampler2DArray u_data;
uniform int u_what;                     // 0 height, 1 glow
uniform float u_object;
out vec4 o;
void main() {
  if (v_part > .5 || v_alpha < .3) discard;
  float h = 0., glow = 0.;
  vec3 c = vec3(0.);
  if (v_layer >= 0.) {
    vec4 d = texture(u_data, vec3(v_uv, v_layer * 2.));
    h = d.b * 2.6 - 1.;
    if (u_object > .5 && d.a < .5) discard;
    if (u_what == 1) { glow = texture(u_data, vec3(v_uv, v_layer * 2. + 1.)).g; c = texture(u_color, vec3(v_uv, v_layer)).rgb; }
  }
  if (v_state.x > .5) discard;
  if (u_what == 0) o = vec4(clamp((h * v_state.z + v_kind.z + v_state.w + 1.) / 3.6, 0., 1.), 0., 0., 1.);
  else {
    // bright colours count by hue, so that a small flame still lights its surroundings
    vec3 hue = c / max(max(c.r, max(c.g, c.b)), .05);
    o = vec4(hue * hue * smoothstep(.05, .6, glow) * 1.6, 1.);
  }
}`;

export const BLUR_FS = COMMON + /* glsl */ `
in vec2 v_uv;
uniform sampler2D u_src;
uniform vec2 u_step;
out vec4 o;
void main() {
  vec3 s = texture(u_src, v_uv).rgb * .16;
  for (int i = 1; i < 8; i++) {
    float w = .15 * exp(-float(i * i) / 18.);
    s += (texture(u_src, v_uv + u_step * float(i)).rgb + texture(u_src, v_uv - u_step * float(i)).rgb) * w;
  }
  o = vec4(s, 1.);
}`;
export const QUAD_VS = COMMON + /* glsl */ `
layout(location=0) in vec2 a_pos;
out vec2 v_uv;
void main() { v_uv = a_pos * .5 + .5; gl_Position = vec4(a_pos, 0., 1.); }`;

export const TILE_FS = COMMON + /* glsl */ `
in vec2 v_uv; in vec2 v_local; in vec3 v_world; in vec2 v_home; in float v_part; in float v_depth;
flat in vec4 v_kind; flat in vec4 v_state; flat in float v_layer; flat in float v_alpha; flat in mat3 v_basis;
uniform sampler2DArray u_color;
uniform sampler2DArray u_data;
uniform sampler2D u_image;              // picture of an image map
uniform vec4 u_imageRect;               // its rectangle in units
uniform sampler2D u_height;
uniform sampler2D u_glow;
uniform vec3 u_sun, u_sunColor, u_ambient, u_sky;
uniform float u_glowGain, u_alive, u_wind, u_clouds, u_joints, u_rain, u_object, u_wet, u_snow;
uniform vec4 u_flash[6];                // x, y, reach, power
uniform vec3 u_flashColor[6];
uniform sampler2D u_zone;               // fire, water, ice and poison on the ground
uniform vec4 u_zoneRect;
uniform float u_dim;                    // the board goes dark while something big happens
uniform vec4 u_ring[4];                 // x, y, radius, power
uniform vec3 u_ringColor[4];
out vec4 o;

float heightAt(vec2 p) { return texture(u_height, (p - u_bounds.xy) / u_bounds.zw).r * 3.6 - 1.; }

float shadowAt(vec3 p, float j) {
  if (u_sun.z > .95) return 1.;
  vec3 dir = u_sun / length(u_sun.xy);
  float lit = 1.;
  for (int i = 0; i < 14; i++) {
    float t = .035 + (float(i) + j) * .078;
    vec3 q = p + dir * t;
    lit = min(lit, 1. - clamp((heightAt(q.xy) - q.z - .012) * (9. - t * 3.), 0., 1.));
  }
  return lit;
}
vec3 waves(vec2 p, float t, float size) {
  float e = .06 * size;
  vec2 a = p / size + vec2(t * .21, t * .13), b = p * 1.7 / size - vec2(t * .17, -t * .19);
  float h = fbm(a) + fbm(b);
  float hx = fbm(a + vec2(e, 0.)) + fbm(b + vec2(e, 0.)), hy = fbm(a + vec2(0., e)) + fbm(b + vec2(0., e));
  return vec3((h - hx) / e, (h - hy) / e, h * .5);
}
float rings(vec2 p, float t, float cell) {
  vec2 c = floor(p / cell), f = fract(p / cell) - .5;
  float r = hash1(c), k = fract(t * (.5 + r * .5) + r * 9.);
  vec2 o2 = (vec2(hash1(c + 3.1), hash1(c + 8.7)) - .5) * .5;
  float d = length(f - o2);
  return smoothstep(.045, 0., abs(d - k * .28)) * (1. - k);
}
vec3 lava(vec2 p, float t, out float heat) {
  vec2 q = p + vec2(fbm(p * 1.1 + t * .035), fbm(p * 1.1 + 9. - t * .03)) * 1.1;
  float a = abs(fbm(q * 1.35 + t * .02) - .5), b = abs(fbm(q * 3.1 - t * .03 + 4.) - .5);
  float crack = smoothstep(.075, 0., a) + smoothstep(.05, 0., b) * .55;
  float pool = smoothstep(.55, .74, fbm(q * .8 + 20. + t * .015));
  float pulse = .8 + .2 * sin(t * 1.3 + p.x * 1.7 + p.y);
  heat = clamp(max(crack * .85, pool) * pulse, 0., 1.25);
  vec3 crust = mix(vec3(.035, .015, .014), vec3(.11, .05, .04), fbm(p * 7.));
  return mix(crust, mix(vec3(1., .13, .01), vec3(1., .74, .2), smoothstep(.45, 1.1, heat)), smoothstep(.03, .5, heat));
}

void main() {
  bool image = v_layer < 0.;
  float seed = v_kind.y;
  vec2 uv = v_uv;
  float edge = 1e3;                     // distance to the border of the tile
  for (int i = 0; i < 6; i++) {
    float a = radians(60.) * float(i);
    edge = min(edge, .8660254 - dot(v_local, vec2(cos(a), sin(a))));
  }
  mat2 toTile = transpose(mat2(v_basis));   // board direction -> tile picture
  float fluidKind = v_kind.x;
  vec4 d0 = vec4(.5, .5, .385, 0.), d1 = vec4(0.);
  vec3 c;
  float t = u_time;

  // gusts of wind travel over the whole board
  float gust = fbm(v_home * .55 - vec2(t * .55, t * .2)) ;
  gust = smoothstep(.35, .8, gust);
  vec2 windDir = normalize(vec2(1., .35));

  if (image) {
    vec2 at = v_home;
    vec2 iuv = (at - u_imageRect.xy) / u_imageRect.zw;
    if (iuv.x < 0. || iuv.y < 0. || iuv.x > 1. || iuv.y > 1.) discard;
    c = texture(u_image, iuv).rgb;
    float blue = smoothstep(.02, .16, min(c.b - c.r, c.g - c.r + .1)), green = smoothstep(.02, .12, c.g - max(c.r, c.b));
    if (u_alive > 0.) {
      vec3 w = waves(at, t, .55);
      vec2 shift = w.xy * .012 * blue + windDir * green * (sin(t * 2.3 + at.x * 5. + at.y * 3.) * .35 + gust) * .018 * u_wind;
      c = texture(u_image, clamp(iuv + shift * u_alive / u_imageRect.zw, 0., 1.)).rgb;
      c += blue * u_alive * smoothstep(.62, .85, w.z + w.x * .06) * u_sky * .16;
      c *= 1. + green * gust * .1 * u_wind * u_alive;
    }
    c = pow(c, vec3(2.2)) * 1.02;
  } else {
    d1 = texture(u_data, vec3(uv, v_layer * 2. + 1.));
    float sway = d1.r * u_alive * u_wind;
    vec2 wob = windDir * (sin(t * 2.1 + v_home.x * 4. + v_home.y * 2.6 + seed * 6.) * .3 + sin(t * 5.3 + v_home.x * 13.) * .12 + gust * 1.1);
    uv += toTile * wob * sway * .016 * smoothstep(0., .13, edge + u_object);
    d0 = texture(u_data, vec3(uv, v_layer * 2.));
    if (u_object > .5 && v_part < .5 && d0.a < .5) discard;
    c = pow(texture(u_color, vec3(uv, v_layer)).rgb, vec3(2.2));
    c *= 1. + sway * gust * .22;
  }
  float h = image ? 0. : d0.b * 2.6 - 1.;
  float fluid = u_object > .5 ? 0. : d0.a;
  float glow = d1.g;
  vec3 n = vec3(d0.rg * 2. - 1., 0.);
  n.z = sqrt(max(.02, 1. - dot(n.xy, n.xy)));
  vec3 emit = vec3(0.);
  float spec = 0.;

  // slow change of tone so that repeated tiles do not look repeated
  if (!image && u_object < .5) {
    float tone = fbm(v_home * .33 + 40.) - .5;
    c *= 1. + tone * vec3(.42, .3, .12) * (1. - step(.04, fluid));
  }

  if (fluidKind > 8.5) {                  // portal: 9 as an object, 10 as a tile
    float r = length(v_local) / (fluidKind < 9.5 ? .74 : .46);
    float k = smoothstep(.15, .5, glow) * smoothstep(1., .9, r);
    float a = atan(v_local.y, v_local.x) + 2.6 / (r + .28) + t * 1.3 * u_alive;
    float arms = pow(.5 + .5 * sin(a * 3. + fbm(v_local * 4. - t * .3) * 2.5), 1.6);
    vec3 whirl = mix(vec3(.05, .01, .22), vec3(.12, .34, .95), arms) + vec3(.55, .25, .9) * smoothstep(.75, 1., r) + vec3(.7, .85, 1.) * smoothstep(.3, 0., r);
    c = mix(c, whirl, k);
    glow *= 1. - k * .45;
  } else if (u_object > .5 && glow > .2) {  // embers, potions and crystals shimmer
    float boil = fbm(v_local * 5. + vec2(seed * 30., -t * .8 * u_alive)) * .65 + noise(v_local * 11. + vec2(t * .9 * u_alive, seed * 9.)) * .35;
    c *= mix(1., .35 + boil * 1.2, smoothstep(.2, .6, glow));
    glow *= .8;
  } else if (!image && fluid > .02 && fluidKind > .5 && v_part < .5) {
    float live = max(u_alive, 0.);
    float tt = t * live;
    if (fluidKind < 1.5) {              // water
      vec3 w = waves(v_home, tt * 1.5, .5);
      float deep = smoothstep(0., .75, fluid);
      vec2 refr = toTile * w.xy * .02 * smoothstep(.02, .3, fluid);
      c = pow(texture(u_color, vec3(uv + refr, v_layer)).rgb, vec3(2.2));
      c *= mix(vec3(1.), vec3(.86, .95, 1.06), deep) * (1. + (fbm(v_home * .5 + 3.) - .5) * .5 * deep);
      float caustic = pow(1. - abs(fbm(v_home * 3.2 + w.xy * .25 + tt * .12) - .5) * 2., 9.);
      c += caustic * (1. - deep) * .16 * u_sunColor;
      float lap = fluid * 9. - tt * .55 + fbm(v_home * 2.3) * 2.6;
      float foam = smoothstep(.72, .98, sin(lap * 3.1416)) * smoothstep(.34, .03, fluid) * smoothstep(.02, .06, fluid);
      foam += smoothstep(.085, .03, fluid) * .75 * (.6 + .4 * sin(tt * .9 + fbm(v_home * 1.6) * 9.));
      foam *= smoothstep(.25, .62, fbm(v_home * 6.5 + tt * .1));
      n = normalize(vec3(toTile * w.xy * .16, 1.));
      vec3 half_ = normalize(u_sun + vec3(0., 0., 1.));
      spec = pow(max(dot(normalize(vec3(w.xy * .22, 1.)), half_), 0.), 60.) * .34 + smoothstep(.6, .85, w.z) * .07 * deep;
      c = mix(c, vec3(.86, .94, .96), clamp(foam, 0., 1.) * .8);
      if (u_rain > 0.) spec += rings(v_home, t, .42) * u_rain * .5 + rings(v_home + 7.7, t * 1.2, .3) * u_rain * .35;
    } else if (fluidKind < 2.5) {       // lava
      float heat;
      vec3 l = lava(v_home, tt, heat);
      float k = smoothstep(.02, .3, fluid);
      c = mix(c, l * .5, k);
      emit += l * k * smoothstep(.05, .5, heat) * .95;
      glow *= 1. - k;
    } else if (fluidKind < 3.5) {       // swamp
      vec3 w = waves(v_home, tt * .4, .8);
      float k = smoothstep(.02, .3, fluid);
      c = mix(c, c * vec3(.85, 1.02, .8) + vec3(.004, .012, .004), k);
      spec = smoothstep(.6, .8, w.z) * .10 * k + pow(max(w.x * .2 + .1, 0.), 2.) * .25 * k;
      spec += rings(v_home, tt * .45, .9) * .3 * k;
      n = mix(n, vec3(0., 0., 1.), k * .8);
    } else if (fluidKind < 4.5) {       // mist over the abyss
      float m = fbm(v_home * .8 + vec2(tt * .07, -tt * .045)) * .6 + fbm(v_home * 1.9 - vec2(tt * .11, tt * .03)) * .4;
      float k = smoothstep(.05, .9, fluid);
      float deepMist = fbm(v_home * .45 - vec2(tt * .03, tt * .02) + 11.);
      vec3 mist = mix(vec3(.004, .004, .016), vec3(.05, .09, .30), smoothstep(.4, .75, m)) + vec3(.16, .05, .26) * smoothstep(.5, .8, deepMist);
      c = mix(c, vec3(0.), k * k);
      emit += mist * k * 1.3 / max(u_glowGain, .5);
      float star = step(.9965, hash1(floor(v_home * 34.))) * k;
      emit += star * vec3(.5, .6, 1.) * (.5 + .5 * sin(tt * 2. + hash1(floor(v_home * 34.) + 5.) * 40.)) * .9;
    } else {                            // ice
      float s = fbm(v_home * 2.2) ;
      spec = pow(clamp(1. - abs(s - .5 - .06 * sin(tt * .3)) * 6., 0., 1.), 6.) * .22 * fluid;
      n = mix(n, vec3(0., 0., 1.), .5);
    }
  }

  // zones: burnt, flooded, frozen or poisoned ground
  vec4 zone = texture(u_zone, (v_home + (vec2(noise(v_home * 1.3 + 5.), noise(v_home * 1.3 + 25.)) - .5) * .8 - u_zoneRect.xy) / u_zoneRect.zw);
  if (v_part < .5 && u_object < .5 && max(max(zone.r, zone.g), max(zone.b, zone.a)) > .01) {
    float rag = fbm(v_home * 2.6 + 3.) - .5;
    float burnt = smoothstep(.12, .5, zone.r + rag * .7);
    if (burnt > 0.) {
      float grey = dot(c, vec3(.3, .5, .2)), veins = abs(fbm(v_home * 3.4 + 8.) - .5), pulse = .55 + .45 * sin(t * 2.6 + fbm(v_home * 1.3) * 14.);
      c = mix(c, vec3(.012, .010, .009) + grey * .16, burnt * .92);
      emit += vec3(1.6, .34, .03) * (smoothstep(.055, 0., veins) * pulse + smoothstep(.62, .8, fbm(v_home * 5. - t * .1)) * .35) * burnt * zone.r;
      emit += vec3(1.5, .5, .08) * smoothstep(.25, 0., abs(burnt - .5)) * .5 * zone.r;   // the front of the fire
      glow *= 1. - burnt * .6;
    }
    float frozen = smoothstep(.18, .5, zone.b + rag * .8 + (abs(fbm(v_home * 5.) - .5) - .1) * .8);
    if (frozen > 0.) {
      float crack = smoothstep(.035, 0., abs(fbm(v_home * 1.9 + 31.) - .5)) + smoothstep(.02, 0., abs(fbm(v_home * 4.6 + 7.) - .5)) * .6;
      vec3 ice = mix(vec3(.20, .47, .66), vec3(.80, .92, 1.), smoothstep(.3, .75, fbm(v_home * 2.3 + 17.)) * .7 + crack * .5);
      c = mix(c, ice * (.72 + dot(c, vec3(.4)) * .5), frozen * .88);
      n = normalize(mix(n, vec3((fbm(v_home * 7.) - .5) * .5, (fbm(v_home * 7. + 9.) - .5) * .5, 1.), frozen * .6));
      float twinkle = step(.985, hash1(floor(v_home * 26.))) * pow(max(0., sin(t * 2.4 + hash1(floor(v_home * 26.) + 2.) * 60.)), 8.);
      spec += frozen * (crack * .12 + twinkle * 1.4);
      emit += vec3(.3, .7, 1.2) * smoothstep(.3, 0., abs(frozen - .5)) * .22;
    }
    float depth = zone.g * 1.35 - .32 - max(h, 0.) * .9 + rag * .32;
    float wetK = smoothstep(0., .10, depth);
    if (zone.g > .01) {
      vec3 w = waves(v_home, t * 2., .55);
      float deep = smoothstep(.05, .75, depth), caustic = pow(1. - abs(fbm(v_home * 2.8 + w.xy * .3 + t * .22) - .5) * 2., 8.);
      vec3 sea = mix(c * vec3(.42, .78, .92), vec3(.012, .115, .19), .35 + deep * .5) + caustic * .13 * (1. - deep * .6);
      float foam = smoothstep(.13, .02, abs(depth - .05)) * smoothstep(.3, .65, fbm(v_home * 6. + t * .3))
        + smoothstep(.05, 0., abs(fbm(v_home * 1.7 + w.xy * .12 - vec2(t * .35, t * .16)) - .5)) * smoothstep(.45, .7, fbm(v_home * 5.3 + t * .2)) * .42 * wetK;
      c = mix(c, sea, wetK * .95);
      c = mix(c, vec3(.86, .94, .97), clamp(foam, 0., 1.) * .8);
      n = mix(n, normalize(vec3(toTile * w.xy * .2, 1.)), wetK);
      spec = mix(spec, pow(max(dot(normalize(vec3(w.xy * .22, 1.)), normalize(u_sun + vec3(0., 0., 1.))), 0.), 50.) * .22, wetK);
      emit *= 1. - wetK; glow *= 1. - wetK * .8;
    }
    float sick = smoothstep(.05, .7, zone.a + rag * .5);
    c = mix(c, c * vec3(.5, .8, .22) + vec3(.012, .035, 0.), sick * .8);
    emit += vec3(.25, .9, .08) * smoothstep(.66, .84, fbm(v_home * 3.7 + t * .12)) * sick * .35;
  }

  // sides and back
  vec3 N = normalize(v_basis * n);
  if (v_part > .5) {
    float layer = noise(vec2(atan(v_local.y, v_local.x) * 9. + seed * 30., v_uv.x * 3. + v_part * 6.));
    vec3 stone = mix(vec3(.10, .075, .055), vec3(.24, .19, .14), layer);
    if (v_part > 2.5) {
      float ring = smoothstep(.03, .0, abs(edge - .12)) + smoothstep(.02, 0., abs(length(v_local) - .32));
      stone = mix(vec3(.13, .10, .08), vec3(.22, .17, .125), fbm(v_local * vec2(3., 14.) + seed * 9.)) + ring * vec3(.20, .13, .05);
      N = -normalize(v_basis[2]);
    } else {
      stone = mix(stone, c * .55, u_object > .5 ? 1. : smoothstep(1.7, 1., v_part));
      N = normalize(v_basis * vec3(normalize(v_local), 0.));
    }
    if (image && v_part < 2.5) stone = mix(stone, c * .4, .5);
    if (v_part < 2.5 && v_depth < -.4) {  // walls of a pit
      float band = fbm(vec2(atan(v_local.y, v_local.x) * 5. + seed * 40., v_depth * 3.));
      stone = mix(vec3(.17, .125, .09), vec3(.38, .29, .20), band) * smoothstep(-4.6, -.2, v_depth);
    }
    c = stone; glow = 0.; emit = vec3(0.); spec = 0.;
  }

  float grain = hash1(gl_FragCoord.xy);
  float shadow = v_part < .5 && u_sunColor.r + u_sunColor.b > .01 && !image ? shadowAt(vec3(v_world.xy, h * v_state.z + v_kind.z + v_state.w), grain) : 1.;
  if (u_clouds > 0.) shadow *= 1. - u_clouds * .55 * smoothstep(.5, .66, fbm(v_home * .16 + vec2(t * .035, t * .012)));
  float ndl = max(dot(N, u_sun), 0.);
  // pictures already carry their own light: only tint them
  vec3 light = image && v_part < .5 ? (u_ambient + u_sunColor * u_sun.z * shadow) * (N.z * .35 + .65) : u_ambient * (.72 + .28 * N.z) + u_sunColor * ndl * shadow;

  // light given off by fires, lava, crystals
  vec2 guv = (v_world.xy - u_bounds.xy) / u_bounds.zw;
  float flick = u_alive > 0. ? .84 + .16 * noise(vec2(t * 7., floor(v_home.x * .5) * 3. + floor(v_home.y * .5) * 17.)) : 1.;
  vec3 halo = texture(u_glow, guv).rgb;
  light += halo * 7. / (1. + halo * 1.6) * u_glowGain * flick * exp(-max(v_depth, 0.) * .5);
  vec4 around = textureLod(u_zone, (v_world.xy - u_zoneRect.xy) / u_zoneRect.zw, 4.5);
  float blaze = .75 + .25 * noise(vec2(t * 9., v_world.x * .7));
  light += (vec3(2.6, .95, .22) * around.r * blaze + vec3(.12, .5, .05) * around.a + vec3(.1, .25, .45) * around.b) * (.5 + u_glowGain * .4);
  light *= u_dim;
  for (int i = 0; i < 6; i++) {
    float r = length(v_world.xy - u_flash[i].xy) / max(u_flash[i].z, .01);
    light += u_flashColor[i] * u_flash[i].w / (1. + r * r * 5.);
  }
  if (u_snow > 0. && !image && fluid < .05) c = mix(c, vec3(.8, .86, .95), u_snow * smoothstep(.45, .8, fbm(v_home * 1.7) * .6 + n.z * .35));
  c *= 1. - u_wet * .22;
  vec3 col = c * light + emit * u_glowGain * .75 + spec * (u_sky * (shadow * .6 + .4)) * (u_ambient.b + u_sunColor.g) * .75;
  col += c * glow * u_glowGain * 1.5 * flick + pow(c, vec3(1.5)) * glow * glow * u_glowGain;
  if (u_wet > 0.) col += u_wet * .05 * pow(noise(v_home * 9.), 3.) * u_sky * shadow;

  for (int i = 0; i < 4; i++) {
    float r = length(v_home - u_ring[i].xy) - u_ring[i].z;
    col += u_ringColor[i] * u_ring[i].w * (exp(-r * r * 9.) + .4 * exp(-abs(r) * 2.2) * step(r, 0.));
  }

  // joints between pieces
  if (v_part < .5 && u_object < .5 && u_joints > 0.) {
    float w = .01 + .03 * u_joints;
    col *= mix(1., smoothstep(-.004, w, edge) * .5 + .5, min(1., u_joints * 1.4));
    vec2 out2 = normalize(v_local + 1e-4);
    col *= 1. + smoothstep(w * 2.2, w, edge) * smoothstep(0., w, edge) * u_joints * .8 * dot(normalize(mat2(v_basis) * out2), normalize(u_sun.xy));
  }
  // below the table it gets dark
  if (v_depth < -.4) col *= exp((v_depth + .4) * .55);

  float alpha = v_alpha;
  if (v_state.x > 0.) {
    float k = fbm(v_home * 3.1 + seed * 13.) * .72 + (1. - edge / .87) * .14 + .07;
    float cut = v_state.x * 1.05;
    if (k < cut) discard;
    float burn = smoothstep(.085, 0., k - cut), core = smoothstep(.025, 0., k - cut);
    col = col * (1. - burn * .8) + burn * burn * (v_state.y < 0. ? vec3(.12, .5, 1.6) : vec3(1.5, .42, .05)) + core * vec3(.9, .8, .6);  // cold magic when it is being made, fire when it goes
  }
  if (v_state.y >= 0. && v_state.y < 1.2) col = u_object > .5 ? col + exp(-v_state.y * 4.) * vec3(.3, .42, .8) : col * (1. + exp(-v_state.y * 7.) * .7);
  // strong light keeps part of its hue instead of burning to white
  float top = max(col.r, max(col.g, col.b));
  col = mix(col / (1. + max(vec3(0.), col - .75) * .55), col / max(top, .001) * min(top / (1. + max(0., top - .75) * .55), 1.), .6 * smoothstep(.75, 1.6, top));
  col = pow(max(col, 0.), vec3(1. / 2.2));
  o = vec4(col * alpha, alpha);
}`;

/** Soft shadow under a flying tile, and light rings around objects. */
export const BLOB_VS = COMMON + /* glsl */ `
layout(location=0) in vec2 a_pos;
layout(location=1) in vec4 a_blob;      // x, y, size, darkness
uniform vec4 u_view; uniform vec2 u_canvas;
out vec2 v_uv; flat out float v_k;
void main() {
  v_uv = a_pos; v_k = a_blob.w;
  vec2 px = (a_blob.xy + a_pos * a_blob.z) * u_view.x + u_view.yz;
  gl_Position = vec4(px.x / u_canvas.x * 2. - 1., 1. - px.y / u_canvas.y * 2., 0., 1.);
}`;
export const BLOB_FS = COMMON + /* glsl */ `
in vec2 v_uv; flat in float v_k; out vec4 o;
void main() { float a = smoothstep(1., .25, length(v_uv)) * v_k; o = vec4(0., 0., 0., a); }`;

/**
 * Weather and sparks. Every particle is a function of its number and the time.
 * Weather kinds: 1 rain, 2 snow, 3 embers, 4 fireflies, 5 leaves, 6 sand. Bursts: 10 dust, 11 sparks, 12 magic, 13 fire, 14 debris. 20 bird, 21 bird shadow.
 */
export const PART_VS = COMMON + /* glsl */ `
layout(location=0) in vec2 a_pos;
layout(location=1) in vec4 a_a;         // weather: number, -, -, -   burst: x, y, z, birth
layout(location=2) in vec4 a_b;         // burst: vx, vy, vz, life
layout(location=3) in vec4 a_c;         // kind, size, seed, -
uniform vec4 u_view; uniform vec2 u_canvas; uniform vec2 u_vanish; uniform vec2 u_sway; uniform float u_wind;
out vec2 v_uv; flat out float v_kind; out float v_life; flat out float v_seed;
vec2 project(vec3 W, out float w) {
  w = max(u_view.w - W.z, u_view.w * .03) / u_view.w;
  return (u_vanish + (W.xy - u_vanish) / w + u_sway * W.z) * u_view.x + u_view.yz;
}
float r(float k) { return fract(sin(a_c.z * 91.7 + k * 47.3) * 43758.5453); }
void main() {
  float kind = a_c.x, t = u_time, seed = a_c.z;
  v_uv = a_pos; v_kind = kind; v_seed = seed; v_life = 0.;
  vec3 W; vec2 stretch = vec2(1.); float size = a_c.y, rot = 0.; float w;
  vec2 area = u_bounds.zw + 2., org = u_bounds.xy - 1.;
  if (kind < 9.) {
    vec2 h = vec2(r(1.), r(2.));
    if (kind < 1.5) {                   // rain: streaks that fall away from the viewer
      float k = fract(t * (1.5 + r(3.) * .5) + r(4.));
      W = vec3(org + h * area + vec2(.25, .1) * k * u_wind * 3., mix(u_view.w * .62, 0., k));
      vec3 W2 = W + vec3(-.05 * u_wind, 0., .75);
      float w2; vec2 a = project(W, w), b = project(W2, w2);
      vec2 dir = b - a; float len = length(dir) + 1.;
      vec2 side = vec2(-dir.y, dir.x) / len * max(.012 * u_view.x / w, .7);
      vec2 px = mix(a, b, a_pos.y * .5 + .5) + side * a_pos.x;
      v_life = .55 * smoothstep(0., .1, k);
      gl_Position = vec4(px.x / u_canvas.x * 2. - 1., 1. - px.y / u_canvas.y * 2., 0., 1.);
      return;
    }
    if (kind < 2.5) {                   // snow
      float k = fract(t * (.07 + r(3.) * .05) + r(4.));
      W = vec3(org + fract(h + vec2(t * .012 * u_wind, 0.)) * area + vec2(sin(t * .8 + seed * 40.), cos(t * .6 + seed * 70.)) * .35, mix(u_view.w * .55, 0., k));
      v_life = smoothstep(0., .1, k) * smoothstep(1., .9, k) * .9;
    } else if (kind < 3.5) {            // embers
      float k = fract(t * (.10 + r(3.) * .12) + r(4.));
      W = vec3(org + h * area + vec2(sin(t * 1.3 + seed * 50.) * .3 + k * u_wind * 1.4, cos(t * 1.1 + seed * 20.) * .3), k * 3.2);
      v_life = smoothstep(0., .1, k) * (1. - k) * (.6 + .4 * sin(t * 12. + seed * 90.));
    } else if (kind < 4.5) {            // fireflies
      W = vec3(org + h * area + vec2(sin(t * .31 + seed * 50.) + sin(t * .73 + seed * 9.) * .4, cos(t * .27 + seed * 80.) + sin(t * .51 + seed * 31.) * .4) * .9, .4 + r(5.) * .5);
      v_life = pow(max(0., sin(t * (.7 + r(3.)) + seed * 60.)), 3.);
    } else if (kind < 5.5) {            // leaves
      float k = fract(t * (.05 + r(3.) * .04) + r(4.));
      W = vec3(org + fract(h + vec2(t * (.02 + .035 * u_wind), t * .012)) * area + vec2(sin(t * 1.4 + seed * 50.) * .4, cos(t * 1.1 + seed * 33.) * .3), mix(3.6, 0.05, k));
      rot = t * (1. + r(6.) * 2.) + seed * 40.; stretch = vec2(1., .35 + .6 * abs(sin(t * 2.2 + seed * 70.)));
      v_life = smoothstep(0., .1, k) * smoothstep(1., .93, k);
    } else {                            // sand
      W = vec3(org + fract(h + vec2(t * (.22 + r(3.) * .2), t * .05)) * area, r(5.) * 1.5);
      rot = .22; stretch = vec2(9., .6);
      v_life = .35 + .3 * r(7.);
    }
  } else if (kind < 19.) {
    float age = t - a_a.w, k = age / a_b.w;
    if (k < 0. || k > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    float drag = kind > 13.5 ? .4 : 2.6, grav = kind > 13.5 ? 7. : kind > 10.5 && kind < 11.5 ? 3. : -.15;
    vec3 v = a_b.xyz;
    W = a_a.xyz + v * (1. - exp(-drag * age)) / drag - vec3(0., 0., .5 * grav * age * age);
    if (kind > 13.5) W.z = max(W.z, .05);
    size *= kind < 10.5 ? 1. + k * 2.4 : 1. - k * .5;
    rot = seed * 40. + (kind > 13.5 ? age * 6. : age * .5);
    v_life = kind < 10.5 ? (1. - k) * (1. - k) * .55 : (1. - k) * (kind < 12.5 ? .65 + .35 * sin(t * 25. + seed * 99.) : 1.);
  } else {                              // birds
    float age = t - a_a.w, k = age / a_b.w;
    if (k < 0. || k > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    W = vec3(a_a.xy + a_b.xy * k + vec2(sin(age * .9 + seed * 9.), cos(age * .7 + seed * 5.)) * .5, a_a.z);
    if (kind > 20.5) W = vec3(W.xy + vec2(.9, 1.1), .1);
    rot = atan(a_b.y, a_b.x);
    v_life = kind > 20.5 ? .35 : 1.;
  }
  vec2 c = project(W, w);
  float cr = cos(rot), sr = sin(rot);
  vec2 p = mat2(cr, sr, -sr, cr) * (a_pos * stretch) * max(size * u_view.x / w, 1.1);
  vec2 px = c + p;
  gl_Position = vec4(px.x / u_canvas.x * 2. - 1., 1. - px.y / u_canvas.y * 2., 0., 1.);
}`;
export const PART_FS = COMMON + /* glsl */ `
in vec2 v_uv; flat in float v_kind; in float v_life; flat in float v_seed;
uniform vec3 u_ambient, u_sunColor;
out vec4 o;
void main() {
  float d = length(v_uv), a = 0.; vec3 c = vec3(1.); float add = 0.;
  vec3 lit = clamp(u_ambient + u_sunColor * .55, .25, 1.2);
  if (v_kind < 1.5) { a = v_life * smoothstep(1., 0., abs(v_uv.x)) * (.5 + .5 * v_uv.y) * .8; c = vec3(.72, .82, .95) * lit; }
  else if (v_kind < 2.5) { a = v_life * smoothstep(1., .25, d); c = vec3(.95, .97, 1.) * lit * 1.1; }
  else if (v_kind < 3.5) { a = v_life * (exp(-d * d * 14.) + exp(-d * d * 3.5) * .35) * smoothstep(1., .7, d); c = mix(vec3(1., .35, .06), vec3(1., .8, .3), fract(v_seed * 13.)) * 1.5; add = 1.; }
  else if (v_kind < 4.5) { a = v_life * (exp(-d * d * 30.) + exp(-d * d * 5.) * .4) * smoothstep(1., .7, d); c = vec3(.85, 1., .35) * 1.3; add = 1.; }
  else if (v_kind < 5.5) { float leaf = 1. - smoothstep(.75, .95, length(v_uv * vec2(1., 1.6 + abs(v_uv.x) * 1.4))); a = v_life * leaf; float s = fract(v_seed * 7.); c = mix(vec3(.75, .32, .08), s > .6 ? vec3(.45, .55, .15) : vec3(.86, .62, .14), fract(v_seed * 23.)) * lit * (.8 + .3 * v_uv.y); }
  else if (v_kind < 9.) { a = v_life * smoothstep(1., 0., abs(v_uv.x)) * smoothstep(1., .2, abs(v_uv.y)) * .6; c = vec3(.93, .78, .5) * lit; }
  else if (v_kind < 10.5) { a = v_life * smoothstep(1., .1, d) * (.55 + .45 * noise(v_uv * 2.3 + v_seed * 40.)); c = vec3(.72, .64, .52) * lit; }
  else if (v_kind < 11.5) { a = v_life * exp(-d * d * 9.); c = vec3(1., .75, .3) * 1.5; add = 1.; }
  else if (v_kind < 12.5) { float s = max(exp(-abs(v_uv.x) * 16.) * exp(-abs(v_uv.y) * 3.), exp(-abs(v_uv.y) * 16.) * exp(-abs(v_uv.x) * 3.)); a = v_life * (s + exp(-d * d * 22.)) * smoothstep(1., .6, d); c = mix(vec3(.45, .7, 1.), vec3(1., .85, .5), fract(v_seed * 11.)) * 1.6; add = 1.; }
  else if (v_kind < 13.5) { a = v_life * smoothstep(1., 0., d) * (.4 + .6 * noise(v_uv * 2.5 + v_seed * 30. - u_time * 2.)); c = mix(vec3(1., .22, .04), vec3(1., .8, .3), v_life * smoothstep(.8, 0., d)) * 1.4; add = .85; }
  else if (v_kind > 14.5 && v_kind < 15.5) { a = min(1., v_life * 3.) * smoothstep(1., .2, d) * .8; c = vec3(.80, .93, 1.) * lit * 1.15; }
  else if (v_kind < 14.5) { a = step(max(abs(v_uv.x), abs(v_uv.y) * 1.4), .7) * min(1., v_life * 4.); c = vec3(.3, .24, .18) * lit * (.7 + .5 * v_uv.y); }
  else {
    float flap = sin(u_time * (9. + fract(v_seed * 5.) * 4.) + v_seed * 40.);
    vec2 p = v_uv; float span = .55 + .4 * abs(flap);
    float wing = 1. - smoothstep(0., .07, abs(p.x + .05 + abs(p.y) * (.35 + .25 * flap)) - .12 * (1. - abs(p.y) / span));
    wing *= step(abs(p.y), span);
    float body = 1. - smoothstep(.0, .05, length(p * vec2(1., 3.2)) - .32);
    a = max(wing, body) * v_life;
    c = v_kind > 20.5 ? vec3(0.) : vec3(.13, .12, .13) * lit + .02;
  }
  o = vec4(c * a, a * (1. - add));
}`;

/** Fog, sandstorm haze and the vignette, over the board only. */
export const HAZE_FS = COMMON + /* glsl */ `
in vec2 v_uv;
uniform vec4 u_view; uniform vec2 u_canvas; uniform sampler2D u_height;
uniform vec4 u_haze;                    // colour, amount
uniform float u_speed;
out vec4 o;
void main() {
  vec2 px = vec2(v_uv.x, 1. - v_uv.y) * u_canvas;
  vec2 p = (px - u_view.yz) / u_view.x;
  vec2 b = (p - u_bounds.xy) / u_bounds.zw;
  float there = smoothstep(.02, .2, texture(u_height, b).r) * step(0., min(min(b.x, b.y), min(1. - b.x, 1. - b.y)));
  float t = u_time * u_speed;
  float f = fbm(p * .32 + vec2(t * .12, t * .04)) * .6 + fbm(p * .75 - vec2(t * .16, -t * .05)) * .4;
  float a = smoothstep(.33, .72, f) * u_haze.a * there;
  o = vec4(u_haze.rgb * a, a);
}`;

/** Lightning bolts: glowing line segments. */
export const LINE_VS = COMMON + /* glsl */ `
layout(location=0) in vec2 a_pos;
layout(location=1) in vec4 a_seg;       // x0, y0, x1, y1 in px
layout(location=2) in vec2 a_look;      // width px, power
uniform vec2 u_canvas;
out vec2 v_uv; flat out float v_k;
void main() {
  vec2 d = a_seg.zw - a_seg.xy; float l = max(length(d), .001); vec2 u = d / l, s = vec2(-u.y, u.x);
  vec2 px = mix(a_seg.xy - u * a_look.x * .3, a_seg.zw + u * a_look.x * .3, a_pos.y * .5 + .5) + s * a_pos.x * a_look.x;
  v_uv = a_pos; v_k = a_look.y;
  gl_Position = vec4(px.x / u_canvas.x * 2. - 1., 1. - px.y / u_canvas.y * 2., 0., 1.);
}`;
export const LINE_FS = COMMON + /* glsl */ `
in vec2 v_uv; flat in float v_k; out vec4 o;
void main() {
  float x = abs(v_uv.x);
  vec3 c = vec3(1.) * smoothstep(.16, .04, x) + vec3(.45, .6, 1.) * exp(-x * x * 9.) * .75;
  o = vec4(c * v_k, 0.);
}`;
