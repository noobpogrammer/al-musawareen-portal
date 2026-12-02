import { useEffect, useRef, useState } from 'react';
import { getInkMatte, INK_FRAGMENT_SHADER, INK_VERTEX_SHADER } from '../utils/inkReveal';

interface PaintSplashRevealProps {
  active: boolean;
  immediate: boolean;
  onComplete: () => void;
  onUnavailable: () => void;
}

export default function PaintSplashReveal({ active, immediate, onComplete, onUnavailable }: PaintSplashRevealProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef(active);
  const immediateRef = useRef(immediate);
  const completeRef = useRef(onComplete);
  const unavailableRef = useRef(onUnavailable);
  const notifiedRef = useRef(false);
  useEffect(() => {
    completeRef.current = onComplete;
    unavailableRef.current = onUnavailable;
  }, [onComplete, onUnavailable]);
  const startRef = useRef<number | null>(null);
  const drawRef = useRef<(() => void) | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    activeRef.current = active;
    immediateRef.current = immediate;
    startRef.current = null;
    notifiedRef.current = false;
    drawRef.current?.();
  }, [active, immediate]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false });
    if (!gl) { setUnavailable(true); unavailableRef.current(); return; }
    const shaders: WebGLShader[] = [];
    const textures: WebGLTexture[] = [];
    let program: WebGLProgram | null = null;
    let buffer: WebGLBuffer | null = null;
    let frame = 0;
    let disposed = false;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const image = new Image();
    const resize = new ResizeObserver(() => drawRef.current?.());
    const release = () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      textures.forEach(texture => gl.deleteTexture(texture));
      shaders.forEach(shader => gl.deleteShader(shader));
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
    const fail = () => {
      if (!disposed) { setUnavailable(true); unavailableRef.current(); }
      drawRef.current = null;
      release();
    };
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Shader unavailable');
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Shader compilation failed');
      return shader;
    };
    image.onload = () => {
      if (disposed) return;
      try {
        program = gl.createProgram();
        if (!program) throw new Error('Renderer unavailable');
        gl.attachShader(program, compile(gl.VERTEX_SHADER, INK_VERTEX_SHADER));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, INK_FRAGMENT_SHADER));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Shader link failed');
        gl.useProgram(program);
        buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
        const position = gl.getAttribLocation(program, 'a_position');
        gl.enableVertexAttribArray(position);
        gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
        const addTexture = (unit: number, uniform: string) => {
          const texture = gl.createTexture();
          if (!texture) throw new Error('Texture unavailable');
          textures.push(texture);
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.uniform1i(gl.getUniformLocation(program!, uniform), unit);
        };
        addTexture(0, 'u_photo');
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        addTexture(1, 'u_matte');
        const matte = getInkMatte();
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, matte.width, matte.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, matte.pixels);
        const progressUniform = gl.getUniformLocation(program, 'u_progress');
        const aspectUniform = gl.getUniformLocation(program, 'u_aspect');
        const draw = () => {
          cancelAnimationFrame(frame);
          if (disposed || gl.isContextLost()) return;
          const bounds = canvas.getBoundingClientRect();
          const ratio = bounds.width / Math.max(1, bounds.height);
          const width = Math.max(1, Math.round(Math.min(bounds.width * Math.min(devicePixelRatio, 1.5), 1440)));
          const height = Math.max(1, Math.round(width / ratio));
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
            gl.viewport(0, 0, width, height);
          }
          const now = performance.now();
          if (activeRef.current && startRef.current === null) startRef.current = now;
          const elapsed = activeRef.current ? (now - (startRef.current ?? now)) / 1000 : 0;
          const progress = reducedMotion.matches || immediateRef.current ? 1.11 : Math.max(-0.06, Math.min(1.11, (elapsed - 0.65) / 6.2));
          gl.uniform1f(progressUniform, progress);
          gl.uniform1f(aspectUniform, ratio);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
          if (activeRef.current && progress < 1.11) frame = requestAnimationFrame(draw);
          else if (activeRef.current && !notifiedRef.current) {
            notifiedRef.current = true;
            completeRef.current();
          }
        };
        drawRef.current = draw;
        resize.observe(canvas);
        draw();
      } catch { fail(); }
    };
    image.onerror = fail;
    const onContextLost = (event: Event) => { event.preventDefault(); fail(); };
    canvas.addEventListener('webglcontextlost', onContextLost);
    image.src = '/images/photographers-introduction.jpg';
    return () => {
      disposed = true;
      image.onload = null;
      image.onerror = null;
      drawRef.current = null;
      canvas.removeEventListener('webglcontextlost', onContextLost);
      release();
    };
  }, []);

  return unavailable ? null : <canvas ref={canvasRef} className="landing-photo-color" aria-hidden="true" />;
}
