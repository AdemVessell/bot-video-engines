/* The last pass: one WebGL fragment shader over the painted frame. Each style picks
 * its own finish (grain, vignette, chroma split, grade, CRT barrel / scanlines /
 * palette quantise, rolling hum, tear, power on/off). Parameters per frame. */
const VS = `attribute vec2 p; varying vec2 uv; void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;
const FS = `precision highp float;
varying vec2 uv;
uniform sampler2D src; uniform vec2 res; uniform float time, frame;
uniform float grain, vignette, chroma, barrel, scan, scanAmt, quant, sat, hum, tear, tearY, power, contrast;
uniform vec3 lift, gain, gamma;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + frame*0.6180339) * 43758.5453); }
vec3 pick(vec2 q){
  if (chroma > 0.0) {
    vec2 d = (q - 0.5) * chroma / res * 2.0;
    return vec3(texture2D(src, q + d).r, texture2D(src, q).g, texture2D(src, q - d).b);
  }
  return texture2D(src, q).rgb;
}
void main(){
  vec2 q = uv; q.y = 1.0 - q.y;
  // CRT power on/off: the picture collapses to a bright line
  if (power < 1.0) { float sy = max(power, 0.002); q.y = 0.5 + (q.y - 0.5) / sy; }
  if (barrel > 0.0) { vec2 c = q - 0.5; c.x *= res.x/res.y; float r2 = dot(c,c); c *= 1.0 + barrel * r2 * 2.2; c.x /= res.x/res.y; q = c + 0.5; }
  if (tear > 0.0) { float band = smoothstep(0.0, 0.02, 0.04 - abs(q.y - tearY)); q.x += band * tear * (0.5 + 0.5*sin(q.y*900.0 + time*40.0)); }
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) { gl_FragColor = vec4(0,0,0,1); return; }
  vec3 c = pick(q);
  c = (c - 0.5) * contrast + 0.5;
  c = pow(max(c * gain + lift * (1.0 - c), 0.0), 1.0 / gamma);
  float l = dot(c, vec3(0.2126,0.7152,0.0722)); c = mix(vec3(l), c, sat);
  if (hum > 0.0) { float b = fract(q.y * 0.6 - time * 0.11); c *= 1.0 - hum * smoothstep(0.0, 0.15, b) * smoothstep(0.3, 0.15, b); }
  vec2 px = floor(q * res);
  if (scan > 2.5) { if (mod(px.y, 4.0) > 2.0) c *= 1.0 - scanAmt; }
  else if (scan > 1.5) { float m = mod(px.y, 8.0); if (m >= 6.0) c = vec3(0.0); }
  else if (scan > 0.5) { c *= 1.0 - scanAmt * (0.5 + 0.5*cos(q.y * res.y * 3.14159 * 0.5)); }
  if (vignette > 0.0) { vec2 v = uv - 0.5; c *= 1.0 - vignette * smoothstep(0.25, 0.85, length(v * vec2(res.x/res.y, 1.0) / max(res.x/res.y, 1.0)) * 1.25); }
  if (grain > 0.0) { c += (h(px) - 0.5) * grain; }
  if (quant > 0.5) {  // chromo: snap to pure black / red / white / blue / yellow
    vec3 P[5]; P[0]=vec3(0.); P[1]=vec3(1.,0.,0.); P[2]=vec3(1.); P[3]=vec3(0.,0.,1.); P[4]=vec3(1.,1.,0.);
    vec3 b = P[0]; float bd = 9.0;
    for (int i = 0; i < 5; i++) { float d = distance(c, P[i]); if (d < bd) { bd = d; b = P[i]; } }
    c = b;
  }
  if (power < 1.0) c += vec3(0.6) * (1.0 - power) * smoothstep(0.02, 0.0, abs(uv.y - 0.5));
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
const DEFAULTS = { grain: 0, vignette: 0, chroma: 0, barrel: 0, scan: 0, scanAmt: 0, quant: 0, sat: 1, hum: 0, tear: 0, tearY: 0.5, power: 1, contrast: 1, lift: [0, 0, 0], gain: [1, 1, 1], gamma: [1, 1, 1], nearest: false };
export class Finish {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw Error('WebGL unavailable');
    this.gl = gl;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    gl.useProgram(p); this.p = p;
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.u = {}; for (const k of ['res', 'time', 'frame', ...Object.keys(DEFAULTS)]) this.u[k] = gl.getUniformLocation(p, k);
    gl.viewport(0, 0, canvas.width, canvas.height); this.canvas = canvas;
  }
  render(src, fx, t, frame) {
    const gl = this.gl, u = this.u, o = { ...DEFAULTS, ...fx };
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    const filt = o.nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
    gl.uniform2f(u.res, this.canvas.width, this.canvas.height); gl.uniform1f(u.time, t); gl.uniform1f(u.frame, frame % 997);
    for (const k of Object.keys(DEFAULTS)) {
      if (k === 'nearest' || !u[k]) continue;
      const v = o[k]; Array.isArray(v) ? gl.uniform3f(u[k], v[0], v[1], v[2]) : gl.uniform1f(u[k], v);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
