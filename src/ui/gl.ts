/** The little WebGL the pixelated map needs: textured triangles with a depth test. */
import { COS, SIN, type TiltedCamera } from "./camera";

type V3 = [number, number, number];
export type Wrap = "clamp" | "repeat" | "mirror";

const VERTEX = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec2 uv;
layout(location=2) in vec3 color;
uniform mat4 camera;
uniform vec3 offset;
uniform vec4 crop;
out vec2 vUv;
out vec3 vColor;
out float vZ;
void main() {
  gl_Position = camera * vec4(position + offset, 1.0);
  vZ = position.z + offset.z;
  vUv = crop.xy + uv * crop.zw;
  vColor = color;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D image;
uniform float alpha;
uniform vec3 range; // near, far, z of the camera
uniform vec3 back;
in vec2 vUv;
in vec3 vColor;
in float vZ;
out vec4 result;
void main() {
  result = texture(image, vUv) * vec4(vColor, alpha);
  if (result.a < 0.02) discard;
  // Pictures and some models lean back over the tiles behind them. For the depth test only, slide
  // those pixels along the line of sight to back.x, so that walls behind don't cut them. Seats are
  // squeezed behind back.y in the same way, so who sits on them is in front. back.z keeps a little
  // of the depth, for the order of the pixels.
  float z = vZ < back.x ? back.x - (back.x - vZ) * back.z : vZ > back.y ? back.y + (vZ - back.y) * back.z : vZ;
  float distance = (z - range.z) / (vZ - range.z) / gl_FragCoord.w;
  gl_FragDepth = range.y / (range.y - range.x) * (1.0 - range.x / distance);
}`;

export interface Mesh {
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  count: number;
}

/** Two triangles from corners a (u0,v0), b (u1,v0), c (u1,v1), d (u0,v1). 8 numbers per vertex. */
export function quad(a: V3, b: V3, c: V3, d: V3, [u0, v0, u1, v1]: number[] = [0, 0, 1, 1], color: V3 = [1, 1, 1]): number[] {
  const p = [[...a, u0!, v0!], [...b, u1!, v0!], [...c, u1!, v1!], [...d, u0!, v1!]];
  return [0, 1, 2, 0, 2, 3].flatMap((i) => [...p[i]!, ...color]);
}

/** Flat on the ground. */
export const ground = (x0: number, z0: number, x1: number, z1: number, uv?: number[]) =>
  quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], uv);

/** A picture that faces the camera, standing on the origin. */
export const billboard = (w: number, h: number) =>
  quad([-w / 2, h * COS, -h * SIN], [w / 2, h * COS, -h * SIN], [w / 2, 0, 0], [-w / 2, 0, 0]);

export class Painter {
  readonly canvas = document.createElement("canvas");
  readonly gl: WebGL2RenderingContext;
  private uniforms: Record<string, WebGLUniformLocation | null>;

  constructor() {
    const gl = this.canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (!gl) throw new Error("The pixelated view needs WebGL 2, which this browser has turned off");
    this.gl = gl;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? "WebGL failed");
    gl.useProgram(program);
    this.uniforms = Object.fromEntries(["camera", "offset", "crop", "alpha", "range", "back"].map((n) => [n, gl.getUniformLocation(program, n)]));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthFunc(gl.LEQUAL);
  }

  texture(source: TexImageSource, wrap: [Wrap, Wrap] = ["clamp", "clamp"]): WebGLTexture {
    const { gl } = this;
    const modes = { clamp: gl.CLAMP_TO_EDGE, repeat: gl.REPEAT, mirror: gl.MIRRORED_REPEAT };
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, modes[wrap[0]]);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, modes[wrap[1]]);
    return t;
  }

  /** `vertices`: x, y, z, u, v, r, g, b for each corner of each triangle. */
  mesh(vertices: number[]): Mesh {
    const { gl } = this;
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    for (const [i, size, offset] of [[0, 3, 0], [1, 2, 12], [2, 3, 20]] as const) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 32, offset);
    }
    return { vao, buffer, count: vertices.length / 8 };
  }

  deleteMesh(m: Mesh) {
    this.gl.deleteVertexArray(m.vao);
    this.gl.deleteBuffer(m.buffer);
  }

  /** Clears the picture and points the camera. */
  begin(camera: TiltedCamera, dpr: number) {
    const { gl, canvas } = this;
    const w = Math.max(1, Math.round(camera.w * dpr));
    const h = Math.max(1, Math.round(camera.h * dpr));
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const { matrix, near, far, z } = camera.matrix();
    gl.uniformMatrix4fv(this.uniforms.camera!, false, matrix);
    gl.uniform3f(this.uniforms.range!, near, far, z);
  }

  /** With the depth test, things in front cover those behind. Without, the last one drawn is on top. */
  depth(on: boolean) {
    if (on) this.gl.enable(this.gl.DEPTH_TEST);
    else this.gl.disable(this.gl.DEPTH_TEST);
  }

  draw(m: Mesh, texture: WebGLTexture, at: V3 = [0, 0, 0], o: { alpha?: number; back?: [number, number]; flat?: boolean; crop?: [number, number, number, number] } = {}) {
    const { gl, uniforms } = this;
    gl.bindVertexArray(m.vao);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform3f(uniforms.offset!, ...at);
    gl.uniform4f(uniforms.crop!, ...(o.crop ?? [0, 0, 1, 1]));
    gl.uniform1f(uniforms.alpha!, o.alpha ?? 1);
    gl.uniform3f(uniforms.back!, ...(o.back ?? [-1e6, 1e6]), o.flat ? 0 : 0.05);
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
  }
}
