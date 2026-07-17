import { spawn, type ChildProcess } from "child_process";
import { CONFIG } from "../config";
import { log } from "./Logger";
import type { HardwareGovernor } from "./HardwareGovernor";

/**
 * Perception -- driver fatigue detection from the cabin camera via ffmpeg +
 * a TensorFlow.js model. Fires onFatigue when the model's fatigue
 * probability EXCEEDS CONFIG.CRITICAL_FATIGUE_THRESHOLD (default 0.85).
 * Degrades to a disabled no-op when the model or camera is unavailable.
 */
export class Perception {
  private model: any = null;
  private tf: any = null;
  private ffmpeg: ChildProcess | null = null;
  public lastPulse = Date.now();
  public available = false;

  constructor(private hw: HardwareGovernor) {}

  async init() {
    try {
      this.tf = await import("@tensorflow/tfjs-node");
      this.model = await this.tf.loadLayersModel(`file://${CONFIG.MODEL_PATH}`);
      this.available = true;
      log.info("perception", "Fatigue model loaded.");
    } catch {
      log.warn("perception", "No fatigue model found - perception disabled.");
    }
  }

  async start(onFatigue: (score: number) => void) {
    if (!this.available) return;
    try {
      this.ffmpeg = spawn("ffmpeg", [
        "-i", CONFIG.DRIVER_CAMERA,
        "-vf", "fps=5,scale=224:224",
        "-f", "image2pipe",
        "-vcodec", "mjpeg",
        "-",
      ]);

      let buffer = Buffer.alloc(0);
      const SOI = Buffer.from([0xff, 0xd8]);
      const EOI = Buffer.from([0xff, 0xd9]);

      this.ffmpeg.stdout?.on("data", (chunk: Buffer) => {
        this.hw.pulseIR();
        buffer = Buffer.concat([buffer, chunk]);

        const start = buffer.indexOf(SOI);
        const end = buffer.indexOf(EOI);
        if (start !== -1 && end !== -1 && end > start) {
          const frame = buffer.subarray(start, end + 2);
          buffer = buffer.subarray(end + 2);
          this.lastPulse = Date.now();
          this.infer(frame, onFatigue);
        }
      });

      this.ffmpeg.stderr?.on("data", () => {});
      this.ffmpeg.on("error", () => {
        log.warn("perception", "ffmpeg not available - camera offline.");
      });
      log.info("perception", "Camera stream started.");
    } catch {
      log.warn("perception", "Could not start camera stream.");
    }
  }

  private infer(frame: Buffer, onFatigue: (score: number) => void) {
    if (!this.model || !this.tf) return;
    this.tf.tidy(() => {
      const tensor = this.tf.node
        .decodeImage(frame, 3)
        .resizeBilinear([224, 224])
        .expandDims(0)
        .div(255);
      const prediction = this.model.predict(tensor);
      prediction.data().then((data: Float32Array) => {
        const score = data[0];
        if (Number.isFinite(score) && score > CONFIG.CRITICAL_FATIGUE_THRESHOLD) {
          onFatigue(score);
        }
      });
    });
  }

  stop() {
    this.ffmpeg?.kill("SIGTERM");
  }
}
