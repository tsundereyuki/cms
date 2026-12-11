import {
  BOLD_ITALIC_STAR,
  BOLD_ITALIC_UNDERSCORE,
  BOLD_STAR,
  BOLD_UNDERSCORE,
  CHECK_LIST,
  type ElementTransformer,
  INLINE_CODE,
  ITALIC_STAR,
  ITALIC_UNDERSCORE,
  ORDERED_LIST,
  QUOTE,
  STRIKETHROUGH,
  type Transformer,
  UNORDERED_LIST,
} from '@lexical/markdown'
import { $createHorizontalRuleNode, HorizontalRuleNode } from '@lexical/react/LexicalHorizontalRuleNode'
import { $createHeadingNode, $isHeadingNode, HeadingNode } from '@lexical/rich-text'

import { CODE_LANGUAGES } from './code-languages'
import { $createCodeBlockNode, CodeBlockNode } from './nodes/code-block-node'

/** `#`–`####` become h2–h4: the content model has no h1 (the title is the h1) and nothing below h4. */
const HEADING: ElementTransformer = {
  dependencies: [HeadingNode],
  export: (node, traverseChildren) => {
    if (!$isHeadingNode(node)) return null
    return `${'#'.repeat(Number(node.getTag().slice(1)))} ${traverseChildren(node)}`
  },
  regExp: /^(#{1,4})\s/,
  replace: (parentNode, children, match) => {
    const level = Math.max(2, match[1]!.length) as 2 | 3 | 4
    const node = $createHeadingNode(`h${level}`)
    node.append(...children)
    parentNode.replace(node)
    node.select(0, 0)
  },
  type: 'element',
}

const HORIZONTAL_RULE: ElementTransformer = {
  dependencies: [HorizontalRuleNode],
  export: (node) => (node instanceof HorizontalRuleNode ? '***' : null),
  regExp: /^(---|\*\*\*|___)\s?$/,
  replace: (parentNode, _children, _match, isImport) => {
    const rule = $createHorizontalRuleNode()
    if (isImport || parentNode.getNextSibling() != null) {
      parentNode.replace(rule)
    } else {
      parentNode.insertBefore(rule)
    }
    rule.selectNext()
  },
  type: 'element',
}

const LANGUAGE_ALIASES: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  yml: 'yaml',
  md: 'markdown',
  txt: 'plaintext',
  text: 'plaintext',
}

function codeLanguage(name: string): string | undefined {
  const key = LANGUAGE_ALIASES[name] ?? name
  return key in CODE_LANGUAGES ? key : undefined
}

/** Typing ``` (optionally with a language) inserts a code block. */
const CODE_FENCE: ElementTransformer = {
  dependencies: [CodeBlockNode],
  export: () => null,
  regExp: /^```([a-z]*)\s$/,
  replace: (parentNode, _children, match) => {
    const language = codeLanguage(match[1] ?? '')
    const block = $createCodeBlockNode(language ? { language } : {})
    parentNode.replace(block)
    block.selectNext()
  },
  type: 'element',
}

export const MARKDOWN_TRANSFORMERS: Transformer[] = [
  HEADING,
  QUOTE,
  CHECK_LIST,
  UNORDERED_LIST,
  ORDERED_LIST,
  HORIZONTAL_RULE,
  CODE_FENCE,
  INLINE_CODE,
  BOLD_ITALIC_STAR,
  BOLD_ITALIC_UNDERSCORE,
  BOLD_STAR,
  BOLD_UNDERSCORE,
  ITALIC_STAR,
  ITALIC_UNDERSCORE,
  STRIKETHROUGH,
]
