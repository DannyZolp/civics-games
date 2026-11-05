import dotenv from "dotenv";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";

dotenv.config();

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  bodyParser: false,
});

const config = new DocumentBuilder()
  .setTitle("Wisconsin Civics Games API")
  .setVersion("1.0")
  .build();

const documentFactory = () => SwaggerModule.createDocument(app, config);
SwaggerModule.setup("openapi", app, documentFactory);

app.useBodyParser("json", {
  limit: "10mb",
});

app.enableShutdownHooks();

await app.listen(Number(process.env["PORT"] ?? 3000));
