import { createServer } from "node:http";
import { createServer as createVite } from "vite";
import { localDB } from "./local-db.js";
import { createApp } from "../server/app.js";
const { db } = await localDB(".data");
const app = createApp(db, { demo: true });
const vite = await createVite({ server: { middlewareMode: true } });
createServer(async (req, res) => {
  if (req.url?.startsWith("/api/")) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(chunk);
      if (
        chunks.reduce((n, c) => n + c.length, 0) >
        (req.url?.startsWith("/api/booking/photo") ? 500000 : 32000)
      ) {
        res.writeHead(413);
        res.end();
        return;
      }
    }
    const response = await app(
      new Request(`http://${req.headers.host}${req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  } else
    vite.middlewares(req, res, () => {
      res.statusCode = 404;
      res.end("Not found");
    });
}).listen(5173, "127.0.0.1", () =>
  console.log("Eastfield demo: http://localhost:5173"),
);
