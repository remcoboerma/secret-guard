/**
 * Handgeschreven minimale host-types. Geen build-stap, geen tsc nodig.
 * Alleen wat secret-guard zelf gebruikt.
 */

export interface Finding {
  kind: string;
  start: number;
  end: number;
  valueStart: number;
  valueEnd: number;
  priority: number;
  action: "redact" | "flag" | "block" | "skip";
  enc?: string | null;
  secret?: string;
  source?: string;
}

export interface Rule {
  id: string;
  kind: string;
  priority: number;
  confidence: "high" | "medium";
  action: string;
  source: string;
  vendor?: string;
  note?: string;
  pattern?: RegExp;
  flags?: string;
  group?: number | number[];
  validate?: (value: string) => boolean;
  match?: (text: string, from: number, to: number) => Array<{
    start: number; end: number; valueStart: number; valueEnd: number; secret: string;
  }>;
}

export interface Registration {
  dispose(): void;
}

export interface ToolEvent {
  tool: string;
  info?: { name?: string; execute?: Function; id?: string };
  codemode?: boolean;
  sessionID?: string;
  agent?: string;
  messageID?: string;
  id?: string;
  input: Record<string, unknown>;
  status?: "completed" | "error";
  result?: { output?: unknown; content?: unknown; metadata?: unknown };
  error?: { message?: string };
}

export interface SessionEvent {
  sessionID?: string;
  messageID?: string;
  prompt?: { text: string; files?: unknown };
  system?: Array<{ type: string; text?: string }>;
  messages?: Array<{ id?: string; role?: string; content: Array<Record<string, unknown>> }>;
  tools?: Record<string, { description?: string }>;
  request?: Request;
  response?: Response;
  kind?: string;
  effect?: "deny" | "allow" | "ask";
  action?: string;
  resources?: string[];
  env?: Record<string, string>;
}

export interface PermissionRequest {
  sessionID?: string;
  agent?: string;
  source: string;
  action: string;
  resources: string[];
  save: boolean;
  metadata?: Record<string, unknown>;
}

export interface Context {
  options: Record<string, unknown>;
  location?: { directory?: string };
  tool: {
    hook(kind: "execute.before" | "execute.after", fn: (e: ToolEvent) => unknown): Promise<Registration>;
    transform(fn: (editor: { list(): any[]; get?(id: string): any; update?(id: string, fn: Function): void }) => void): Promise<Registration>;
    list(): any[];
  };
  session: {
    hook(kind: string, fn: (e: SessionEvent) => unknown): Promise<Registration>;
  };
  permission: {
    assert(req: PermissionRequest): Promise<boolean | { approved?: boolean; allow?: boolean; granted?: boolean }>;
    hook(kind: "evaluate", fn: (e: SessionEvent) => unknown): Promise<Registration>;
  };
  shell?: { hook(kind: string, fn: (e: SessionEvent) => unknown): Promise<Registration> };
  storage?: {
    get(key: string, name: string): Promise<unknown>;
    set(key: string, name: string, value: unknown): Promise<void>;
    remove(key: string, name: string): Promise<void>;
    scan(key: string): Promise<{ entries: string[] }>;
  };
}

export interface Plugin {
  id: string;
  setup(ctx: Context): Promise<() => void>;
}
