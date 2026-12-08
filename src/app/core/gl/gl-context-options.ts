/**
 * The WebGL context the renderer draws with. Shared with the .nro's applet guard
 * (native/app/applet-guard.ts), which takes the screen's context before the app starts.
 */
export const GL_CONTEXT_OPTIONS: WebGLContextAttributes = {
  alpha: false,
  antialias: false,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
};
