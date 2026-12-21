// A real ink image mapped to a smooth, pressure-controlled ribbon in arc
// length coordinates. Geometry and material are deliberately independent.
import materialUrl from '../../assets/art/brush-material.png';
export function createBrushRenderer(canvas, onReady) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
  if (!gl) return null;
  function shader(type, code) {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    return s;
  }
  let program, buffer, tex;
  try {
    const vs = shader(
      gl.VERTEX_SHADER,
      'attribute vec2 a_position; attribute vec2 a_uv; uniform vec2 u_size; varying vec2 v_uv; void main(){gl_Position=vec4(a_position/u_size*2.0-1.0,0.0,1.0);gl_Position.y=-gl_Position.y;v_uv=a_uv;}',
    );
    const fs = shader(
      gl.FRAGMENT_SHADER,
      'precision mediump float; varying vec2 v_uv; uniform sampler2D u_material; uniform vec3 u_ink; void main(){float a=texture2D(u_material,v_uv).a*.91;gl_FragColor=vec4(u_ink*a,a);}',
    );
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    buffer = gl.createBuffer();
    tex = gl.createTexture();
  } catch {
    return null;
  }
  const image = new Image();
  let ready = false,
    disposed = false;
  image.onload = () => {
    if (disposed) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    ready = true;
    onReady();
  };
  image.src = materialUrl;
  let data;
  const pos = gl.getAttribLocation(program, 'a_position'),
    uv = gl.getAttribLocation(program, 'a_uv'),
    size = gl.getUniformLocation(program, 'u_size'),
    color = gl.getUniformLocation(program, 'u_ink');
  return {
    render(points, w, h, dpr, ink, x, y, scale) {
      if (!ready || disposed || gl.isContextLost()) return null;
      const W = Math.round(w * dpr),
        H = Math.round(h * dpr);
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      data ??= new Float32Array(points.length * 8);
      let j = 0;
      for (const p of points) {
        const half = p.w / 2,
          u = (p.arc * scale) / 155;
        for (const side of [-1, 1]) {
          data[j++] = x + p.x * scale + p.nx * half * side;
          data[j++] = y + p.y * scale + p.ny * half * side;
          data[j++] = u;
          data[j++] = side === -1 ? 0 : 1;
        }
      }
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(uv);
      gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 16, 8);
      gl.uniform2f(size, w, h);
      gl.uniform3f(color, ink[0] / 255, ink[1] / 255, ink[2] / 255);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, points.length * 2);
      return canvas;
    },
    dispose() {
      disposed = true;
      gl.deleteBuffer(buffer);
      gl.deleteTexture(tex);
      gl.deleteProgram(program);
    },
  };
}
