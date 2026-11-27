import type { Notebook, NotebookSection } from './model';

// Named sections cover contiguous page ranges. Any pages before the first
// named range are unsectioned. Keeping the counts on the notebook lets page
// edits, page undo, and backup ID reassignment use the same page records.
export function sectionRanges(pageCount: number, sections: readonly NotebookSection[]) {
  let start = pageCount - sections.reduce((total, section) => total + section.pageCount, 0);
  return sections.map(section => {
    const end = start + section.pageCount;
    const range = { ...section, start, end };
    start = end;
    return range;
  });
}

export function insertSection(notebook: Notebook, section: Pick<NotebookSection, 'id' | 'name'>, startAt?: number) {
  const sections = notebook.sections ?? [];
  if (startAt === undefined) {
    notebook.sections = [...sections, { ...section, pageCount: 0 }];
    return;
  }

  const ranges = sectionRanges(notebook.pages.length, sections);
  const index = ranges.findIndex(range => startAt >= range.start && startAt < range.end);
  if (index < 0) {
    notebook.sections = [{ ...section, pageCount: (ranges[0]?.start ?? notebook.pages.length) - startAt }, ...sections];
    return;
  }

  const { start, end } = ranges[index];
  notebook.sections = [
    ...sections.slice(0, index), { ...sections[index], pageCount: startAt - start },
    { ...section, pageCount: end - startAt }, ...sections.slice(index + 1),
  ];
}

export function movePagesToSection(notebook: Notebook, selected: ReadonlySet<string>, destination: string) {
  const sections = notebook.sections ?? [];
  const ranges = sectionRanges(notebook.pages.length, sections);
  const groups = [{ id: '', start: 0, end: ranges[0]?.start ?? notebook.pages.length }, ...ranges];
  const target = groups.findIndex(group => group.id === destination);
  if (target < 0) return;

  const moved: Notebook['pages'] = [];
  const pagesByGroup = groups.map(({ start, end }, index) => {
    const pages = notebook.pages.slice(start, end);
    if (index === target) return pages;
    return pages.filter(page => {
      if (!selected.has(page.id)) return true;
      moved.push(page);
      return false;
    });
  });
  if (!moved.length) return;

  pagesByGroup[target].push(...moved);
  notebook.pages = pagesByGroup.flat();
  notebook.sections = sections.map((section, index) => ({ ...section, pageCount: pagesByGroup[index + 1].length }));
}

export function reorderSection(notebook: Notebook, index: number, direction: -1 | 1) {
  const sections = notebook.sections ?? [];
  const first = Math.min(index, index + direction);
  if (first < 0 || first + 1 >= sections.length) return;

  const ranges = sectionRanges(notebook.pages.length, sections);
  const left = ranges[first], right = ranges[first + 1];
  const pages = notebook.pages;
  notebook.pages = [
    ...pages.slice(0, left.start), ...pages.slice(right.start, right.end),
    ...pages.slice(left.start, left.end), ...pages.slice(right.end),
  ];
  const ordered = [...sections];
  [ordered[first], ordered[first + 1]] = [ordered[first + 1], ordered[first]];
  notebook.sections = ordered;
}

export function removeSection(notebook: Notebook, index: number) {
  const sections = notebook.sections ?? [];
  const removed = sections[index];
  if (!removed) return;

  const remaining = sections.filter((_, i) => i !== index);
  // Merge into the preceding section, or into the unsectioned prefix.
  if (index > 0) remaining[index - 1] = { ...remaining[index - 1], pageCount: remaining[index - 1].pageCount + removed.pageCount };
  notebook.sections = remaining.length ? remaining : undefined;
}
