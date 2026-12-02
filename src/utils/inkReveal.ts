// A reusable, deterministic ink matte. R = charcoal coverage, G = ink arrival,
// B = paper grain. The GPU only blends two textures while the reveal runs.
const WIDTH = 900;
const HEIGHT = 600;
let cachedMatte: Uint8Array | undefined;

function hash(x: number, y: number) {
  let value = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}
function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function getInkMatte() {
  if (cachedMatte) return { pixels: cachedMatte, width: WIDTH, height: HEIGHT };
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
  // Separate impacts, rather than a single circular wipe. The first blooms
  // follow the reference's upper-centre → sides → foreground progression.
  const impacts = [
    [.61, .24, .19, .04], [.30, .31, .16, .15], [.77, .47, .16, .25],
    [.48, .56, .18, .34], [.14, .52, .15, .44], [.91, .17, .17, .49],
    [.21, .10, .17, .55], [.70, .80, .18, .61], [.32, .85, .19, .68],
    [.94, .74, .18, .73], [.03, .12, .17, .78], [.05, .91, .17, .83],
  ];
  const droplets = Array.from({ length: 230 }, (_, index) => {
    const parent = impacts[index % impacts.length];
    const angle = hash(index, 19) * Math.PI * 2;
    const reach = .08 + hash(index, 30) * .19;
    return [parent[0] + Math.cos(angle) * reach,
      parent[1] + Math.sin(angle) * reach * 1.5,
      .0015 + Math.pow(hash(index, 44), 3) * .012,
      parent[3] + hash(index, 51) * .12];
  });
  // Rasterize satellite drops once instead of testing all 230 at every pixel.
  const spray = new Float32Array(WIDTH * HEIGHT).fill(2);
  for (const [cx, cy, radius, arrival] of droplets) {
    const rx = radius * WIDTH, ry = radius * HEIGHT * 1.5;
    const px = cx * WIDTH, py = cy * HEIGHT;
    for (let y = Math.max(0, Math.floor(py - ry)); y <= Math.min(HEIGHT - 1, py + ry); y++) {
      for (let x = Math.max(0, Math.floor(px - rx)); x <= Math.min(WIDTH - 1, px + rx); x++) {
        const distance = Math.hypot((x - px) / rx, (y - py) / ry);
        if (distance <= 1) spray[y * WIDTH + x] = Math.min(spray[y * WIDTH + x], arrival + distance * .045);
      }
    }
  }
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const u = x / WIDTH, v = y / HEIGHT;
      const broad = noise(u * 13, v * 13);
      const medium = noise(u * 47 + 27, v * 47);
      const fine = noise(u * 260, v * 260);
      // Diagonal dry-brush fibres break up both the charcoal and ink edges.
      const fibres = noise(u * 420 + v * 270, v * 16);
      const ragged = (broad - .5) * .40 + (medium - .5) * .23 + (fine - .5) * .09;
      let arrival = 2;
      for (const [cx, cy, radius, start] of impacts) {
        const distance = Math.hypot(u - cx, (v - cy) / 1.5) / radius;
        arrival = Math.min(arrival, start + Math.max(0, distance + ragged * 2.8) * .34);
      }
      arrival = Math.min(arrival + Math.max(0, fibres - .64) * .24, spray[y * WIDTH + x]);
      const oval = Math.hypot((u - .51) / .53, (v - .46) / .47);
      const brush = clamp((1.0 - oval + ragged * 1.1) * 5);
      const dry = clamp((fibres - .23) * 3.8) * clamp((fine - .14) * 5);
      // Typed-array texture rows are stored bottom-up, matching the photo UVs.
      const offset = ((HEIGHT - y - 1) * WIDTH + x) * 4;
      pixels[offset] = Math.round(brush * dry * 255);
      pixels[offset + 1] = Math.round(clamp(arrival) * 255);
      pixels[offset + 2] = Math.round(fine * 255);
      pixels[offset + 3] = 255;
    }
  }
  cachedMatte = pixels;
  return { pixels, width: WIDTH, height: HEIGHT };
}

export const INK_VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

export const INK_FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D u_photo;
uniform sampler2D u_matte;
uniform float u_progress;
uniform float u_aspect;
varying vec2 v_uv;
void main() {
  vec2 uv = v_uv;
  if (u_aspect > 1.5) uv.y = (uv.y - 0.5) * 1.5 / u_aspect + 0.5;
  else uv.x = (uv.x - 0.5) * u_aspect / 1.5 + 0.5;
  vec3 photo = texture2D(u_photo, uv).rgb;
  vec3 matte = texture2D(u_matte, uv).rgb;
  float luminance = dot(photo, vec3(0.299, 0.587, 0.114));
  float charcoal = clamp((luminance - 0.12) * 1.3, 0.0, 1.0);
  float brush = max(matte.r, smoothstep(matte.g - 0.20, matte.g - 0.08, u_progress));
  // Unpainted pixels remain transparent: the actual page is the paper.
  vec3 sketch = vec3(charcoal);
  float wash = smoothstep(matte.g - 0.045, matte.g + 0.035, u_progress);
  float pigment = smoothstep(matte.g - 0.012, matte.g + 0.022, u_progress);
  vec3 watercolour = mix(vec3(luminance), photo, 0.48);
  vec3 revealed = mix(mix(sketch, watercolour, wash), photo, pigment);
  // The final frame is exactly the supplied photograph, including pale areas.
  revealed = mix(revealed, photo, smoothstep(1.02, 1.10, u_progress));
  float emergence = smoothstep(-0.06, 0.16, u_progress);
  float inkAlpha = max(brush * emergence, pigment);
  inkAlpha = mix(inkAlpha, 1.0, smoothstep(1.02, 1.10, u_progress));
  gl_FragColor = vec4(revealed, inkAlpha);
}`;
