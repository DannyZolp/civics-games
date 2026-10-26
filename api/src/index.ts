import { config } from "dotenv";
config();

import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  bodyParser: false,
});
app.useBodyParser("json", {
  limit: "10mb",
});
app.enableShutdownHooks();
await app.listen(Number(process.env["PORT"] ?? 3000));
