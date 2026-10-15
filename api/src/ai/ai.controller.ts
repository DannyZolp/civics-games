import { Controller, Get, NotImplementedException } from "@nestjs/common";

@Controller("ai")
export class AiController {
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
