/** 临时 TCP 中继：把 9333 流量转发到 9444（单实例限制下复用同一 WebView2）。 */
import net from "node:net";

const FROM = 9333;
const TO = 9444;

const server = net.createServer((client) => {
  const upstream = net.connect(TO, "127.0.0.1", () => {
    client.pipe(upstream);
    upstream.pipe(client);
  });
  upstream.on("error", () => client.destroy());
  client.on("error", () => upstream.destroy());
});

server.listen(FROM, "127.0.0.1", () => console.log(`relay 127.0.0.1:${FROM} -> 127.0.0.1:${TO}`));
