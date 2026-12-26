interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/** Times work on the graphics card, where the browser allows it. */
export class GpuClock {
  private readonly ext: TimerExtension | null;
  private pending: WebGLQuery | null = null;
  private sum = 0;
  private count = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  }

  measure(work: () => void): void {
    const { gl, ext } = this;
    if (!ext) return work();
    if (this.pending && gl.getQueryParameter(this.pending, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        this.sum += (gl.getQueryParameter(this.pending, gl.QUERY_RESULT) as number) / 1e6;
        this.count++;
      }
      gl.deleteQuery(this.pending);
      this.pending = null;
    }
    if (this.pending) return work();
    this.pending = gl.createQuery();
    if (!this.pending) return work();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, this.pending);
    work();
    gl.endQuery(ext.TIME_ELAPSED_EXT);
  }

  /** Mean milliseconds per frame since the last call, or null when it cannot be known. */
  take(): number | null {
    const mean = this.count ? this.sum / this.count : null;
    this.sum = this.count = 0;
    return mean;
  }
}
