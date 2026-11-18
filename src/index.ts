import { describeError } from "./config";
import { App } from "./ui/app";

try {
  const app = new App();
  await app.start();
} catch (error) {
  console.error(`agent-efficiency failed to start: ${describeError(error)}`);
  process.exit(1);
}
