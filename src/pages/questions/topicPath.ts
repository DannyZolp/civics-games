import type { ComboboxItem, ComboboxParsedItem, OptionsFilter } from "@mantine/core";
import type { Category } from "@/types/questions";

export function topicLabel(topic: Category) {
  return topic.folder ? `${topic.folder.name} / ${topic.name}` : topic.name;
}

export function categoryChoices(categories: Category[], search = "") {
  const unfiled: ComboboxItem[] = [];
  const folders = new Map<string, ComboboxItem[]>();
  for (const topic of [...categories].sort((a, b) => a.name.localeCompare(b.name))) {
    const item = { value: topic.id, label: topic.name };
    if (!topic.folder) {
      unfiled.push(item);
      continue;
    }
    const folder = topic.folder.name;
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder)!.push(item);
  }
  const data: ComboboxParsedItem[] = [
    ...unfiled,
    ...Array.from(folders, ([group, items]) => ({ group, items })).sort((a, b) =>
      a.group.localeCompare(b.group),
    ),
  ];
  const term = search.trim().toLocaleLowerCase();
  const canCreate =
    term !== "" &&
    !categories.some((topic) =>
      [topic.name, topicLabel(topic)].some(
        (label) => label.trim().toLocaleLowerCase() === term,
      ),
    );
  return { data, canCreate };
}

export const filterTopicOptions: OptionsFilter = ({ options, search }) => {
  const term = search.trim().toLocaleLowerCase();
  if (!term) return options;
  return options.flatMap<ComboboxParsedItem>((option) => {
    if ("group" in option) {
      const items = option.items.filter((item) =>
        `${option.group} / ${item.label}`.toLocaleLowerCase().includes(term),
      );
      return items.length ? [{ ...option, items }] : [];
    }
    return option.label.toLocaleLowerCase().includes(term) ? [option] : [];
  });
};
