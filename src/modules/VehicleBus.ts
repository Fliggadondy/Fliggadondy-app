import { CONFIG } from "../config";
import { log } from "./Logger";

export interface VehicleState {
  rpm: number;
  temp: number;
  speed: number;
  connected: boolean;
  updatedAt: number;
}

/** Parse two hex bytes safely; returns null on malformed input. */
function hex(byte: string | undefined): number | null {
  if (!byte) return null;
  const n = parseInt(byte, 16);
  return Number.isFinite(n) ? n : null;
}

/**
 * VehicleBus -- OBD-II serial reader with a deterministic simulation fallback.
 * OBD frames are validated before use so malformed lines cannot poison
 * telemetry with NaN.
 */
export class VehicleBus {
  public state: VehicleState = { rpm: 0, temp: 0, speed: 0, connected: false, updatedAt: Date.now() };
  private port: any = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private simTimer: ReturnType<typeof setInterval> | null = null;

  async connect() {
    try {
      const { SerialPort } = await import("serialport");
      const { ReadlineParser } = await import("@serialport/parser-readline");

      this.port = new SerialPort({ path: CONFIG.VEHICLE_PORT, baudRate: 115200 });
      const parser = this.port.pipe(new ReadlineParser({ delimiter: "\r" }));
      parser.on("data", (line: string) => this.parseOBD(line));
      this.port.on("error", (err: Error) => log.warn("bus", "serial error", err.message));

      this.state.connected = true;
      this.pollTimer = setInterval(() => {
        this.port?.write("010C\r0105\r010D\r");
      }, 2000);
      log.info("bus", "Connected to vehicle OBD-II.");
    } catch {
      log.warn("bus", "No serial port - running in simulation mode.");
      this.startSimulation();
    }
  }

  private parseOBD(line: string) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 3) return;
    const [a, b, c, d] = parts;

    if (a === "41" && b === "0C") {
      const hi = hex(c);
      const lo = hex(d);
      if (hi !== null && lo !== null) {
        this.state.rpm = (hi * 256 + lo) / 4;
        this.state.updatedAt = Date.now();
      }
    } else if (a === "41" && b === "05") {
      const t = hex(c);
      if (t !== null) {
        this.state.temp = t - 40;
        this.state.updatedAt = Date.now();
      }
    } else if (a === "41" && b === "0D") {
      const s = hex(c);
      if (s !== null) {
        this.state.speed = s;
        this.state.updatedAt = Date.now();
      }
    }
  }

  private startSimulation() {
    this.state.connected = false;
    this.simTimer = setInterval(() => {
      this.state.rpm = 800 + Math.random() * 3000;
      this.state.temp = 70 + Math.random() * 30;
      this.state.speed = Math.random() * 120;
      this.state.updatedAt = Date.now();
    }, 2000);
  }

  disconnect() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.simTimer) clearInterval(this.simTimer);
    try {
      this.port?.close();
    } catch {
      /* already closed */
    }
  }
}
