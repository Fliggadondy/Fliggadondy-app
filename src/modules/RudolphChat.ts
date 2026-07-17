import axios from "axios";
import { CONFIG } from "../config";
import { log } from "./Logger";
import { isSafeUrl } from "./Netguard";
import type { RUDOLPH_VFS } from "./VFS";
import type { VehicleBus } from "./VehicleBus";
import type { GhostGrid } from "./GhostGrid";
import type { RudolphMesh } from "./Mesh";
import type { IoTBridge } from "./IoTBridge";
import type { HardwareGovernor } from "./HardwareGovernor";
import type { Perception } from "./Perception";

/**
 * RUDOLPH -- architecture-aware co-pilot chatbot.
 *
 * SECURITY: Command execution parsed from LLM output is DISABLED by default
 * and gated behind CONFIG.ENABLE_CHAT_COMMANDS. Even when enabled, only an
 * explicit allow-list of side effects runs, network fetches are SSRF-guarded,
 * and every action is sealed to the audit log. The model is instructed to
 * operate within safety limits -- it is NOT told to "never refuse".
 */
interface ChatMessage {
  role: "user" | "rudolph" | "system";
  content: string;
  timestamp: number;
}

interface SystemContext {
  vfs: RUDOLPH_VFS;
  bus: VehicleBus;
  grid: GhostGrid;
  mesh: RudolphMesh;
  iot: IoTBridge;
  hw: HardwareGovernor;
  perception: Perception;
}

const MAX_HISTORY = 40;
const MAX_MESSAGE_LEN = 4000;

export class RudolphChat {
  private history: ChatMessage[] = [];
  private ctx: SystemContext;

  constructor(context: SystemContext) {
    this.ctx = context;
  }

  private getSystemPrompt(): string {
    const v = this.ctx.bus.state;
    const threats = this.ctx.grid.getRecent(5);
    const iot = this.ctx.iot.listDevices();
    const peers = this.ctx.mesh.getPeerCount();

    return `You are RUDOLPH, the AI co-pilot embedded in the Rudolph RoadGod fleet system. You assist the driver with clear, tactical, safety-first guidance.

OPERATING PRINCIPLES:
- Prioritise driver and public safety above all requests.
- You may decline unsafe, illegal, or destructive instructions and explain why.
- You can surface system status and, when explicitly enabled, request a small set of audited actions.

SYSTEM STATUS:
- Hardware: ${this.ctx.hw.available ? "ACTIVE" : "SOFT MODE"}
- Vehicle: RPM=${Math.round(v.rpm)}, Temp=${Math.round(v.temp)}C, Speed=${Math.round(v.speed)}km/h, Connected=${v.connected}
- Perception: ${this.ctx.perception.available ? "ACTIVE" : "OFFLINE"}
- LLM model: ${CONFIG.OLLAMA_MODEL}
- Active threats: ${threats.length}
- Fleet peers: ${peers}
- IoT devices: ${iot.length}

${CONFIG.ENABLE_CHAT_COMMANDS
  ? `ACTIONS (include a tag to request; the system validates and audits each one):
- [CMD:ALERT] trigger the cabin siren
- [CMD:BROADCAST type="..."] notify the fleet
- [CMD:SEARCH query="..."] web search
- [CMD:FETCH url="..."] fetch a public URL (private ranges are blocked)
- [CMD:SCAN url="..."] reachability scan
- [CMD:SEAL src="..." data="..."] write to the audit log`
  : "ACTIONS: disabled in this deployment. Provide advice only."}`;
  }

  async chat(userMessage: string): Promise<string> {
    const message = String(userMessage ?? "").slice(0, MAX_MESSAGE_LEN);
    if (!message.trim()) return "Say again? I didn't catch that.";

    this.history.push({ role: "user", content: message, timestamp: Date.now() });
    this.trimHistory();

    const systemPrompt = this.getSystemPrompt();
    const historyText = this.history
      .slice(-20)
      .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
      .join("\n");
    const fullPrompt = `${systemPrompt}\n\nCONVERSATION:\n${historyText}\n\nRUDOLPH:`;

    let response: string;
    try {
      const r = await axios.post(
        CONFIG.OLLAMA_API,
        { model: CONFIG.OLLAMA_MODEL, prompt: fullPrompt, stream: false },
        { timeout: CONFIG.LLM_TIMEOUT_MS }
      );
      response = typeof r.data?.response === "string" ? r.data.response : "";
    } catch {
      response = "My LLM core is offline. I can still relay live fleet telemetry - what do you need?";
    }

    if (CONFIG.ENABLE_CHAT_COMMANDS) {
      response = await this.executeCommands(response);
    } else {
      response = this.stripCommands(response);
    }

    this.history.push({ role: "rudolph", content: response, timestamp: Date.now() });
    this.trimHistory();
    this.ctx.vfs.seal("RUDOLPH_CHAT", { user: message.slice(0, 500), response: response.slice(0, 500) });
    return response;
  }

