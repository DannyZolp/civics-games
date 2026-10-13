import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import { QuestionsService } from "./questions.service.js";
import {
  parseCreate,
  parseUpdate,
  parseDelete,
  parseQuery,
} from "./questions.validation.js";

/**
 * Questions API documentation in OpenAPI 3.0 JSDoc format.
 * These comments are source documentation until an OpenAPI comment reader is configured.
 *
 * GET includes each question's answer_parts; mutations manage question rows only.
 * All routes use bearer authentication without additional role/ownership restrictions.
 * Successful bodies are always arrays;
 * errors use Nest's standard error object. Mutations have no question-count limit.
 * Insert batches of 500 and sequential update/delete operations share one transaction:
 * any failure rolls back the entire request. Large ID filters use one JSON parameter;
 * update/delete use set-based SQL without a row limit. Filters see preceding changes.
 * Mutation response order is unspecified; updates return each affected row once in its
 * final state, and deletes return each deleted row once. Empty request arrays are no-ops.
 *
 * API_JSON_BODY_LIMIT controls the JSON transport-byte limit (default 10mb); oversized
 * bodies return 413. Raise it for larger imports or split requests, each independently
 * atomic. Request bodies and response arrays are held in server memory.
 *
 * @openapi
 * components:
 *   securitySchemes:
 *     bearerAuth:
 *       type: http
 *       scheme: bearer
 *       bearerFormat: JWT
 *   schemas:
 *     QuestionChanges:
 *       type: object
 *       additionalProperties: false
 *       properties:
 *         text:
 *           type: string
 *         answerEvaluationExpression:
 *           type: string
 *         public:
 *           type: boolean
 *         categoryId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         authorId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         internalNotes:
 *           type: string
 *           nullable: true
 *     NewQuestion:
 *       allOf:
 *         - $ref: '#/components/schemas/QuestionChanges'
 *         - type: object
 *           required: [text, answerEvaluationExpression]
 *       description: IDs and timestamps are generated server-side. Public defaults to false.
 *     Question:
 *       type: object
 *       required: [id, text, answerEvaluationExpression, public, categoryId, authorId, internalNotes, createdAt, updatedAt]
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *           readOnly: true
 *         text:
 *           type: string
 *         answerEvaluationExpression:
 *           type: string
 *         public:
 *           type: boolean
 *         categoryId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         authorId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         internalNotes:
 *           type: string
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *           readOnly: true
 *         updatedAt:
 *           type: string
 *           format: date-time
 *           readOnly: true
 *     QuestionWithAnswerParts:
 *       allOf:
 *         - $ref: '#/components/schemas/Question'
 *         - type: object
 *           required: [answer_parts]
 *           properties:
 *             answer_parts:
 *               type: array
 *               description: Answer parts ordered by ascending UUID; empty when none exist.
 *               items:
 *                 type: object
 *                 required: [id, text, questionId, createdAt, updatedAt]
 *                 properties:
 *                   id:
 *                     type: string
 *                     format: uuid
 *                   text:
 *                     type: string
 *                   questionId:
 *                     type: string
 *                     format: uuid
 *                   createdAt:
 *                     type: string
 *                     format: date-time
 *                   updatedAt:
 *                     type: string
 *                     format: date-time
 *     QuestionFilter:
 *       type: object
 *       additionalProperties: false
 *       description: >-
 *         Fields combine with AND; array entries combine with OR. Empty arrays match
 *         nothing. Category/author arrays may include null to match unassigned rows.
 *         Timestamp bounds are inclusive ISO timestamps with a timezone. Unknown
 *         fields, malformed UUIDs/timestamps and reversed ranges return 400.
 *       properties:
 *         ids:
 *           type: array
 *           items:
 *             type: string
 *             format: uuid
 *         categoryIds:
 *           type: array
 *           items:
 *             type: string
 *             format: uuid
 *             nullable: true
 *         authorIds:
 *           type: array
 *           items:
 *             type: string
 *             format: uuid
 *             nullable: true
 *         public:
 *           type: boolean
 *         textContains:
 *           type: string
 *           description: Case-insensitive literal substring; SQL wildcards and backslashes are literal.
 *         createdAtFrom:
 *           type: string
 *           format: date-time
 *         createdAtTo:
 *           type: string
 *           format: date-time
 *         updatedAtFrom:
 *           type: string
 *           format: date-time
 *         updatedAtTo:
 *           type: string
 *           format: date-time
 *     QuestionSelection:
 *       oneOf:
 *         - type: object
 *           required: [filter]
 *           properties:
 *             filter:
 *               $ref: '#/components/schemas/QuestionFilter'
 *           not:
 *             required: [all]
 *         - type: object
 *           required: [all]
 *           properties:
 *             all:
 *               type: boolean
 *               enum: [true]
 *           not:
 *             required: [filter]
 *       description: >-
 *         Supply either a nonempty filter or all: true, never both. Missing/empty
 *         filters and a lone empty textContains are rejected. Unmatched filters return [].
 *     QuestionUpdateOperation:
 *       allOf:
 *         - $ref: '#/components/schemas/QuestionSelection'
 *         - type: object
 *           required: [changes]
 *           properties:
 *             changes:
 *               allOf:
 *                 - $ref: '#/components/schemas/QuestionChanges'
 *                 - type: object
 *                   minProperties: 1
 *       description: >-
 *         Only filter, all, and changes are allowed. Omitted writable fields are preserved;
 *         nullable fields can be cleared. Empty changes and writes to IDs/timestamps return 400.
 *     QuestionDeleteOperation:
 *       allOf:
 *         - $ref: '#/components/schemas/QuestionSelection'
 *       description: Only filter and all are allowed.
 *   responses:
 *     QuestionArray:
 *       description: Array of question rows with ISO timestamps; may be empty.
 *       content:
 *         application/json:
 *           schema:
 *             type: array
 *             items:
 *               $ref: '#/components/schemas/Question'
 *     QuestionBadRequest:
 *       description: Invalid JSON, unknown fields, invalid values, unsafe selection, or empty patch. The message identifies the first failing field or array item.
 *     QuestionUnauthorized:
 *       description: Missing or invalid bearer access token.
 *     QuestionConflict:
 *       description: Database constraint conflict; the entire mutation request is rolled back.
 *     QuestionPayloadTooLarge:
 *       description: JSON body exceeds API_JSON_BODY_LIMIT (default 10mb).
 */
