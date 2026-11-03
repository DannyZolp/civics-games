import { Module } from "@nestjs/common";
import { QuestionsController } from "./questions.controller.js";
import { QuestionsService } from "./questions.service.js";
import { QuestionSearchService } from "./question-search.service.js";

@Module({
  controllers: [QuestionsController],
  providers: [QuestionsService, QuestionSearchService],
  exports: [QuestionSearchService],
})
export class QuestionsModule {}
