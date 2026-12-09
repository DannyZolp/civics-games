import { useRef, type ReactNode } from "react";
import { Button, Group, Menu, Popover, Select, Stack, TextInput } from "@mantine/core";
import { IconFilter } from "@tabler/icons-react";
import { useSearchParams } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import type { QuestionFilters } from "@/api/questions/filters";
import type { Category } from "@/types/questions";
import { categoryChoices, filterTopicOptions, topicLabel } from "./topicPath";
import classes from "./questions.module.css";

const groups = [
  { id: "level", label: "Difficulty", fields: ["level"] },
  { id: "risk", label: "Developing story risk", fields: ["risk"] },
  { id: "topic", label: "Topic", fields: ["topic"] },
  { id: "visibility", label: "Visibility", fields: ["visibility"] },
  { id: "answers", label: "Answer parts", fields: ["minAnswers", "maxAnswers"] },
  { id: "created", label: "Date created", fields: ["createdFrom", "createdThrough"] },
  { id: "updated", label: "Date updated", fields: ["updatedFrom", "updatedThrough"] },
] as const satisfies readonly {
  id: string;
  label: string;
  fields: readonly (keyof QuestionFilters)[];
}[];

type FilterGroup = (typeof groups)[number];

type Props = {
  filters: QuestionFilters;
  categories: Category[];
  children: ReactNode;
};

function setControls(params: URLSearchParams, controls: Set<string>) {
  const value = groups
    .filter((group) => controls.has(group.id))
    .map((group) => group.id)
    .join(",");
  if (value) params.set("controls", value);
  else params.delete("controls");
}

