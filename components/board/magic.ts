/** GLSL of the big effects: volumes of fire, water and light over the board. Same units as shaders.ts. */
import { COMMON } from './shaders';

/** Fire, water, ice and poison on the ground: soft blobs, one channel each, merged with MAX. */
export const ZONE_VS = COMMON + /* glsl */ `
layout(location=0) in vec2 a_pos;
layout(location=1) in vec4 a_blob;      // x, y, size, -
layout(location=2) in vec4 a_what;      // fire, water, ice, poison
uniform vec4 u_zoneRect;
out vec2 v_uv; flat out vec4 v_what;
void main() {
  v_uv = a_pos; v_what = a_what;
  gl_Position = vec4((a_blob.xy + a_pos * a_blob.z - u_zoneRect.xy) / u_zoneRect.zw * 2. - 1., 0., 1.);
}`;
export const ZONE_FS = COMMON + /* glsl */ `
in vec2 v_uv; flat in vec4 v_what; out vec4 o;
void main() { float d = length(v_uv); o = v_what * vec4(smoothstep(1., .5, d), smoothstep(1., .1, d), smoothstep(1., .4, d), smoothstep(1., .3, d)); }`;

const VOLUME = COMMON + /* glsl */ `
in vec2 v_uv;
uniform vec4 u_view; uniform vec2 u_canvas, u_vanish, u_sway;
uniform sampler2D u_zone; uniform vec4 u_zoneRect;
out vec4 o;
vec2 S;                                 // this pixel on the table
vec2 at(float z) { return u_vanish + (S - u_sway * z - u_vanish) * (1. - z / u_view.w); }  // ... and z above it
vec4 zoneAt(vec2 p) { return texture(u_zone, (p - u_zoneRect.xy) / u_zoneRect.zw); }
float noise3(vec3 p) { float k = floor(p.z), f = fract(p.z); f = f * f * (3. - 2. * f); return mix(noise(p.xy + k * 17.17), noise(p.xy + (k + 1.) * 17.17), f); }
float rough(vec3 p) { return noise3(p) * .62 + noise3(p * 2.1 + 5.) * .38; }
vec3 fire(float k) { return mix(mix(vec3(.55, .03, 0.), vec3(1.5, .38, .03), smoothstep(.05, .45, k)), vec3(1.9, 1.35, .55), smoothstep(.45, 1., k)); }
void locate() { S = (vec2(v_uv.x, 1. - v_uv.y) * u_canvas - u_view.yz) / u_view.x; }
`;

/** Flames and fumes standing on the zones, and water running over the border of the board. */
export const GROUND_FS = VOLUME + /* glsl */ `
uniform sampler2D u_height; uniform float u_wind;
void main() {
  locate();
  vec4 low = zoneAt(S), high = zoneAt(at(1.2));
  vec4 any = max(low, high);
  if (max(any.r, max(any.g, any.a)) < .03) discard;
  float t = u_time, j = hash1(gl_FragCoord.xy);
  vec3 c = vec3(0.); float a = 0.;
  if (max(any.r, any.a) > .03) {
    for (int i = 11; i >= 0; i--) {      // from the viewer down to the ground
      float z = (float(i) + j) / 12. * 1.5;
      vec2 p = at(z) - vec2(1., .35) * u_wind * z * z * .35;
      vec4 m = zoneAt(p + (noise(p * 1.7) - .5) * .5);
      if (m.r > .02) {
        float n = rough(vec3(p * 2.1 + vec2(0., t * .3), z * 1.5 - t * 2.4)), patchy = noise(p * .9 + vec2(t * .22, -t * .16));
        float body = m.r * (n * 1.5 + patchy * .55) - .86 - z * .34;
        float k = smoothstep(0., .5, body);
        c += (1. - a) * fire(k * (.95 - z * .28)) * k * .27;
        a += (1. - a) * k * .12;
        float smoke = smoothstep(.5, .85, rough(vec3(p * 1.2, z - t * .8))) * smoothstep(.7, 1.4, z) * m.r * .13;
        c += (1. - a) * vec3(.05, .04, .04) * smoke; a += (1. - a) * smoke;
      }
      if (m.a > .02) {
        float n = rough(vec3(p * 1.25 + t * .08, z * .9 - t * .35));
        float k = smoothstep(.45, .8, n + m.a * .25 - z * .22) * m.a * .17;
        c += (1. - a) * mix(vec3(.05, .22, .03), vec3(.42, .85, .10), n) * k; a += (1. - a) * k;
      }
    }
    if (any.a > .02) { vec2 g = floor(S * 5.); float b = hash1(g), q = fract(t * (.3 + b * .4) + b * 7.); float d = length(fract(S * 5.) - .5); c += vec3(.5, 1., .2) * smoothstep(.05, 0., abs(d - q * .32)) * (1. - q) * step(.8, b) * low.a * .7; }
  }
  if (any.g > .03) {                      // over the border it falls into the dark
    vec2 b = (S - u_bounds.xy) / u_bounds.zw;
    float board = texture(u_height, clamp(b, 0., 1.)).r * step(0., min(min(b.x, b.y), min(1. - b.x, 1. - b.y)));
    if (board < .02) {
      float e = .12;
      vec2 out_ = vec2(zoneAt(S - vec2(e, 0.)).g - zoneAt(S + vec2(e, 0.)).g, zoneAt(S - vec2(0., e)).g - zoneAt(S + vec2(0., e)).g);
      out_ = normalize(out_ + 1e-5);
      float along = dot(S, vec2(-out_.y, out_.x)), down = dot(S, out_);
      float k = smoothstep(.02, .5, low.g);
      float strands = noise(vec2(along * 9., down * 1.6 - t * 4.2)) * .6 + noise(vec2(along * 21., down * 3. - t * 6.5)) * .4;
      float w = k * smoothstep(.22, .75, strands + k * .35);
      c = mix(c, mix(vec3(.02, .13, .22), vec3(.75, .92, 1.), smoothstep(.45, .85, strands)) * (.25 + k), w); a = max(a, w * .95);
    }
  }
  o = vec4(c, min(a, 1.));
}`;

