// Local demo frontend on port 3200, talking to the demo backend on 5200.
process.env.VITE_API_TARGET = "http://localhost:5200";
const { createServer } = await import("vite");
const server = await createServer({ server: { port: 3200, strictPort: true } });
await server.listen();
server.printUrls();
