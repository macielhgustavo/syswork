import { createApi } from "./application";

async function main() {
  const app = await createApi();
  await app.listen(Number(process.env.API_PORT || 3101), "127.0.0.1");
  console.log("API pronta em /api/v1");
}
void main();
