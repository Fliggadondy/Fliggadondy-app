import axios from "axios";
import { CONFIG } from "../config";
import { log } from "./Logger";
import type { VehicleState } from "./VehicleBus";
import type { Threat } from "./GhostGrid";

/**
 * Brain -- advisory LLM client (Ollama). All calls are timeout-bounded and
 * degrade gracefully to a safe fallback string when the model is offline.
 */
export class Brain {
  private async call(prompt: string): Promise<string> {
    const res = await axios.post(
      CONFIG.OLLAMA_API,
      { model: CONFIG.OLLAMA_MODEL, prompt, stream: false },
      { timeout: CONFIG.LLM_TIMEOUT_MS }
    );
    const out = res.data?.response;
    if (typeof out !== "string") throw new Error("malformed LLM response");
    return out.trim();
  }

  async ask(telemetry: VehicleState, threats: Threat[]): Promise<string> {
    const prompt =
      `You are Rudolph, an AI co-pilot for a fleet truck. Telemetry: ` +
      `Speed ${Math.round(telemetry.speed)} km/h, Engine temp ${Math.round(telemetry.temp)}C, ` +
      `RPM ${Math.round(telemetry.rpm)}, Active threats: ${threats.length}. ` +
      `Give short tactical advice.`;
    try {
      return await this.call(prompt);
    } catch (err) {
      log.debug("brain", "ask failed", err instanceof Error ? err.message : err);
      return "LLM offline - proceed with caution.";
    }
  }

  async generate(prompt: string, systemContext?: string): Promise<string> {
    const full = systemContext ? `${systemContext}\n\nUser: ${prompt}` : prompt;
    try {
      return await this.call(full);
    } catch (err) {
      log.debug("brain", "generate failed", err instanceof Error ? err.message : err);
      return "LLM offline - cannot process request.";
    }
  }
}
