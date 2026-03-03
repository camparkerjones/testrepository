const VERTEX_SHADER = `
  attribute vec2 a_position;
  attribute float a_size;
  attribute float a_alpha;
  uniform vec2 u_resolution;
  uniform vec2 u_parallax;
  varying float v_alpha;

  void main() {
    vec2 pos = a_position + u_parallax * a_size;
    vec2 clip = (pos / u_resolution) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    gl_PointSize = a_size;
    v_alpha = a_alpha;
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  varying float v_alpha;

  void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    float glow = smoothstep(0.5, 0.0, dist);
    gl_FragColor = vec4(0.85, 0.9, 1.0, v_alpha * glow);
  }
`;

const PARTICLE_COUNT = 800;

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error('Shader compile error:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl, vertSrc, fragSrc) {
  const vert = createShader(gl, gl.VERTEX_SHADER, vertSrc);
  const frag = createShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vert || !frag) return null;

  const program = gl.createProgram();
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error('Program link error:', gl.getProgramInfoLog(program));
    return null;
  }
  return program;
}

export function initGalaxy(containerId) {
  if (window.__tableau_mode || document.body.classList.contains('tableau-mode')) {
    return null;
  }

  const container = document.getElementById(containerId);
  if (!container) {
    console.warn(`initGalaxy: container #${containerId} not found`);
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:0;';
  container.style.position = container.style.position || 'relative';
  container.insertBefore(canvas, container.firstChild);

  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false });
  if (!gl) {
    console.warn('initGalaxy: WebGL not supported');
    canvas.remove();
    return null;
  }

  const program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
  if (!program) {
    canvas.remove();
    return null;
  }

  gl.useProgram(program);

  const aPosition = gl.getAttribLocation(program, 'a_position');
  const aSize = gl.getAttribLocation(program, 'a_size');
  const aAlpha = gl.getAttribLocation(program, 'a_alpha');
  const uResolution = gl.getUniformLocation(program, 'u_resolution');
  const uParallax = gl.getUniformLocation(program, 'u_parallax');

  let width = 0;
  let height = 0;

  // Particle data: x, y, size, alpha, speedX, speedY per particle
  const positions = new Float32Array(PARTICLE_COUNT * 2);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const alphas = new Float32Array(PARTICLE_COUNT);
  const speeds = new Float32Array(PARTICLE_COUNT * 2);

  function initParticles(w, h) {
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      positions[i * 2] = Math.random() * w;
      positions[i * 2 + 1] = Math.random() * h;
      sizes[i] = 0.5 + Math.random() * 3;
      alphas[i] = 0.15 + Math.random() * 0.7;
      speeds[i * 2] = (Math.random() - 0.5) * 0.3;
      speeds[i * 2 + 1] = 0.1 + Math.random() * 0.4;
    }
  }

  const posBuffer = gl.createBuffer();
  const sizeBuffer = gl.createBuffer();
  const alphaBuffer = gl.createBuffer();

  function resize() {
    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    width = rect.width * dpr;
    height = rect.height * dpr;
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(uResolution, width, height);
    initParticles(width, height);
  }

  resize();
  window.addEventListener('resize', resize);

  // Parallax from mouse
  let mouseX = 0;
  let mouseY = 0;

  function onMouseMove(e) {
    mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
    mouseY = (e.clientY / window.innerHeight - 0.5) * 2;
  }
  document.addEventListener('mousemove', onMouseMove);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

  let animId = 0;
  let destroyed = false;

  function frame() {
    if (destroyed) return;

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Update particle positions
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      positions[i * 2] += speeds[i * 2];
      positions[i * 2 + 1] += speeds[i * 2 + 1];

      // Wrap around
      if (positions[i * 2] < 0) positions[i * 2] += width;
      if (positions[i * 2] > width) positions[i * 2] -= width;
      if (positions[i * 2 + 1] > height) {
        positions[i * 2 + 1] = 0;
        positions[i * 2] = Math.random() * width;
      }
      if (positions[i * 2 + 1] < 0) {
        positions[i * 2 + 1] = height;
      }
    }

    // Parallax offset scaled by particle size (larger = more movement)
    const parallaxScale = 15;
    gl.uniform2f(uParallax, mouseX * parallaxScale, mouseY * parallaxScale);

    // Upload positions
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(aPosition);
    gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 0, 0);

    // Upload sizes
    gl.bindBuffer(gl.ARRAY_BUFFER, sizeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, sizes, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(aSize);
    gl.vertexAttribPointer(aSize, 1, gl.FLOAT, false, 0, 0);

    // Upload alphas
    gl.bindBuffer(gl.ARRAY_BUFFER, alphaBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, alphas, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(aAlpha);
    gl.vertexAttribPointer(aAlpha, 1, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.POINTS, 0, PARTICLE_COUNT);

    animId = requestAnimationFrame(frame);
  }

  animId = requestAnimationFrame(frame);

  // Return a cleanup handle
  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(animId);
      document.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', resize);
      gl.deleteBuffer(posBuffer);
      gl.deleteBuffer(sizeBuffer);
      gl.deleteBuffer(alphaBuffer);
      gl.deleteProgram(program);
      canvas.remove();
    }
  };
}
