"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/i18n-provider";
import { nextPaletteColor } from "@/lib/domain/palette";
import { isNameTaken } from "@/lib/domain/text";
import type { AppData, CategoryType } from "@/lib/domain/types";
import { createCategory } from "@/lib/store/actions";

interface InlineCategoryFormProps {
  data: AppData;
  defaultType: CategoryType;
  /** Receives the new category's id once it is saved. */
  onCreated: (categoryId: string) => void;
  /** Hides the cancel button when omitted, for when there is nothing to go back to. */
  onCancel?: () => void;
}

/**
 * A small category form that lives inside another form, so the user can add a category without leaving it.
 * It is not a `<form>` of its own: Enter creates the category instead of submitting the form around it.
 * The colour is picked from the palette; it can be changed later on the categories page.
 */
export function InlineCategoryForm({ data, defaultType, onCreated, onCancel }: InlineCategoryFormProps) {
  const { dict } = useI18n();
  const toast = useToast();
  const text = dict.categories;
  const [name, setName] = useState("");
  const [type, setType] = useState<CategoryType>(defaultType);
  const groupRef = useRef<HTMLDivElement>(null);
  const duplicate = isNameTaken(data.categories, name);
  const canCreate = name.trim() !== "" && !duplicate;

  useEffect(() => groupRef.current?.querySelector("input")?.focus(), []);

  const create = () => {
    if (!canCreate) return;
    const id = createCategory({ name: name.trim(), type, color: nextPaletteColor(data.categories.map((c) => c.color)) });
    if (!id) {
      toast(dict.common.notSaved);
      return;
    }
    toast(text.saved);
    onCreated(id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      create();
    } else if (event.key === "Escape" && onCancel) {
      // Close this form, not the dialog around it.
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <div ref={groupRef} className="flex flex-col gap-3 rounded-xl border bg-surface-2 p-3" role="group" aria-label={text.newTitle}>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="min-w-0 flex-1">
          <Field label={text.newTitle}>
            <Input
              placeholder={text.namePlaceholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={onKeyDown}
              aria-invalid={duplicate}
            />
          </Field>
        </div>
        <div className="sm:w-32">
          <Field label={text.type}>
            <Select value={type} onChange={(e) => setType(e.target.value as CategoryType)}>
              <option value="expense">{text.types.expense}</option>
              <option value="income">{text.types.income}</option>
            </Select>
          </Field>
        </div>
      </div>
      {duplicate ? <p className="-mt-1 text-[13px] text-danger">{text.duplicate}</p> : null}
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {dict.common.cancel}
          </Button>
        ) : null}
        <Button size="sm" variant="primary" onClick={create} disabled={!canCreate}>
          {text.create}
        </Button>
      </div>
    </div>
  );
}
