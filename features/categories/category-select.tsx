"use client";

import type { SelectHTMLAttributes } from "react";
import { Select } from "@/components/ui/input";
import { useI18n } from "@/i18n/i18n-provider";
import { sortedCategories } from "@/lib/domain/selectors";
import type { AppData, Category, CategoryType } from "@/lib/domain/types";

const TYPES: CategoryType[] = ["expense", "income"];

/** Option value that asks for a new category instead of picking one. Never a real id: those are UUIDs. */
const NEW_CATEGORY = "__new-category__";

interface CategorySelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange"> {
  data: AppData;
  onChange: (categoryId: string) => void;
  include?: (category: Category) => boolean;
  /** Adds a "New category…" option at the end; choosing it calls this and leaves the value as it was. */
  onCreate?: () => void;
}

/** Categories grouped by type, alphabetically within each group; empty groups are hidden. */
export function CategorySelect({ data, onChange, include = () => true, onCreate, ...props }: CategorySelectProps) {
  const { dict } = useI18n();
  const groupLabel: Record<CategoryType, string> = { expense: dict.common.expenses, income: dict.common.income };
  const categories = sortedCategories(data);

  return (
    <Select
      {...props}
      onChange={(event) => {
        if (event.target.value === NEW_CATEGORY) onCreate?.();
        else onChange(event.target.value);
      }}
    >
      {TYPES.map((type) => {
        const options = categories.filter((c) => c.type === type && include(c));
        return options.length ? (
          <optgroup key={type} label={groupLabel[type]}>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </optgroup>
        ) : null;
      })}
      {onCreate ? <option value={NEW_CATEGORY}>{dict.categories.createOption}</option> : null}
    </Select>
  );
}
