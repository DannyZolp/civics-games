import { database, result } from "../client";
import { rows } from "../rows";
import type { PlannerItem } from "@/types/planner";

export function listPlannerItems(signal: AbortSignal) {
  return rows<PlannerItem>("planner_items", "*", "id", signal);
}

export function setBackupQuestion(planId: string, questionId: string, checked: boolean) {
  return result(
    database().rpc("set_script_question_backup", {
      script_id: planId,
      target_question: questionId,
      checked,
    }),
  );
}
export async function deleteJudgeScript(id: string, name: string) {
  const deleted = await result(
    database()
      .from("plans")
      .delete()
      .eq("id", id)
      .eq("name", name)
      .select("id")
      .maybeSingle(),
  );
  if (!deleted)
    throw new Error(
      "This script changed or was already deleted. Reopen its actions to try again.",
    );
}

export async function savePlannerItem(item: PlannerItem, previous: PlannerItem | null) {
  return result(database().rpc("save_planner_item", { item, previous }));
}
