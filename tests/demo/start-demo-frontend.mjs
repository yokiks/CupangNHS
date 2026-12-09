// Local demo frontend on port 3200.
const { createServer } = await import("vite");
const server = await createServer({ server: { port: 3200, strictPort: true } });
await server.listen();
server.printUrls();