export function QuestionFilterFields({ filters, categories, children }: Props) {
  const [params, setParams] = useSearchParams();
  const historyState = useHistoryState<{ questionFilter?: string } | null>();
  const activeEditor = groups.find((group) => group.id === historyState?.questionFilter);
  const picker = useRef<HTMLButtonElement>(null);
  const chosen = new Set(params.get("controls")?.split(","));
  const applied = groups.filter((group) =>
    group.fields.some((field) => filters[field] !== null),
  );
  const visible = new Set(
    groups
      .filter((group) => chosen.has(group.id) || applied.includes(group))
      .map((group) => group.id),
  );
  const levels = [
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
  ];

  function openEditor(group: FilterGroup) {
    setParams(
      (current) => {
        const controls = new Set(current.get("controls")?.split(","));
        controls.add(group.id);
        setControls(current, controls);
        return current;
      },
      { state: { questionFilter: group.id } },
    );
  }

  function closeEditor() {
    setParams(params, { replace: true });
  }

  function summary(group: FilterGroup) {
    const [first, second] = group.fields;
    const value = filters[first];
    if (second) {
      const end = filters[second];
      if (value && end) return `${value} – ${end}`;
      if (value) return group.id === "answers" ? `≥ ${value}` : `from ${value}`;
      if (end) return group.id === "answers" ? `≤ ${end}` : `through ${end}`;
    }
    if (!value) return "";
    if (group.id === "topic") {
      if (value === "none") return "Uncategorized";
      const topic = categories.find((topic) => topic.id === value);
      return topic ? topicLabel(topic) : "Unknown topic";
    }
    if (group.id === "risk" && value === "hard") return "High";
    return String(value).charAt(0).toUpperCase() + String(value).slice(1);
  }

  function remove(group: FilterGroup) {
    setParams(
      (current) => {
        const controls = new Set(current.get("controls")?.split(","));
        controls.delete(group.id);
        for (const field of group.fields) current.delete(field);
        if (applied.includes(group)) current.delete("page");
        setControls(current, controls);
        return current;
      },
      { replace: true },
    );
  }

  function onChange(name: keyof QuestionFilters, value: string) {
    setParams(
      (current) => {
        if (value) current.set(name, value);
        else {
          current.delete(name);
          // Keep the field available for a replacement value, including on shared links.
          setControls(current, visible);
        }
        current.delete("page");
        return current;
      },
      { replace: true, state: historyState },
    );
  }

  function clear() {
    setParams(
      (current) => {
        for (const field of Object.keys(filters)) current.delete(field);
        current.delete("controls");
        if (applied.length) current.delete("page");
        return current;
      },
      { replace: true },
    );
  }

  function renderFields(group: FilterGroup) {
    return (
      <>
        {group.id === "level" && (
          <Select
            label="Difficulty"
            placeholder="Any difficulty"
            clearable
            data-autofocus
            comboboxProps={{ withinPortal: false }}
            data={[...levels, { value: "hard", label: "Hard" }]}
            value={filters.level}
            onChange={(value) => onChange("level", value ?? "")}
          />
        )}
        {group.id === "risk" && (
          <Select
            label="Developing story risk"
            placeholder="Any risk"
            clearable
            data-autofocus
            comboboxProps={{ withinPortal: false }}
            data={[...levels, { value: "hard", label: "High" }]}
            value={filters.risk}
            onChange={(value) => onChange("risk", value ?? "")}
          />
        )}
        {group.id === "topic" && (
          <Select
            label="Topic"
            placeholder="Any topic"
            clearable
            searchable
            data-autofocus
            comboboxProps={{ withinPortal: false }}
            data={[
              { value: "none", label: "Uncategorized" },
              ...categoryChoices(categories).data,
            ]}
            filter={filterTopicOptions}
            value={filters.topic}
            onChange={(value) => onChange("topic", value ?? "")}
          />
        )}
        {group.id === "visibility" && (
          <Select
            label="Visibility"
            placeholder="Any visibility"
            clearable
            data-autofocus
            comboboxProps={{ withinPortal: false }}
            data={[
              { value: "public", label: "Public" },
              { value: "private", label: "Private" },
            ]}
            value={filters.visibility}
            onChange={(value) => onChange("visibility", value ?? "")}
          />
        )}
        {group.id === "answers" && (
          <div className={classes.filterRange}>
            <TextInput
              type="number"
              label="Min. answer parts"
              placeholder="Any"
              data-autofocus
              min={1}
              max={filters.maxAnswers ?? undefined}
              value={filters.minAnswers ?? ""}
              onChange={(event) => onChange("minAnswers", event.currentTarget.value)}
            />
            <TextInput
              type="number"
              label="Max. answer parts"
              placeholder="Any"
              min={filters.minAnswers ?? 1}
              error={
                filters.minAnswers &&
                filters.maxAnswers &&
                filters.maxAnswers < filters.minAnswers
                  ? "Below minimum"
                  : undefined
              }
              value={filters.maxAnswers ?? ""}
              onChange={(event) => onChange("maxAnswers", event.currentTarget.value)}
            />
          </div>
        )}
        {(
          [
            ["created", "Created", "createdFrom", "createdThrough"],
            ["updated", "Updated", "updatedFrom", "updatedThrough"],
          ] as const
        ).map(
          ([id, label, from, through]) =>
            group.id === id && (
              <div key={id} className={classes.filterRange}>
                <TextInput
                  type="date"
                  label={label + " from"}
                  max={filters[through] ?? undefined}
                  data-autofocus
                  value={filters[from] ?? ""}
                  onChange={(event) => onChange(from, event.currentTarget.value)}
                />
                <TextInput
                  type="date"
                  label={label + " through"}
                  min={filters[from] ?? undefined}
                  error={
                    filters[from] && filters[through] && filters[through] < filters[from]
                      ? "Before start date"
                      : undefined
                  }
                  value={filters[through] ?? ""}
                  onChange={(event) => onChange(through, event.currentTarget.value)}
                />
              </div>
            ),
        )}
      </>
    );
  }

  return (
    <Stack gap="sm">
      <Group align="flex-end">
        {children}
        <Menu width={220} position="bottom-end" withArrow shadow="sm" returnFocus>
          <Menu.Target>
            <Button
              ref={picker}
              variant="default"
              leftSection={<IconFilter size={16} aria-hidden="true" />}
            >
              Filters{applied.length > 0 && ` (${applied.length})`}
            </Button>
          </Menu.Target>
          <Menu.Dropdown aria-labelledby="question-filter-picker-label">
            <Menu.Label id="question-filter-picker-label">Choose filters</Menu.Label>
            {groups.map((group) => (
              <Menu.CheckboxItem
                key={group.id}
                checked={visible.has(group.id)}
                closeMenuOnClick
                onChange={(checked) => (checked ? openEditor(group) : remove(group))}
              >
                {group.label}
              </Menu.CheckboxItem>
            ))}
          </Menu.Dropdown>
        </Menu>
        {visible.size > 0 && (
          <Button variant="subtle" onClick={clear}>
            Clear filters
          </Button>
        )}
      </Group>
      {visible.size > 0 && (
        <Group gap="xs" aria-label="Selected filters" role="group">
          {groups
            .filter((group) => visible.has(group.id))
            .map((group) => {
              const value = summary(group);
              const opened = activeEditor?.id === group.id;
              const pillId = `question-filter-${group.id}`;
              return (
                <Popover
                  key={group.id}
                  id={pillId}
                  opened={opened}
                  onDismiss={opened ? closeEditor : undefined}
                  position="bottom"
                  withArrow
                  shadow="md"
                  width={320}
                  trapFocus
                  onExitTransitionEnd={() => {
                    const focused = document.activeElement;
                    if (
                      focused === document.body ||
                      document.getElementById(`${pillId}-dropdown`)?.contains(focused)
                    ) {
                      document.getElementById(pillId)?.focus({ preventScroll: true });
                    }
                  }}
                >
                  <Popover.Target>
                    <Button
                      size="compact-sm"
                      variant="light"
                      maw="100%"
                      title={`Edit ${group.label} filter`}
                      onClick={() => (opened ? closeEditor() : openEditor(group))}
                    >
                      {group.label}
                      {value && ` · ${value}`}
                    </Button>
                  </Popover.Target>
                  <Popover.Dropdown maw="calc(100vw - 24px)">
                    <Stack gap="sm">
                      {renderFields(group)}
                      <Group justify="space-between">
                        <Button
                          size="xs"
                          variant="subtle"
                          onClick={() => {
                            remove(group);
                            requestAnimationFrame(() => picker.current?.focus());
                          }}
                        >
                          Remove filter
                        </Button>
                        <Button size="xs" onClick={closeEditor}>
                          Done
                        </Button>
                      </Group>
                    </Stack>
                  </Popover.Dropdown>
                </Popover>
              );
            })}
        </Group>
      )}
    </Stack>
  );
}
