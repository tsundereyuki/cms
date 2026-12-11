import type { EditorThemeClasses } from 'lexical'

/** Tailwind classes for editor content; mirrors the typography the public site renders. */
export const editorTheme: EditorThemeClasses = {
  paragraph: 'my-3 leading-7',
  heading: {
    h2: 'mt-8 mb-3 scroll-m-20 text-2xl font-semibold tracking-tight first:mt-0',
    h3: 'mt-6 mb-2 scroll-m-20 text-xl font-semibold tracking-tight first:mt-0',
    h4: 'mt-5 mb-2 scroll-m-20 text-lg font-semibold tracking-tight first:mt-0',
  },
  quote: 'my-4 border-l-2 border-primary/40 pl-4 text-muted-foreground italic',
  link: 'font-medium text-primary underline underline-offset-4 cursor-text',
  hr: 'my-6 border-t border-border [&.selected]:ring-2 [&.selected]:ring-primary',
  list: {
    ul: 'my-3 ml-6 list-disc [&>li]:mt-1.5',
    ol: 'my-3 ml-6 list-decimal [&>li]:mt-1.5',
    checklist: 'my-3 ml-0 list-none',
    listitem: 'leading-7',
    listitemChecked:
      "relative pl-7 text-muted-foreground line-through before:absolute before:top-1.5 before:left-0 before:flex before:size-4 before:items-center before:justify-center before:rounded-[4px] before:bg-primary before:text-[10px] before:leading-none before:text-primary-foreground before:content-['✓'] before:cursor-pointer",
    listitemUnchecked:
      "relative pl-7 before:absolute before:top-1.5 before:left-0 before:size-4 before:rounded-[4px] before:border before:border-input before:content-[''] before:cursor-pointer",
    nested: { listitem: 'list-none' },
  },
  text: {
    bold: 'font-semibold',
    italic: 'italic',
    underline: 'underline underline-offset-4',
    strikethrough: 'line-through',
    underlineStrikethrough: '[text-decoration:underline_line-through]',
    code: 'rounded bg-muted px-[0.3rem] py-[0.2rem] font-mono text-[0.875em]',
    subscript: 'align-sub text-[0.75em]',
    superscript: 'align-super text-[0.75em]',
  },
  indent: 'lexical-indent',
}
