type NamedItem = { id: string; name: string; parentId: string | null };
export type Folder = NamedItem & { kind: "folder" };
export type Plan = NamedItem & {
  kind: "plan";
  questionIds: string[];
  backupQuestionIds?: string[];
};
export type PlannerItem = Folder | Plan;
