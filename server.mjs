import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { prepare, report } from "./metrics.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url));
const data = prepare(JSON.parse(read("service-usage.json")));
const assets = new Map([
  ["/", ["index.html", "text/html"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/style.css", ["style.css", "text/css"]],
]);
createServer((req, res) => {
  function send(status, type, body) {
    res.writeHead(status, {
      "Content-Type": type + "; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(body);
  }
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method !== "GET") return send(405, "text/plain", "GET only");
    if (url.pathname === "/api/usage") {
      const result = report(data, url.searchParams);
      return send(
        result ? 200 : 400,
        "application/json",
        JSON.stringify(result ?? { error: "Invalid date range or service" }),
      );
    }
    const asset = assets.get(url.pathname);
    if (!asset) return send(404, "text/plain", "Not found");
    send(200, asset[1], read(asset[0]));
  } catch {
    send(500, "text/plain", "Unable to load dashboard");
  }
}).listen(Number(process.env.PORT || 3178), "127.0.0.1", function () {
  console.log("http://127.0.0.1:" + this.address().port);
});
