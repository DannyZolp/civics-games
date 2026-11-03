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
   *       Reads existing categories but never writes records. Returns an existing
   *       categoryId when suitable, or a plain-text newCategory suggestion with a null
   *       categoryId. The user can change or discard the suggestion; clients create
   *       the category only when the user saves the question with it selected.
   *       Both fields are null when the topic is unclear. Extracts the first question,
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
   *         description: Annotated draft with an optional category name suggestion; no database records were created.
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               additionalProperties: false
   *               required: [text, public, categoryId, newCategory, answerParts, answerEvaluationExpression, internalNotes]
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
   *                 newCategory:
   *                   type: string
   *                   nullable: true
   *                   description: Suggested category name for review, or null when an existing category fits or the topic is unclear.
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
   *               categoryId: { value: null, notes: 'Suggested category for questions about government structure.' }
   *               newCategory: 'Branches of government'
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
