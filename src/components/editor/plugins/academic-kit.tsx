'use client';

import { createPlatePlugin } from 'platejs/react';
import {
  DefinitionElement,
  ProblemElement,
  ProblemQuestionElement,
  ProblemSolutionElement,
} from '@/components/ui/academic-node';

export const ProblemPlugin = createPlatePlugin({
  key: 'problem',
  node: { isElement: true },
}).withComponent(ProblemElement);

export const ProblemQuestionPlugin = createPlatePlugin({
  key: 'problem_question',
  node: { isElement: true },
}).withComponent(ProblemQuestionElement);

export const ProblemSolutionPlugin = createPlatePlugin({
  key: 'problem_solution',
  node: { isElement: true },
}).withComponent(ProblemSolutionElement);

export const DefinitionPlugin = createPlatePlugin({
  key: 'definition',
  node: { isElement: true },
}).withComponent(DefinitionElement);

export const AcademicKit = [
  ProblemPlugin,
  ProblemQuestionPlugin,
  ProblemSolutionPlugin,
  DefinitionPlugin,
];
