import express from 'express';
import { fetch } from 'undici';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const app = express();
app.use(express.json());

// 1. Root Web (Biar Vercel gak ngambek)
app.get('/', (req, res) => {
  res.send(`
    <div style="font-family: sans-serif; padding: 20px;">
      <h1>Other AI MCP is Running!</h1>
      <p>Status: <span style="color: green;">Online</span></p>
      <p>Protokol: SSE (Server-Sent Events)</p>
      <hr>
      <small>Gunakan endpoint <code>/mcp</code> di Claude App anda.</small>
    </div>
  `);
});

// 2. Inisialisasi Server MCP
const mcpServer = new Server(
  { name: 'Other-AI-MCP', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

// Daftar Tool (Groq Compound)
mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'ask_other_ai',
        description: 'Tanya Groq AI Compound yang punya akses Web Search dan Code Interpreter.',
        inputSchema: {
          type: 'object',
          properties: {
            prompt: { type: 'string', description: 'Pertanyaan anda.' }
          },
          required: ['prompt']
        }
      }
    ]
  };
});

// Eksekusi Tool
mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name === 'ask_other_ai') {
    const prompt = request.params.arguments.prompt;
    
    // API KEY diambil dari environment variable atau dari Client Secret OAuth
    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      return { content: [{ type: 'text', text: "Error: API Key tidak ditemukan di server." }], isError: true };
    }

    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`,
          "Groq-Model-Version": "latest",
        },
        body: JSON.stringify({
          messages: [{ role: "user", content: prompt }],
          model: "groq/compound",
          temperature: 0.47,
          max_completion_tokens: 8192,
          top_p: 0,
          stream: false,
          compound_custom: {
            tools: {
              enabled_tools: ["web_search", "visit_website", "code_interpreter"]
            }
          }
        }),
      });

      const data = await response.json();
      const reply = data.choices?.[0]?.message?.content || "No response.";
      
      return { content: [{ type: "text", text: reply }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err.message}` }], isError: true };
    }
  }
  throw new Error("Tool not found");
});

// 3. Transport SSE
let transport;

app.get('/mcp', async (req, res) => {
  const clientId = req.query.clientId;
  const clientSecret = req.query.clientSecret;

  // Syarat OAuth: Client ID wajib "user" & Secret adalah API KEY
  if (clientId !== 'user' || !clientSecret) {
    return res.status(401).send('Unauthorized: Client ID must be "user" and Secret must be provided.');
  }

  // Inject secret ke process env secara dinamis untuk request ini
  process.env.GROQ_API_KEY = clientSecret;

  transport = new SSEServerTransport('/message', res);
  await mcpServer.connect(transport);
});

app.post('/message', async (req, res) => {
  if (!transport) return res.status(400).send('Connection not established');
  await transport.handlePostMessage(req, res);
});

export default app;