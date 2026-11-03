import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotImplementedException,
  Post,
} from "@nestjs/common";
import { QuestionImportService } from "./question-import.service.js";
import { parseQuestionImport } from "./question-import.validation.js";

@Controller("ai")
export class AiController {
  constructor(private readonly questionImport: QuestionImportService) {}

  /**
   * @openapi
   * /ai/question-import:
   *   post:
   *     tags: [AI]
   *     summary: Extract one annotated question from Markdown for human review
   *     description: >-
   *       Reuses an existing category when suitable, or creates a category from the
   *       source topic and returns its ID. Category names are matched ignoring case
   *       and surrounding spaces; concurrent imports reuse matching names.
   *       Categories are saved during preparation, even if the draft is later skipped.
   *       No question records are created. Extracts the first question,
   *       preserving source content and adding brief field notes. Missing required text
   *       becomes an empty string, missing answers an empty array, and absent nullable
   *       values null. Visibility defaults to false with a note. Notes are empty when
   *       no issue exists. Generated question IDs and timestamps are omitted.
   *       Answer IDs are sequential integers starting at 1. Expressions support AND,
   *       OR, parentheses, and ANY(count, id, ...), with AND taking precedence over OR.
   *       Semantic problems remain in the draft with notes. Before final creation,
   *       unwrap values, rename answerParts to answer_parts, and replace integer IDs
   *       and their expression references with UUIDs. The JSON body limit is 10mb.
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             additionalProperties: false
   *             required: [markdown]
   *             properties:
   *               markdown:
   *                 type: string
   *                 minLength: 1
   *                 description: Nonblank Markdown containing question data.
   *           example:
   *             markdown: 'Name any two branches of government. Answers: legislative, executive, judicial.'
   *     responses:
   *       '200':
   *         description: Annotated question draft and resolved category; a category may have been created.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               additionalProperties: false
   *               required: [text, public, categoryId, category, answerParts, answerEvaluationExpression, internalNotes]
   *               properties:
   *                 text:
   *                   $ref: '#/components/schemas/QuestionImportString'
   *                 public:
   *                   type: object
   *                   additionalProperties: false
   *                   required: [value, notes]
   *                   properties:
   *                     value:
   *                       type: boolean
   *                     notes:
   *                       type: string
   *                 categoryId:
   *                   type: object
   *                   additionalProperties: false
   *                   required: [value, notes]
   *                   properties:
   *                     value:
   *                       type: string
   *                       format: uuid
   *                       nullable: true
   *                     notes:
   *                       type: string
   *                 category:
   *                   type: object
   *                   nullable: true
   *                   additionalProperties: false
   *                   description: Resolved existing or newly created category for display, or null when unresolved.
   *                   required: [id, name]
   *                   properties:
   *                     id:
   *                       type: string
   *                       format: uuid
   *                     name:
   *                       type: string
   *                 answerParts:
   *                   type: object
   *                   additionalProperties: false
   *                   required: [value, notes]
   *                   properties:
   *                     value:
   *                       type: array
   *                       items:
   *                         type: object
   *                         additionalProperties: false
   *                         required: [id, text]
   *                         properties:
   *                           id:
   *                             type: integer
   *                           text:
   *                             type: string
   *                     notes:
   *                       type: string
   *                 answerEvaluationExpression:
   *                   $ref: '#/components/schemas/QuestionImportString'
   *                 internalNotes:
   *                   type: object
   *                   additionalProperties: false
   *                   required: [value, notes]
   *                   properties:
   *                     value:
   *                       type: string
   *                       nullable: true
   *                     notes:
   *                       type: string
   *             example:
   *               text: { value: 'Name any two branches of government.', notes: '' }
   *               public: { value: false, notes: 'Visibility unspecified; defaulted to private.' }
   *               categoryId: { value: 'b568f167-2d3c-422f-b8f0-16e40aad0fd1', notes: 'New category for questions about government structure.' }
   *               category: { id: 'b568f167-2d3c-422f-b8f0-16e40aad0fd1', name: 'Branches of government' }
   *               answerParts:
   *                 value:
   *                   - { id: 1, text: legislative }
   *                   - { id: 2, text: executive }
   *                   - { id: 3, text: judicial }
   *                 notes: ''
   *               answerEvaluationExpression: { value: 'ANY(2, 1, 2, 3)', notes: '' }
   *               internalNotes: { value: null, notes: '' }
   *       '400':
   *         description: Invalid JSON, blank or missing Markdown, or unknown request properties.
   *       '401':
   *         description: Missing or invalid bearer access token.
   *       '413':
   *         description: JSON body exceeds 10mb.
   *       '422':
   *         description: Model refused the import.
   *       '502':
   *         description: Upstream failure or incomplete or unusable structured output.
   *       '504':
   *         description: Upstream request timed out.
   * components:
   *   schemas:
   *     QuestionImportString:
   *       type: object
   *       additionalProperties: false
   *       required: [value, notes]
   *       properties:
   *         value:
   *           type: string
   *         notes:
   *           type: string
   */
  @Post("question-import")
  @HttpCode(200)
  importQuestion(@Body() body: unknown) {
    const { markdown } = parseQuestionImport(body);
    return this.questionImport.importQuestion(markdown);
  }

  /**
   * @openapi
   * /ai:
   *   get:
   *     tags: [AI]
   *     summary: Placeholder for AI functionality
   *     security:
   *       - bearerAuth: []
   *     responses:
   *       '401':
   *         description: Missing or invalid bearer access token.
   *       '501':
   *         description: AI functionality has not been implemented yet.
   */
  @Get()
  get(): never {
    throw new NotImplementedException(
      "AI functionality is not implemented yet",
    );
  }
}
