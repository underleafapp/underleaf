'use client';

import type { SlateEditor } from 'platejs';
import { MathRules } from '@platejs/math';
import { EquationPlugin, InlineEquationPlugin } from '@platejs/math/react';

import {
  EquationElement,
  InlineEquationElement,
} from '@/components/ui/equation-node';

import { leaveCaretAfterInlineEquation } from './inline-math-caret';

const inlineMathRule = MathRules.markdown({ variant: '$' });

export const MathKit = [
  InlineEquationPlugin.configure({
    inputRules: [
      {
        ...inlineMathRule,
        // Typing the closing `$` makes the formula; the person keeps typing
        // after it instead of landing in its editing box.
        apply: (context: { editor: SlateEditor }, match: unknown) => {
          const result = (inlineMathRule.apply as (c: unknown, m: unknown) => boolean)(context, match);
          leaveCaretAfterInlineEquation(context.editor);
          return result;
        },
      },
    ],
    node: {
      component: InlineEquationElement,
    },
  }),
  EquationPlugin.configure({
    inputRules: [MathRules.markdown({ on: 'match', variant: '$$' })],
    node: {
      component: EquationElement,
    },
  }),
];
