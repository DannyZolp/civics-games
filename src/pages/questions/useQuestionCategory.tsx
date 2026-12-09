import { Select } from "@mantine/core";
import { useState } from "react";
import type { Category } from "@/types/questions";

type CategoryOptions = {
  categories: Category[];
  initialCategoryId?: string | null;
  initialNewCategory?: string | null;
  note?: string;
  showErrors: boolean;
  isSaving: () => boolean;
};

export function useQuestionCategory({
  categories,
  initialCategoryId,
  initialNewCategory,
  note,
  showErrors,
  isSaving,
}: CategoryOptions) {
  const suggestedName = initialNewCategory?.trim() || null;
  const suggestedCategory = categories.find(
    ({ name }) => name.trim().toLowerCase() === suggestedName?.toLowerCase(),
  );
  const [id, setId] = useState(initialCategoryId ?? suggestedCategory?.id ?? null);
  const [pendingName, setPendingName] = useState(
    initialCategoryId || suggestedCategory ? null : suggestedName,
  );
  const [options, setOptions] = useState(categories);
  const [search, setSearch] = useState("");
  const newName = search.trim();
  const canCreate =
    newName.length > 0 &&
    newName.toLowerCase() !== pendingName?.toLowerCase() &&
    !options.some(
      ({ name }) => name.trim().toLocaleLowerCase() === newName.toLocaleLowerCase(),
    );
  const invalid = id !== null && !options.some((category) => category.id === id);

  async function resolveId(createCategory: (name: string) => Promise<Category>) {
    if (!pendingName) return id;
    const category =
      options.find(
        ({ name }) => name.trim().toLowerCase() === pendingName.toLowerCase(),
      ) ?? (await createCategory(pendingName));
    // Retain the created category even if saving the question fails.
    setOptions((current) =>
      current.some(({ id }) => id === category.id) ? current : [...current, category],
    );
    setId(category.id);
    setPendingName(null);
    return category.id;
  }

  const data = options.map(({ id, name }) => ({ value: id, label: name }));
  if (pendingName) data.push({ value: "__new_category__", label: pendingName });
  if (canCreate)
    data.push({
      value: "__create_category__",
      label: `Create new category “${newName}”`,
    });
  const field = (
    <Select
      label="Category"
      placeholder="Search or create a category"
      data={data}
      value={pendingName ? "__new_category__" : id}
      searchValue={search}
      onSearchChange={setSearch}
      error={
        [
          note,
          showErrors && invalid && "Choose an existing category or clear this selection.",
        ]
          .filter(Boolean)
          .join(" ") || undefined
      }
      onChange={(value) => {
        if (isSaving()) return;
        if (value === "__create_category__" && canCreate) {
          setPendingName(newName);
          setId(null);
        } else if (value !== "__new_category__") {
          setPendingName(null);
          setId(value);
        }
        setSearch("");
      }}
      filter={({ options, search }) =>
        options.filter(
          (option) =>
            "label" in option &&
            option.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
        )
      }
      nothingFoundMessage="No categories found"
      searchable
      clearable
    />
  );
  return { id, invalid, field, resolveId };
}
