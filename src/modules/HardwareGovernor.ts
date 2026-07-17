import { CONFIG } from "../config";
import { log } from "./Logger";

// Soft GPIO wrapper: works on real hardware (onoff) or gracefully degrades.
interface GpioPin {
  writeSync(val: number): void;
  readSync(): number;
  unexport(): void;
}

function createPin(pin: number, direction: "in" | "out"): GpioPin | null {
  try {
    const { Gpio } = require("onoff");
    return new Gpio(pin, direction);
  } catch {
    return null;
  }
}

export class HardwareGovernor {
  private siren: GpioPin | null = null;
  private wdt: GpioPin | null = null;
  private ir: GpioPin | null = null;
  private hb: ReturnType<typeof setInterval> | null = null;
  private alarmTimer: ReturnType<typeof setInterval> | null = null;
  public available = false;

  constructor() {
    try {
      this.siren = createPin(CONFIG.GPIO_SIREN, "out");
      this.wdt = createPin(CONFIG.GPIO_WATCHDOG, "out");
      this.ir = createPin(CONFIG.GPIO_IR_STROBE, "out");
      if (this.siren || this.wdt || this.ir) {
        this.available = true;
        this.hb = setInterval(
          () => this.wdt?.writeSync(this.wdt.readSync() ^ 1),
          1000
        );
        log.info("hw", "GPIO initialized.");
      } else {
        log.warn("hw", "No GPIO available - running in soft mode.");
      }
    } catch {
      log.warn("hw", "GPIO init failed - running in soft mode.");
    }
  }

  pulseIR() {
    if (this.ir) {
      this.ir.writeSync(1);
      setTimeout(() => this.ir?.writeSync(0), 10);
    }
  }

  alert() {
    if (this.siren) {
      if (this.alarmTimer) return; // already alarming
      let p = 0;
      this.alarmTimer = setInterval(() => {
        this.siren?.writeSync(this.siren.readSync() ^ 1);
        if (++p >= 20) {
          if (this.alarmTimer) clearInterval(this.alarmTimer);
          this.alarmTimer = null;
          this.siren?.writeSync(0);
        }
      }, 200);
    } else {
      log.warn("hw", "ALERT TRIGGERED (soft mode, no physical siren).");
    }
  }

  kill() {
    if (this.hb) clearInterval(this.hb);
    if (this.alarmTimer) clearInterval(this.alarmTimer);
    try {
      this.siren?.unexport();
      this.wdt?.unexport();
      this.ir?.unexport();
    } catch {
      /* pins already released */
    }
  }
}
