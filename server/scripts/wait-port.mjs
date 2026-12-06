// Waits until something is listening on 127.0.0.1:<port>. Exit 0 = ready, 1 = timed out.
// Usage: node wait-port.mjs <port> <seconds>
import net from "node:net";

const port = Number(process.argv[2]);
const deadline = Date.now() + Number(process.argv[3] ?? 30) * 1000;

function attempt() {
  const socket = net.connect(port, "127.0.0.1", () => {
    socket.end();
    process.exit(0);
  });
  socket.on("error", () => {
    if (Date.now() > deadline) process.exit(1);
    setTimeout(attempt, 700);
  });
}
attempt();