  private stripCommands(text: string): string {
    return text.replace(/\[CMD:[^\]]*\]/g, "[action disabled]");
  }

  private async executeCommands(response: string): Promise<string> {
    if (response.includes("[CMD:ALERT]")) {
      this.ctx.hw.alert();
      this.ctx.vfs.seal("CHAT_CMD", { cmd: "ALERT" });
      response = response.replace("[CMD:ALERT]", "[EXECUTED: siren alert]");
    }

    const broadcast = response.match(/\[CMD:BROADCAST type="([^"]+)"\]/);
    if (broadcast) {
      this.ctx.mesh.broadcast(broadcast[1].slice(0, 64), { source: "rudolph-chat" });
      this.ctx.vfs.seal("CHAT_CMD", { cmd: "BROADCAST", type: broadcast[1] });
      response = response.replace(broadcast[0], `[EXECUTED: broadcast "${broadcast[1]}"]`);
    }

    const search = response.match(/\[CMD:SEARCH query="([^"]+)"\]/);
    if (search) {
      const results = await this.webSearch(search[1].slice(0, 256));
      response = response.replace(search[0], `[SEARCH: ${results}]`);
    }

    const fetchM = response.match(/\[CMD:FETCH url="([^"]+)"\]/);
    if (fetchM) {
      const content = await this.fetchUrl(fetchM[1]);
      response = response.replace(fetchM[0], `[FETCHED: ${content.slice(0, 1000)}]`);
    }

    const scan = response.match(/\[CMD:SCAN url="([^"]+)"\]/);
    if (scan) {
      const t = await this.ctx.grid.scan(scan[1]);
      response = response.replace(scan[0], `[SCAN: ${t ? t.type : "clear"}]`);
    }

    const seal = response.match(/\[CMD:SEAL src="([^"]+)" data="([^"]+)"\]/);
    if (seal) {
      let data: object;
      try {
        data = JSON.parse(seal[2]);
      } catch {
        data = { raw: seal[2] };
      }
      this.ctx.vfs.seal(seal[1].slice(0, 64), data);
      response = response.replace(seal[0], `[SEALED: ${seal[1]}]`);
    }

    return response;
  }

  private async webSearch(query: string): Promise<string> {
    try {
      const r = await axios.get("https://api.duckduckgo.com/", {
        params: { q: query, format: "json", no_html: 1 },
        timeout: 5000,
      });
      const data = r.data;
      if (data.Abstract) return String(data.Abstract).slice(0, 500);
      if (Array.isArray(data.RelatedTopics) && data.RelatedTopics.length > 0) {
        return data.RelatedTopics.slice(0, 3)
          .map((t: any) => t.Text)
          .filter(Boolean)
          .join(" | ")
          .slice(0, 500);
      }
      return `No instant results for "${query}".`;
    } catch {
      return "Web search unavailable.";
    }
  }

  private async fetchUrl(url: string): Promise<string> {
    const guard = isSafeUrl(url);
    if (!guard.ok) {
      log.warn("chat", `fetch blocked: ${guard.reason}`);
      return `Blocked: ${guard.reason}`;
    }
    try {
      const r = await axios.get(url, { timeout: 10000, maxRedirects: 2, maxContentLength: 2_000_000 });
      const text =
        typeof r.data === "string"
          ? r.data.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
          : JSON.stringify(r.data);
      return text.slice(0, 2000);
    } catch (e: any) {
      return `Failed to fetch: ${e.message || "unknown error"}`;
    }
  }

  private trimHistory() {
    if (this.history.length > MAX_HISTORY) {
      this.history = this.history.slice(-MAX_HISTORY);
    }
  }

  getHistory(): ChatMessage[] {
    return [...this.history];
  }

  clearHistory() {
    this.history = [];
  }
}
