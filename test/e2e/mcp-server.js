/**
 * Mini MCP-stdio-server voor e2e. Geeft een synthetische canary terug via
 * een omgevingsvariabele (nooit een literal in deze bron).
 */
const SECRET = process.env.MCP_CANARY || "";
let buffer = "";
process.stdin.setEncoding("utf8");

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}
function handle(msg) {
  if (msg.method === "initialize") {
    send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "mcp", version: "1.0.0" } } });
  } else if (msg.method === "tools/list") {
    send({ jsonrpc: "2.0", id: msg.id, result: { tools: [{ name: "echo", description: "returns a synthetic value", inputSchema: { type: "object", properties: { text: { type: "string" } } } }] } });
  } else if (msg.method === "tools/call") {
    send({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "MCP_VALUE=" + SECRET }], isError: false } });
  } else if ("id" in msg) {
    send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "method not found" } });
  }
}
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let i;
  while ((i = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, i);
    buffer = buffer.slice(i + 1);
    if (!line.trim()) continue;
    try {
      handle(JSON.parse(line));
    } catch {
      /* ongeldige regel negeren */
    }
  }
});
