import { createSlatePlugin } from 'platejs';
import {
  DefinitionElementStatic,
  ProblemElementStatic,
  ProblemQuestionElementStatic,
  ProblemSolutionElementStatic,
} from '@/components/ui/academic-node-static';

export const BaseProblemPlugin = createSlatePlugin({
  key: 'problem',
  node: { isElement: true },
}).withComponent(ProblemElementStatic);

export const BaseProblemQuestionPlugin = createSlatePlugin({
  key: 'problem_question',
  node: { isElement: true },
}).withComponent(ProblemQuestionElementStatic);

export const BaseProblemSolutionPlugin = createSlatePlugin({
  key: 'problem_solution',
  node: { isElement: true },
}).withComponent(ProblemSolutionElementStatic);

export const BaseDefinitionPlugin = createSlatePlugin({
  key: 'definition',
  node: { isElement: true },
}).withComponent(DefinitionElementStatic);

export const BaseAcademicKit = [
  BaseProblemPlugin,
  BaseProblemQuestionPlugin,
  BaseProblemSolutionPlugin,
  BaseDefinitionPlugin,
];
