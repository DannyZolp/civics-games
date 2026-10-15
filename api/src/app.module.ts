import { Module } from "@nestjs/common";
import { CategoriesModule } from "./categories/categories.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { QuestionsModule } from "./questions/questions.module.js";

@Module({
  imports: [AuthModule, DatabaseModule, QuestionsModule, CategoriesModule],
})
export class AppModule {}
