// Faux service tiers : répond après DELAY_MS, comme une API Gmail/GitHub lente.
import { createServer } from "node:http";

const delayMs = Number(process.env.DELAY_MS);
if (!Number.isInteger(delayMs)) throw new Error("DELAY_MS manquant");

createServer((_req, res) => {
  setTimeout(() => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"ok":true}');
  }, delayMs);
}).listen(4000);