/** One big effect. Kinds: 1 fire column, 2 tornado, 3 ray, 4 waterfall, 5 black hole, 6 supernova, 7 summoning circle, 8 fissure, 9 dragon, 10 dome, 11 ice nova. */
export const FX_FS = VOLUME + /* glsl */ `
uniform int u_kind;
uniform vec4 u_fx;                      // x, y, reach, strength
uniform vec4 u_life;                    // seconds, duration, seed, -
uniform vec4 u_way;                     // direction x, y; position along it, half length
float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }
float line(float d, float w) { return smoothstep(w, w * .3, abs(d)) + exp(-abs(d) / w * .55) * .28; }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

/** Rings, a star and invented letters. */
float circle(vec2 p, float R, float turn, float sides, float seed) {
  float r = length(p) / R;
  if (r > 1.25) return 0.;
  float w = .021, g = line(r - .98, w) + line(r - .92, w * .6) + line(r - .70, w * .8) + line(r - .30, w * .7);
  vec2 q = rot(turn) * p / R;
  float a = atan(q.y, q.x), sector = 6.2832 / sides;
  for (float i = 0.; i < 2.; i++) {      // two crossed polygons
    float b = mod(a + i * sector * .5 + sector, 2. * sector) - sector;
    g += line(r * cos(b) - .70 * cos(sector), w * .8) * step(r, .71);
  }
  float n = 26., cell = floor((a + 3.1416) / 6.2832 * n), f = fract((a + 3.1416) / 6.2832 * n) - .5;
  vec2 u = vec2(f * .62, (r - .81) / .16);
  for (float i = 0.; i < 3.; i++) {
    vec2 h = vec2(hash1(vec2(cell, i + seed)), hash1(vec2(cell + 31., i + seed))), k = vec2(hash1(vec2(cell + 7., i * 3. + seed)), hash1(vec2(cell + 3., i * 5. + seed)));
    g += smoothstep(.10, .03, sdSeg(u, (floor(h * 3.) - 1.) * vec2(.16, .36), (floor(k * 3.) - 1.) * vec2(.16, .36))) * .8;
  }
  return g;
}
float wings(vec2 p, float flap) {        // dragon from above, looking at +x; negative inside
  p.y = abs(p.y);
  float x = p.x, y = p.y;
  float body = length(vec2(x * .42, y)) - .19 * (1. - .35 * x);
  float neck = sdSeg(p, vec2(.35, 0.), vec2(1.12, 0.)) - .10, head = length((p - vec2(1.2, 0.)) * vec2(.62, 1.)) - .115;
  float horn = sdSeg(p, vec2(1.1, .07), vec2(.92, .2)) - .025;
  float tail = sdSeg(p, vec2(-.3, 0.), vec2(-1.7, 0.)) - .11 * clamp((x + 1.75) / 1.45, 0., 1.), fin = max(abs(x + 1.72) + y * 1.2 - .17, 0.) - .01;
  float span = 2.35 * (.72 + .28 * flap), v = y / span;
  float lead = .30 + .42 * sin(v * 2.7) - .98 * v * v, ribs = abs(sin(v * 3.1416 * 3.));
  float trail = -.42 - .16 * v + .30 * ribs * (1. - v * .7) + .02 * v * v;
  float wing = max(max(x - lead, trail - x), y - span);
  return min(min(min(body, neck), min(head, horn)), min(min(tail, fin), wing));
}

void main() {
  locate();
  float t = u_life.x, D = u_life.y, seed = u_life.z, k = .55 + u_fx.w * .75, R = u_fx.z, j = hash1(gl_FragCoord.xy + fract(u_time) * 61.);
  vec2 C = u_fx.xy;
  vec3 c = vec3(0.); float a = 0.;
  float in_ = smoothstep(0., .6, t), out_ = 1. - smoothstep(D - 1.1, D, t), on = in_ * out_;
  float ground = length(S - C), roof = min(1., u_view.w * .058);   // seen from close, the columns are shorter

  if (u_kind == 1) {
    float H = 9.5 * roof * smoothstep(0., .45, t), wide = R * .62 * (.55 + .45 * out_) * (.8 + k * .3);
    for (int i = 27; i >= 0; i--) {
      float z = (float(i) + j) / 28. * H;
      vec2 q = at(z) - C;
      q += vec2(sin(z * .8 - t * 3.), cos(z * .7 - t * 2.4)) * .10 * z * .4;
      float rad = wide * (.62 + .10 * z * .4 + 1.0 * exp(-z * 2.4)), r = length(q) / rad;
      if (r > 1.6) continue;
      vec2 s = rot(z * .9 - t * 3.2) * q / rad;
      float n = rough(vec3(s * 1.7, z * .8 - t * 6.));
      float d = smoothstep(.95, .15, r + (.5 - n) * 1.25) * on;
      float e = d * .16 * (1. - z / 9.5 * .55);
      c += (1. - a) * fire(d * 1.1 - z * .045 + .1) * e * 1.5; a += (1. - a) * e * .55;
    }
    float ring = ground - t * 3.2; c += vec3(1.3, .5, .1) * exp(-ring * ring * 14.) * exp(-t * 1.5);
  } else if (u_kind == 2) {
    for (int i = 27; i >= 0; i--) {
      float z = (float(i) + j) / 28. * 8.5 * roof;
      vec2 q = at(z) - C - vec2(sin(z * .75 - t * 2.6), cos(z * .6 - t * 2.1)) * (.10 + z * .055);
      float rad = (.26 + z * .20 + .75 * exp(-z * 3.)) * (.6 + k * .4), r = length(q) / rad;
      if (r > 1.5) continue;
      float ang = atan(q.y, q.x) + t * 6.5 - z * 1.25 - r * 1.9;
      float n = noise(vec2(cos(ang), sin(ang)) * 2.4 + z * .5) * .6 + noise(vec2(cos(ang), sin(ang)) * 6. + z * .9) * .4;
      float wall = smoothstep(1.35, .85, r + (.5 - n) * .55) * smoothstep(.15, .85, r + .18);
      float e = wall * (.05 + smoothstep(.3, .75, n) * .34) * on;
      vec3 dust = mix(vec3(.17, .14, .12), vec3(.72, .66, .58), smoothstep(.3, .8, n) * (.45 + z * .06));
      c += (1. - a) * dust * e; a += (1. - a) * e;
    }
  } else if (u_kind == 3) {
    float wide = R * .62 * smoothstep(0., .35, t) * (.35 + .65 * out_);
    for (int i = 19; i >= 0; i--) {
      float z = (float(i) + j) / 20. * 10. * roof;
      vec2 q = at(z) - C; float r = length(q) / wide;
      if (r > 1.7) continue;
      float shaft = .55 + .75 * noise(vec2(atan(q.y, q.x) * 3.5 + t * .35, z * .08 + seed));
      float e = (exp(-r * r * 2.2) * .085 * shaft + exp(-r * r * 26.) * .10) * on;
      c += mix(vec3(1.4, .95, .35), vec3(1.5, 1.4, 1.1), exp(-r * r * 9.)) * e * k;
    }
    vec2 q = S - C; float r = length(q) / wide;
    float halo = line(r - 1.02, .035) + line(r - 1.16, .018) * .6, ticks = step(.55, fract(atan(q.y, q.x) * 24. / 6.2832 + t * .15)) * smoothstep(.05, 0., abs(r - 1.09));
    c += vec3(1.3, .95, .4) * (halo * .55 + ticks * .5) * on;
    a = min(.5, max(c.r, c.b) * .3);
  } else if (u_kind == 4) {
    float top = 10. * roof, front = top - t * 16.;   // the water comes down from the ceiling
    float wide = (.62 + R * .10) * (.7 + k * .35), stop_ = top * smoothstep(D - 1.5, D - .5, t);
    for (int i = 23; i >= 0; i--) {
      float z = (float(i) + j) / 24. * top;
      if (z < front || z > top - stop_) continue;
      vec2 q = at(z) - C; float r = length(q) / (wide * (1. + .5 * exp(-z * 1.8)));
      if (r > 1.35) continue;
      vec2 rim = normalize(q + 1e-4);
      float n = noise3(vec3(rim * 2.6 + q * 2.4 + seed, z * .7 + t * 8.)) * .55 + noise3(vec3(rim * 5.5 + q * 5., z * 1.3 + t * 12.)) * .45;
      float e = smoothstep(1.2, .7, r + (.5 - n) * .9) * (.05 + smoothstep(.35, .7, n) * .30) * (1. - .6 * z / top);
      vec3 w = mix(vec3(.05, .27, .42), vec3(.88, .97, 1.05), smoothstep(.38, .8, n));
      c += (1. - a) * w * e; a += (1. - a) * e;
    }
    float land = smoothstep(.5, .9, t) * (1. - smoothstep(D - .9, D - .2, t));
    vec2 g = S - C; float boil = rough(vec3(g * 3.4 - normalize(g + 1e-4) * t * 3.2, t * 1.6));
    float spray = smoothstep(wide * 3.1, wide * .6, ground + (.5 - boil) * 2.4) * land;
    float rings = smoothstep(.75, 1., sin(ground * 5. - t * 11. + boil * 3.)) * smoothstep(R + 1.5, wide, ground) * land * .35;
    spray = clamp(spray * (.55 + boil * .7) + rings, 0., 1.);
    c += (1. - a) * vec3(.85, .94, 1.) * spray; a += (1. - a) * spray;
  } else if (u_kind == 5) {
    float size = (.42 + R * .12) * smoothstep(0., 1.3, t) * (1. - smoothstep(D - 2.1, D - 1.7, t));
    size *= 1. + .03 * sin(t * 13.);
    vec2 q = at(1.) - C; float r = length(q) / max(size, .001), ang = atan(q.y, q.x);
    if (size > .01 && r < 9.) {
      float n = 0.;                       // inner rings turn faster; two copies take turns so that they never wind up
      for (int i = 0; i < 2; i++) {
        float ph = fract(t * .3 + float(i) * .5), s = ang + 5.5 / (r + .4) + t * 1.6 + (ph - .5) * 11. / (1. + r * .55);
        vec2 e = vec2(cos(s), sin(s)); n += (noise(e * 2.3 + r * 1.5 + float(i) * 9.) * .6 + noise(e * 5.5 + r * 3.4) * .4) * (1. - abs(ph * 2. - 1.));
      }
      float disc = smoothstep(1.15, 1.55, r) * exp(-(r - 1.3) * .62) * smoothstep(.22, .72, n + .18);
      float beam = 1. + .65 * sin(ang + .7);       // one side comes towards us
      vec3 hot = mix(vec3(1.5, .42, .07), vec3(1.6, 1.35, 1.05), exp(-(r - 1.2) * 1.5)); hot = mix(hot, vec3(.45, .25, 1.4), smoothstep(2.4, 6., r));
      c = hot * disc * beam * 1.6; a = min(1., disc * 1.1);
      float dark = smoothstep(5.5, 1., r) * .55; c *= 1.; a = max(a, dark);
      c += vec3(1.7, 1.25, .8) * exp(-abs(r - 1.13) * 17.) * (1.1 + .5 * beam);
      float hole = smoothstep(1.09, 1.03, r); c *= 1. - hole; a = max(a, hole);
    }
    float u = t - (D - 1.75);
    if (u > 0.) { float g = length(S - C); c += vec3(.8, .75, 1.5) * (exp(-g * g * 1.2) * exp(-u * 5.) * 3. + exp(-pow(g - u * 9., 2.) * 3.) * exp(-u * 2.2) * 1.2); }
  } else if (u_kind == 6) {
    float B = 1.9, u = t - B;
    vec2 q = at(2.2) - C; float r = length(q), ang = atan(q.y, q.x);
    if (u < 0.) {
      float g = t / B, core = .10 + g * g * .42; core *= 1. + .08 * sin(t * 40.) * g;
      float rays = pow(noise(vec2(ang * 5., t * 2.)), 3.) * 1.6 + pow(noise(vec2(ang * 11. + 4., -t * 3.)), 4.) * 1.5;
      c = vec3(.75, .85, 1.7) * exp(-pow(r / core, 2.)) * 3. + vec3(.35, .5, 1.5) * exp(-r / core * .9) * (.6 + rays) * g;
      float pull = fract(-t * 1.3) * 4.; c += vec3(.4, .55, 1.4) * exp(-pow(r - pull, 2.) * 16.) * (1. - pull / 4.) * .7 * g;
      a = min(1., c.b * .4);
    } else {
      float shell = 6.5 * (1. - exp(-u * .75)) * (.75 + k * .3), life = exp(-u * .75) * (1. - smoothstep(D - B - 1., D - B, u));
      vec2 w = q / max(shell, .05);
      float f = abs(rough(vec3(w * 3.4 + seed, u * .35)) - .5) * 2., n = rough(vec3(w * 1.7 + 9., u * .25));
      float veil = pow(1. - f, 5.) * smoothstep(1.12, .8, length(w) + (n - .5) * .35), rim = exp(-pow((length(w) - .93 - (n - .5) * .22) * 7., 2.));
      vec3 hue = mix(vec3(1.5, .28, .55), vec3(.18, .75, 1.5), smoothstep(.3, .7, n)); hue = mix(hue, vec3(1.6, 1.1, .5), smoothstep(.6, .0, length(w)) * .7);
      c = hue * (veil * 1.5 + rim * 1.3) * life * 1.6;
      c += vec3(1.5, 1.4, 1.6) * exp(-r * r / (.3 + u * 1.5)) * exp(-u * 1.8) * 4.;
      c += vec3(1.2, 1.15, 1.4) * exp(-u * 6.) * 1.6 * exp(-r * .06);
      c += vec3(1.1, .95, 1.5) * exp(-pow(ground - u * 11., 2.) * 1.6) * exp(-u * 1.5) * .8;
      a = min(1., max(c.r, c.b) * .45);
    }
  } else if (u_kind == 7) {
    float draw_ = smoothstep(0., 1.4, t), burst = exp(-pow((t - (D - 1.1)) * 3., 2.));
    vec3 hue = mix(vec3(.55, .22, 1.5), vec3(.25, .85, 1.6), .5 + .5 * sin(seed * 9.));
    vec2 q = S - C; float ang = (atan(q.y, q.x) + 3.1416) / 6.2832;
    float traced = smoothstep(0., .06, draw_ * 1.1 - ang);
    c += hue * circle(q, R, t * .35, 6., seed) * traced * (1.5 + burst);
    float up = smoothstep(1.2, 2.2, t);
    c += hue.zxy * vec3(.9, .8, .7) * circle(at(1.1 * up) - C, R * .66, -t * .8, 3., seed + 3.) * up * .75;
    c += hue * circle(at(2.3 * up) - C, R * .38, t * 1.5, 5., seed + 8.) * up * .7;
    for (int i = 0; i < 9; i++) {          // a curtain of light
      float z = (float(i) + j) / 9. * 3.2 * up; vec2 w = at(z) - C; float r = length(w) / R;
      c += hue * exp(-pow((r - .95) * 15., 2.)) * (1. - float(i) / 9.) * noise(vec2(atan(w.y, w.x) * 9., z - t * 1.5)) * .22 * up;
    }
    c += hue * smoothstep(R, 0., ground) * (.10 * up + burst * .9);
    c *= out_; a = min(.7, max(c.r, c.b) * .35);
  } else if (u_kind == 8) {
    vec2 q = S - C; float r = length(q), ang = atan(q.y, q.x), reach = (R + 1.) * smoothstep(0., 1.1, t), close = 1. - smoothstep(D - 1.4, D - .2, t);
    float best = 1e3, n = 5.;
    float bend = (noise(q * 1.6 + seed) - .5) * 1.1 / (r * .5 + .7) + (noise(q * 4.5) - .5) * .22 / (r * .4 + .4);
    float sec = 6.2832 / n, id = floor((ang + bend + seed) / sec), f = (fract((ang + bend + seed) / sec) - .5) * sec;
    float far = reach * (.6 + .6 * hash1(vec2(mod(id, n), seed)));
    float width = .21 * k * clamp(1. - r / far, 0., 1.) * close, d = abs(f) * r;
    float twig = abs(fract((r + noise(q * 3.) * .6) * .9 + id * .37) - .5) * 1.1 + max(0., d - .75) ;
    d = min(d, twig + width * .55 + .02);
    float gap = smoothstep(width, width * .72, d) * step(.002, width);
    float heat = rough(vec3(q * 3.2, t * .6));
    c = fire(.25 + heat * .9) * gap * (.35 + .95 * smoothstep(width, 0., d)); a = gap;
    float lip = smoothstep(width * 1.9 + .03, width, d) * (1. - gap) * step(.002, width); a = max(a, lip * .55);
    float glow = exp(-max(d - width, 0.) * 5.) * step(.002, width) * smoothstep(far, far * .6, r); c += vec3(1.2, .34, .05) * glow * .55 * (.8 + .2 * sin(t * 9.));
    for (int i = 1; i < 6; i++) { float z = float(i) * .28; vec2 w = at(z) - C; float g = smoothstep(.62, .9, noise3(vec3(w * 3., z * 2. - t * 2.))) * exp(-abs(f) * r * 4.) * smoothstep(far, 0., r); c += vec3(1.3, .5, .1) * g * .22 * close; }
  } else if (u_kind == 9) {
    vec2 dir = u_way.xy, pos = C + dir * u_way.z;
    mat2 to = mat2(dir.x, -dir.y, dir.y, dir.x);
    float size = 1.55 + k * .35, flap = sin(t * 4.2);
    vec2 sh = to * (S - pos - vec2(.9, 1.2)) / size, me = to * (at(3.6) - pos) / size;
    a = smoothstep(.16, -.14, wings(sh, flap)) * .55;                       // its shadow
    float d = wings(me, flap), px = 2.2 / (u_view.x * size);
    float body = smoothstep(px, -px, d);
    vec2 arm = vec2(me.x - .42, abs(me.y) - .12); float fan = atan(arm.y, -arm.x);
    float rib = smoothstep(.10, .0, abs(sin(fan * 5.5)) * length(arm)) * step(.2, abs(me.y)), scale_ = fbm(me * 7.);
    float spine = exp(-abs(me.y) * 16.);
    vec3 skin = mix(vec3(.20, .035, .025), vec3(.42, .10, .05), scale_ * .7 + rib * .5) * (.75 + .55 * flap * sign(.5 - abs(me.y)) * .4 + .5 * smoothstep(-.5, .4, me.x)) + vec3(.35, .16, .06) * spine * (.5 + .5 * sin(me.x * 40.));
    c = c * (1. - body) + skin * body; a = mix(a, 1., body);
    vec2 m = to * (S - pos); float mouth = 1.25 * size;                    // breath, down to the ground ahead
    for (int i = 9; i >= 0; i--) {
      float h = (float(i) + j) / 10., z = 3.4 * h; vec2 w = to * (at(z) - pos);
      float ahead = mix(4.6, mouth, h), wide = mix(1.0, .10, h);
      vec2 v = (w - vec2(ahead, 0.)) / vec2(wide * 1.5, wide);
      float n = rough(vec3(w * 2.2 - vec2(t * 9., 0.), z + t * 2.));
      float g = smoothstep(1.05, .1, length(v) + (.5 - n) * 1.2);
      c += (1. - a * .3) * fire(g * 1.05) * g * .30; a = max(a, g * .25);
    }
  } else if (u_kind == 10) {
    float r = ground / R, grow = smoothstep(0., .7, t); r /= max(grow, .01);
    if (r < 1.15) {
      float z = R * .8 * sqrt(max(0., 1. - r * r)); vec2 q = (S - C) * (1. + .22 * (1. - r));
      vec2 g = q * 2.1; vec2 h1 = mod(g, vec2(1., 1.732)) - vec2(.5, .866), h2 = mod(g - vec2(.5, .866), vec2(1., 1.732)) - vec2(.5, .866);
      vec2 h = dot(h1, h1) < dot(h2, h2) ? h1 : h2; vec2 cell = g - h; h = abs(h);
      float hex = .5 - max(h.x, h.x * .5 + h.y * .866), net = smoothstep(.06, .0, hex);
      float fres = pow(clamp(r, 0., 1.), 4.), wave = exp(-pow((r - fract(t * .45) * 1.2) * 7., 2.));
      vec3 hue = vec3(.25, .7, 1.5); float lit = pow(hash1(cell + floor(t * 3.)), 12.);
      c = hue * (fres * .75 + net * (.14 + wave * .9 + fres * .5) + lit * .55 + line(r - 1., .018) * 1.1 + .05) * step(r, 1.03);
      c += vec3(1.) * exp(-length((S - C) / R + vec2(.38, .42)) * 9.) * .7; c *= on; a = min(.6, c.b * .3);
    }
  } else if (u_kind == 11) {
    vec2 q = S - C; float r = length(q), ang = atan(q.y, q.x), reach = (R + .4) * (1. - exp(-t * 3.4));
    float n = 19., id = floor(ang / 6.2832 * n), f = (fract(ang / 6.2832 * n) - .5) * 6.2832 / n;
    float len = reach * (.55 + .5 * hash1(vec2(id, seed))), w = (.16 + .2 * hash1(vec2(id, seed + 4.))) * (1. - r / max(len, .01)), d = abs(f) * r;
    float melt = 1. - smoothstep(D - 1.8, D - .5, t), shard = smoothstep(w, w * .6, d) * step(r, len) * step(.25, r) * melt;
    vec3 ice = mix(vec3(.22, .55, .85), vec3(.92, 1., 1.1), smoothstep(0., w, f * r + w * .3)); 
    c = ice * shard * .8; a = shard * .72;
    float ring = r - t * 6.; c += vec3(.55, .85, 1.4) * exp(-ring * ring * 5.) * exp(-t * 1.8) * 1.4;
    vec2 g = floor(q * 9.); float s = hash1(g + 3.); c += vec3(.8, .95, 1.2) * step(.965, s) * pow(max(0., sin(t * 3. + s * 900.)), 6.) * smoothstep(.45, .1, length(fract(q * 9.) - .5)) * smoothstep(reach, reach * .7, r) * melt;
    float mist = smoothstep(.5, .85, rough(vec3(q * 1.1, t * .35))) * smoothstep(reach * 1.1, reach * .4, r) * .28 * melt; c += vec3(.75, .88, 1.) * mist; a = max(a, mist);
  }
  o = vec4(max(c, 0.), clamp(a, 0., 1.));
}`;