@Controller("questions")
export class QuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  /**
   * @openapi
   * /questions:
   *   post:
   *     tags: [Questions]
   *     summary: Create questions
   *     description: Create all supplied questions atomically; IDs and timestamps are generated server-side.
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: array
   *             items:
   *               $ref: '#/components/schemas/NewQuestion'
   *           example:
   *             - text: What is the supreme law of the land?
   *               answerEvaluationExpression: constitution
   *               public: true
   *             - text: Name one branch of government.
   *               answerEvaluationExpression: legislative|executive|judicial
   *     responses:
   *       '201':
   *         $ref: '#/components/responses/QuestionArray'
   *       '400':
   *         $ref: '#/components/responses/QuestionBadRequest'
   *       '401':
   *         $ref: '#/components/responses/QuestionUnauthorized'
   *       '409':
   *         $ref: '#/components/responses/QuestionConflict'
   *       '413':
   *         $ref: '#/components/responses/QuestionPayloadTooLarge'
   */
  @Post()
  create(@Body() body: unknown) {
    return this.questions.create(parseCreate(body));
  }

  /**
   * @openapi
   * /questions:
   *   get:
   *     tags: [Questions]
   *     summary: Filter and paginate questions
   *     description: >-
   *       Results are ordered by ascending UUID. Missing filters select all questions.
   *       Send the UUID in X-Next-Cursor as the next after parameter with the same filter; the limit
   *       may change. Omit after when changing filters; the server does not detect filter changes.
   *       The final page omits the header. The continuation UUID is not an
   *       authorization credential. Pagination traverses live data without a snapshot;
   *       concurrent writes can change subsequent pages.
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: query
   *         name: filter
   *         required: false
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/QuestionFilter'
   *             example:
   *               public: true
   *               categoryIds: [null]
   *       - in: query
   *         name: limit
   *         description: Positive safe JavaScript integer with room for one extra row; no application page-size cap.
   *         schema:
   *           type: integer
   *           minimum: 1
   *           maximum: 9007199254740990
   *           default: 100
   *         example: 50
   *       - in: query
   *         name: after
   *         description: Last question UUID from X-Next-Cursor; malformed UUIDs return 400.
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       '200':
   *         description: Matching questions with answer_parts, including an empty array when nothing matches.
   *         headers:
   *           X-Next-Cursor:
   *             description: Last returned question UUID, present only when another page exists.
   *             schema:
   *               type: string
   *               format: uuid
   *         content:
   *           application/json:
   *             schema:
   *               type: array
   *               items:
   *                 $ref: '#/components/schemas/QuestionWithAnswerParts'
   *       '400':
   *         $ref: '#/components/responses/QuestionBadRequest'
   *       '401':
   *         $ref: '#/components/responses/QuestionUnauthorized'
   */
  @Get()
  async find(
    @Query() query: unknown,
    @Res({ passthrough: true })
    response: { setHeader(name: string, value: string): unknown },
  ) {
    const { filter, limit, after } = parseQuery(query);
    const result = await this.questions.find(filter, limit, after);
    if (result.cursor) response.setHeader("X-Next-Cursor", result.cursor);
    return result.rows;
  }

  /**
   * @openapi
   * /questions:
   *   patch:
   *     tags: [Questions]
   *     summary: Update questions selected by filters
   *     description: Apply shared patches sequentially and atomically; return deduplicated final question states.
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: array
   *             items:
   *               $ref: '#/components/schemas/QuestionUpdateOperation'
   *           examples:
   *             filtered:
   *               value:
   *                 - filter:
   *                     ids: [11111111-1111-4111-8111-111111111111]
   *                   changes:
   *                     internalNotes: null
   *                 - filter:
   *                     public: false
   *                   changes:
   *                     public: true
   *             allQuestions:
   *               value:
   *                 - all: true
   *                   changes:
   *                     public: false
   *     responses:
   *       '200':
   *         $ref: '#/components/responses/QuestionArray'
   *       '400':
   *         $ref: '#/components/responses/QuestionBadRequest'
   *       '401':
   *         $ref: '#/components/responses/QuestionUnauthorized'
   *       '409':
   *         $ref: '#/components/responses/QuestionConflict'
   *       '413':
   *         $ref: '#/components/responses/QuestionPayloadTooLarge'
   */
  @Patch()
  update(@Body() body: unknown) {
    return this.questions.update(parseUpdate(body));
  }

  /**
   * @openapi
   * /questions:
   *   delete:
   *     tags: [Questions]
   *     summary: Delete questions selected by filters
   *     description: Referenced questions cannot be deleted while answer parts, round questions, or match questions reference them. No cascade or related-record mutation is performed.
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: array
   *             items:
   *               $ref: '#/components/schemas/QuestionDeleteOperation'
   *           examples:
   *             filtered:
   *               value:
   *                 - filter:
   *                     ids: [11111111-1111-4111-8111-111111111111]
   *             allQuestions:
   *               value:
   *                 - all: true
   *     responses:
   *       '200':
   *         $ref: '#/components/responses/QuestionArray'
   *       '400':
   *         $ref: '#/components/responses/QuestionBadRequest'
   *       '401':
   *         $ref: '#/components/responses/QuestionUnauthorized'
   *       '409':
   *         $ref: '#/components/responses/QuestionConflict'
   *       '413':
   *         $ref: '#/components/responses/QuestionPayloadTooLarge'
   */
  @Delete()
  delete(@Body() body: unknown) {
    return this.questions.delete(parseDelete(body));
  }
}
