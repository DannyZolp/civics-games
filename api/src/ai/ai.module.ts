import { Module } from "@nestjs/common";
import OpenAI from "openai";
import { AiController } from "./ai.controller.js";
import { QuestionImportService } from "./question-import.service.js";

@Module({
  controllers: [AiController],
  providers: [
    QuestionImportService,
    {
      provide: OpenAI,
      useFactory: () => {
        const apiKey = process.env["OPENAI_API_KEY"]?.trim();
        if (!apiKey) {
          throw new Error("OPENAI_API_KEY is required for the AI client");
        }
        return new OpenAI({ apiKey });
      },
    },
  ],
  exports: [OpenAI],
})
export class AiModule {}
