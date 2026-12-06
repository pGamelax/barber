// Servidor estático mínimo para builds web (Expo e Next.js export) em testes locais/CI.
// Pasta → index.html da pasta; caminho desconhecido → index.html da raiz (SPA).
// Em produção quem serve os arquivos é o Caddy.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = process.argv[2] ?? "dist";
const port = Number(process.argv[3] ?? 8081);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".txt": "text/plain",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
};

async function isFile(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  const candidates = [join(root, path), join(root, path, "index.html"), join(root, "index.html")];
  for (const file of candidates) {
    if (await isFile(file)) {
      res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
      return res.end(await readFile(file));
    }
  }
  res.writeHead(404).end();
}).listen(port, () => console.log(`servindo ${root} em http://localhost:${port}`));