/** Bends the finished picture: gravity, blast waves and hot air. */
export const WARP_FS = VOLUME + /* glsl */ `
uniform sampler2D u_scene;
uniform vec4 u_warp[4];                 // x, y, size, power
uniform float u_warpKind[4];            // 1 gravity, 2 blast wave
void main() {
  locate();
  vec2 shift = vec2(0.);                  // in units
  for (int i = 0; i < 4; i++) {
    if (u_warpKind[i] < .5) continue;
    vec2 q = S - u_warp[i].xy; float r = length(q) + 1e-4, s = u_warp[i].z, p = u_warp[i].w;
    if (u_warpKind[i] < 1.5) { float g = p * s * s / (r * r + s * s * .35) * exp(-r / (s * 7.)); shift += (vec2(-q.y, q.x) * .9 + q * .75) * g; }
    else { float w = r - s; shift += q / r * p * exp(-w * w * 2.2) * sin(w * 2.); }
  }
  float hot = zoneAt(S).r;
  shift += (vec2(noise(S * 5. + vec2(0., u_time * 3.)), noise(S * 5. + vec2(9., u_time * 3.4))) - .5) * hot * .055;
  vec2 px = (S + shift) * u_view.x + u_view.yz;
  o = texture(u_scene, clamp(vec2(px.x, u_canvas.y - px.y) / u_canvas, 0., 1.));
}`;
