import { createApi } from "./application";

async function main() {
  const app = await createApi();
  const server=app.getHttpServer();
  server.headersTimeout=10000;server.requestTimeout=20000;server.keepAliveTimeout=5000;server.maxHeadersCount=64;
  await app.listen(Number(process.env.API_PORT || 3101), "127.0.0.1");
  console.log("API pronta em /api/v1");
}
void main();
